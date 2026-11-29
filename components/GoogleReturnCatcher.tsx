'use client';

import { useEffect } from 'react';
import { GOOGLE_SIGNIN_ENABLED } from '@/lib/feature-flags';
import { GOOGLE_RETURN_KEY } from '@/lib/reader-auth-client';
import { WRITER_RETURN_KEY } from '@/lib/writer-auth-client';

/**
 * Safety net for "Continue with Google". If Supabase cannot use our return address (for example it is
 * missing from its approved list) it sends the reader to the site's home address with the sign-in code
 * attached. We only act when this browser really started a Google sign-up a moment ago (the page it
 * remembered in sessionStorage), and then forward the code to the page that finishes the job.
 */
export default function GoogleReturnCatcher() {
  useEffect(() => {
    if (!GOOGLE_SIGNIN_ENABLED) return;
    try {
      const url = new URL(window.location.href);
      if (url.pathname === '/auth/callback' || url.pathname === '/auth/writer-callback') return;
      const hasCode = url.searchParams.get('code');
      const hasError = url.searchParams.get('error_description');
      if (hasCode || hasError) {
        if (window.sessionStorage.getItem(WRITER_RETURN_KEY)) window.location.replace('/auth/writer-callback' + url.search);
        else if (window.sessionStorage.getItem(GOOGLE_RETURN_KEY)) window.location.replace('/auth/callback' + url.search);
      }
    } catch {
      /* nothing to do */
    }
  }, []);
  return null;
}
