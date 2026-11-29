import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * A separate, browser-only Supabase client used just for "Continue with Google" on the newsletter.
 * It has its own storage key so it never touches a writer's or advertiser's signed-in session, and
 * it uses PKCE (a one-time code in the address, exchanged for a session) instead of putting tokens
 * in the address bar. The session is discarded as soon as the subscription is recorded.
 */
let client: SupabaseClient | null = null;

export function getReaderAuthClient(): SupabaseClient {
  if (!client) {
    client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      auth: {
        flowType: 'pkce',
        storageKey: 'gvn-reader-signin',
        persistSession: true,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
  }
  return client;
}

/** sessionStorage key holding the page the reader pressed the Google button on. */
export const GOOGLE_RETURN_KEY = 'gvn-google-return';

export const GOOGLE_CONSENT_NOTICE =
  'By continuing with Google you agree to receive the Ground View News weekly newsletter. You can unsubscribe at any time.';
