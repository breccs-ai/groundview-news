'use client';

import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

export type WriterSession = { id: string; email: string; name: string; token: string; viaGoogle: boolean };

/**
 * The signed-in person on a writer page, if any (password or Google). Used to skip the password step when
 * someone has already signed in, for example with Google, and to send their sign-in to the server.
 */
export function useWriterSession() {
  const [session, setSession] = useState<WriterSession | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    const s = data.session;
    if (s?.user?.email) {
      const meta = (s.user.user_metadata || {}) as Record<string, unknown>;
      const google = (s.user.identities || []).find((i) => i.provider === 'google');
      const gdata = (google?.identity_data || {}) as Record<string, unknown>;
      setSession({
        id: s.user.id,
        email: String(s.user.email).toLowerCase(),
        name: String(gdata.full_name || gdata.name || meta.full_name || meta.name || '').trim(),
        token: s.access_token,
        viaGoogle: Boolean(google),
      });
    } else {
      setSession(null);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setSession(null);
  }, []);

  return { session, loading, signOut };
}
