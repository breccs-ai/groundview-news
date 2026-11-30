-- Per-article advertising counts that bots and repeat loads cannot inflate.
--
-- One row per (ad, article, reader session, event). A reader who loads the same article twice in one session
-- counts once; the same ad on a different article counts separately, so each article has its own figure.
-- Bots are filtered before anything reaches this table (lib/bot-detection.ts), and the route only counts an ad
-- once it has been on screen (see components/ads/AdSlot.tsx).
--
-- record_ad_event() inserts the row and, only if it was new, bumps advertisements.view_count / impressions or
-- click_count in the same statement, so the totals can no longer lose counts to two requests racing.
-- Service role only.

CREATE TABLE IF NOT EXISTS public.ad_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ad_id uuid NOT NULL REFERENCES public.advertisements(id) ON DELETE CASCADE,
  article_id uuid REFERENCES public.articles(id) ON DELETE SET NULL,
  zone text,
  event text NOT NULL CHECK (event IN ('view', 'click')),
  session_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS ad_events_once_per_session
  ON public.ad_events (ad_id, COALESCE(article_id, '00000000-0000-0000-0000-000000000000'::uuid), session_id, event);
CREATE INDEX IF NOT EXISTS ad_events_article_idx ON public.ad_events (article_id, event, created_at);
CREATE INDEX IF NOT EXISTS ad_events_ad_idx ON public.ad_events (ad_id, event, created_at);

ALTER TABLE public.ad_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ad_events FROM anon, authenticated;

COMMENT ON TABLE public.ad_events IS 'Ad views and clicks, one per ad, article and reader session. Bots are filtered before insert. Service role only.';

CREATE OR REPLACE FUNCTION public.record_ad_event(
  p_ad_id uuid,
  p_article_id uuid,
  p_zone text,
  p_session text,
  p_event text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_rows integer;
BEGIN
  IF p_event NOT IN ('view', 'click') OR COALESCE(length(p_session), 0) < 8 THEN
    RETURN false;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.advertisements WHERE id = p_ad_id AND status = 'active') THEN
    RETURN false;
  END IF;

  INSERT INTO public.ad_events (ad_id, article_id, zone, event, session_id)
  VALUES (p_ad_id, p_article_id, left(p_zone, 64), p_event, left(p_session, 128))
  ON CONFLICT DO NOTHING;

  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows = 0 THEN
    RETURN false;
  END IF;

  IF p_event = 'view' THEN
    UPDATE public.advertisements
       SET view_count = COALESCE(view_count, 0) + 1,
           impressions = COALESCE(impressions, 0) + 1
     WHERE id = p_ad_id;
  ELSE
    UPDATE public.advertisements
       SET click_count = COALESCE(click_count, 0) + 1
     WHERE id = p_ad_id;
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.record_ad_event(uuid, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_ad_event(uuid, uuid, text, text, text) TO service_role;
