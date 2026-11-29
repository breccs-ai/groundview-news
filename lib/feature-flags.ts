/**
 * Paid reader subscriptions are switched OFF: Ground View News is funded by advertising and
 * readers are never asked to pay. The code stays in place, dormant, so it can return later
 * without a rebuild. To switch it back on, set NEXT_PUBLIC_READER_SUBSCRIPTIONS=true in Vercel
 * and redeploy. (It is read at build time because pages and buttons depend on it.)
 */
export const READER_SUBSCRIPTIONS_ENABLED = process.env.NEXT_PUBLIC_READER_SUBSCRIPTIONS === 'true';

/**
 * "Continue with Google" on the newsletter form. Off until the Google sign-in provider has been
 * set up in Supabase, so the live site never shows a button that does not work. To switch it on,
 * set NEXT_PUBLIC_GOOGLE_SIGNIN=true in Vercel and redeploy.
 */
export const GOOGLE_SIGNIN_ENABLED = process.env.NEXT_PUBLIC_GOOGLE_SIGNIN === 'true';
