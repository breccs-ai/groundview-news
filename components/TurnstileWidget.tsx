'use client';

import { Turnstile, type TurnstileInstance } from '@marsidev/react-turnstile';
import type { MutableRefObject, RefObject } from 'react';

/**
 * Cloudflare Turnstile check for the forms that call Supabase Auth (sign up, sign in, password reset).
 *
 * When Supabase's CAPTCHA protection is switched on, every one of those calls must carry a Turnstile token
 * (options.captchaToken), or it is refused. The site key is public; the matching SECRET key lives only in the
 * Supabase dashboard (Authentication, Attack Protection).
 *
 * Until NEXT_PUBLIC_TURNSTILE_SITE_KEY is set, this renders nothing and forms behave exactly as before, so the code
 * can be deployed first and the protection switched on afterwards.
 *
 * Usage:
 *   const [captchaToken, setCaptchaToken] = useState<string>();
 *   const captcha = useRef<TurnstileInstance>(null);
 *   <TurnstileWidget captchaRef={captcha} onToken={setCaptchaToken} />
 *   ... auth call with { options: { captchaToken } } ...
 *   then always: resetTurnstile(captcha, setCaptchaToken)   (a token works once)
 */
export const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || '';
export const TURNSTILE_ENABLED = TURNSTILE_SITE_KEY.length > 0;

export function resetTurnstile(
  ref: RefObject<TurnstileInstance | null> | MutableRefObject<TurnstileInstance | null | undefined>,
  setToken: (t: string | undefined) => void
) {
  try {
    ref.current?.reset();
  } catch {
    /* widget not mounted */
  }
  setToken(undefined);
}

export default function TurnstileWidget({
  captchaRef,
  onToken,
  className = '',
}: {
  captchaRef: RefObject<TurnstileInstance | null>;
  onToken: (token: string | undefined) => void;
  className?: string;
}) {
  if (!TURNSTILE_ENABLED) return null;
  return (
    <div className={className}>
      <Turnstile
        ref={captchaRef}
        siteKey={TURNSTILE_SITE_KEY}
        options={{ theme: 'light', size: 'flexible' }}
        onSuccess={(token) => onToken(token)}
        onExpire={() => onToken(undefined)}
        onError={() => onToken(undefined)}
      />
    </div>
  );
}
