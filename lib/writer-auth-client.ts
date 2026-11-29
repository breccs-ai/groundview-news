import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Browser client used only to START a writer's "Continue with Google" sign-in and to finish it. Unlike the
 * newsletter's reader client, this one must leave the writer SIGNED IN, because the writer dashboard reads the
 * session from the site's normal Supabase storage. It therefore uses the SAME storage key as the main client
 * (so the session it creates is the one the dashboard sees) and PKCE (a one-time code instead of tokens in the
 * address bar).
 */
let client: SupabaseClient | null = null;

function defaultStorageKey(): string {
  const host = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname.split('.')[0];
  return `sb-${host}-auth-token`;
}

export function getWriterAuthClient(): SupabaseClient {
  if (!client) {
    client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      auth: {
        flowType: 'pkce',
        storageKey: defaultStorageKey(),
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    });
  }
  return client;
}

/** sessionStorage key holding the page a writer pressed the Google button on. */
export const WRITER_RETURN_KEY = 'gvn-writer-return';
