-- 1. A ledger of advertising money actually received, one row per payment, so the writers' pool is
--    worked out from real payments instead of the single paid_at on the advertisement (which missed every
--    monthly renewal and counted a whole annual payment in one month).
--      amount_gbp          negative for a refund
--      recognised_months   an annual payment is counted evenly over 12 months, others in the month paid
--      stripe_ref          the Stripe id (or a fixed key) so the same payment can never be recorded twice
CREATE TABLE IF NOT EXISTS public.ad_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  advertisement_id uuid NOT NULL REFERENCES public.advertisements(id) ON DELETE CASCADE,
  amount_gbp numeric(12, 2) NOT NULL,
  kind text NOT NULL CHECK (kind IN ('payment', 'renewal', 'refund')),
  paid_at timestamptz NOT NULL,
  recognised_months integer NOT NULL DEFAULT 1 CHECK (recognised_months BETWEEN 1 AND 24),
  stripe_ref text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS ad_payments_stripe_ref_key ON public.ad_payments (stripe_ref) WHERE stripe_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS ad_payments_paid_at_idx ON public.ad_payments (paid_at);

ALTER TABLE public.ad_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ad_payments FROM anon, authenticated;

COMMENT ON TABLE public.ad_payments IS 'Advertising payments received (and refunded), the basis of the writers'' share pool. Service role only.';

-- 2. A waiting period before earnings can be requested, so refunds and disputes have settled.
--    A month's earnings become available to request once the month ended at least p_hold_days ago.
INSERT INTO public.site_settings (key, value)
VALUES ('writer_payout_hold_days', '30')
ON CONFLICT (key) DO NOTHING;

DROP FUNCTION IF EXISTS public.create_writer_payment_request(uuid, numeric, numeric, text);

CREATE OR REPLACE FUNCTION public.create_writer_payment_request(
  p_journalist_id uuid,
  p_amount numeric,
  p_minimum numeric DEFAULT 25,
  p_writer_note text DEFAULT NULL,
  p_hold_days integer DEFAULT 30
)
RETURNS public.writer_payment_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_earned numeric;
  v_committed numeric;
  v_available numeric;
  v_request public.writer_payment_requests;
  v_payout public.writer_payout_profiles;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_journalist_id::text, 0));

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = p_journalist_id
      AND subscription_status = 'active'
      AND (role = 'journalist' OR 'journalist' = ANY(COALESCE(roles, '{}')))
  ) THEN
    RAISE EXCEPTION 'Writer is not approved';
  END IF;

  SELECT * INTO v_payout
  FROM public.writer_payout_profiles
  WHERE journalist_id = p_journalist_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payout profile is required';
  END IF;

  -- Only months that ended at least p_hold_days ago count as available.
  SELECT COALESCE(sum(amount_earned), 0)
  INTO v_earned
  FROM public.journalist_revenue_shares
  WHERE journalist_id = p_journalist_id
    AND month_end <= now() - make_interval(days => greatest(0, p_hold_days));

  SELECT COALESCE(sum(amount), 0)
  INTO v_committed
  FROM public.writer_payment_requests
  WHERE journalist_id = p_journalist_id
    AND status IN ('requested', 'processing', 'paid');

  v_available := greatest(0, v_earned - v_committed);

  IF p_amount < p_minimum THEN
    RAISE EXCEPTION 'Payment request is below the minimum';
  END IF;
  IF p_amount > v_available THEN
    RAISE EXCEPTION 'Payment request exceeds available earnings';
  END IF;

  INSERT INTO public.writer_payment_requests (journalist_id, amount, writer_note, payout_snapshot)
  VALUES (p_journalist_id, round(p_amount, 2), nullif(trim(p_writer_note), ''), to_jsonb(v_payout))
  RETURNING * INTO v_request;

  RETURN v_request;
END;
$$;

REVOKE ALL ON FUNCTION public.create_writer_payment_request(uuid, numeric, numeric, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_writer_payment_request(uuid, numeric, numeric, text, integer) TO service_role;

NOTIFY pgrst, 'reload schema';
