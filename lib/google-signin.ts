/**
 * Decides whether a Supabase user proves, through Google, that they control an email address, and
 * whether the account that sign-in created is a throwaway we may delete afterwards.
 *
 * Two shapes occur in practice:
 *  1. A brand new account created by Google: its main provider is "google".
 *  2. Someone who already had an account (for example a writer who signed up with email and a
 *     password) and then signs in with Google using the same address. Supabase links Google to the
 *     existing account, whose main provider stays "email" and whose identities now include google.
 * Both prove control of the address, as long as Google's own identity says the address is verified.
 */

export type GoogleCheckUser = {
  id?: string;
  email?: string | null;
  created_at?: string | null;
  email_confirmed_at?: string | null;
  app_metadata?: Record<string, unknown> | null;
  user_metadata?: Record<string, unknown> | null;
  identities?: Array<{ provider?: string; identity_data?: Record<string, unknown> | null }> | null;
};

export type GoogleCheck =
  | { ok: true; email: string; firstName: string; lastName: string }
  | { ok: false; reason: 'no_google_identity' | 'unverified' | 'no_email' };

export function checkGoogleSignIn(user: GoogleCheckUser): GoogleCheck {
  const identity = (user.identities || []).find((i) => i.provider === 'google');
  const data = (identity?.identity_data || {}) as Record<string, unknown>;
  const meta = (user.user_metadata || {}) as Record<string, unknown>;
  const mainProvider = String((user.app_metadata as { provider?: unknown } | null | undefined)?.provider || '');

  const viaIdentity = Boolean(identity) && data.email_verified === true;
  const viaMainProvider = mainProvider === 'google' && (meta.email_verified === true || Boolean(user.email_confirmed_at));
  if (!identity && mainProvider !== 'google') return { ok: false, reason: 'no_google_identity' };
  if (!viaIdentity && !viaMainProvider) return { ok: false, reason: 'unverified' };

  const email = String(data.email || user.email || '').trim().toLowerCase();
  if (!email) return { ok: false, reason: 'no_email' };

  const fullName = String(data.full_name || data.name || meta.full_name || meta.name || '').trim();
  const firstName = String(data.given_name || meta.given_name || fullName.split(' ')[0] || '').trim().slice(0, 100);
  const lastName = String(data.family_name || meta.family_name || fullName.split(' ').slice(1).join(' ') || '').trim().slice(0, 100);
  return { ok: true, email, firstName, lastName };
}

/**
 * True only for an account that this Google sign-in itself created: its main provider is google,
 * it has no writer or advertiser profile, and it is minutes old. Anything older, linked to an
 * existing email account, or with a profile is a real account and is never deleted.
 */
export function isThrowawayGoogleAccount(user: GoogleCheckUser, hasProfile: boolean, nowMs: number = Date.now()): boolean {
  if (hasProfile) return false;
  const mainProvider = String((user.app_metadata as { provider?: unknown } | null | undefined)?.provider || '');
  if (mainProvider !== 'google') return false;
  const created = user.created_at ? new Date(user.created_at).getTime() : NaN;
  if (!Number.isFinite(created)) return false;
  return nowMs - created < 15 * 60 * 1000;
}
