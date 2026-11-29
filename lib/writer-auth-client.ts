import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Browser client used only to START a writer's "Continue with Google" sign-in and to finish it.
 *
 * It deliberately has its OWN storage key. The site's main Supabase client watches the address bar for sign-in
 * codes and, if it shares a storage key with this one, grabs the one-time code first and uses it up, so the
 * return page then fails with "Google sign-in did not complete". Keeping the two separate removes that race:
 * this client completes the exchange, and the return page then hands the finished session to the main client
 * (setSession), which is the one the writer dashboard reads. PKCE keeps tokens out of the address bar.
 */
export const WRITER_STORAGE_KEY = 'gvn-writer-signin';

let client: SupabaseClient | null = null;

export function getWriterAuthClient(): SupabaseClient {
  if (!client) {
    client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      auth: {
        flowType: 'pkce',
        storageKey: WRITER_STORAGE_KEY,
        persistSession: true,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
  }
  return client;
}

/** sessionStorage key holding the page a writer pressed the Google button on. */
export const WRITER_RETURN_KEY = 'gvn-writer-return';
