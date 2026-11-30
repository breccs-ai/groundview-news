/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  eslint: {
    ignoreDuringBuilds: true,
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'vnpwmgfxxfmjdebqrdhi.supabase.co',
        pathname: '/storage/v1/object/public/**',
      },
    ],
  },
  /**
   * NEXT_PUBLIC_* is exposed to the browser. Server-only secrets (STRIPE_SECRET_KEY,
   * STRIPE_WEBHOOK_SECRET) must stay in environment / deployment config only — do not
   * list them here or they can be bundled for the client.
   */
  env: {
    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY,
  },
  // Baseline browser protections on every response.
  //
  // The Content-Security-Policy is REPORT-ONLY: browsers apply it to nothing, they only report
  // what it would have blocked to /api/csp-report (see the Vercel logs, lines starting
  // "[csp-report]"). It is deliberately not enforced yet. Review the reports for a few weeks,
  // adjust the lists below, then rename the header to Content-Security-Policy to enforce it.
  // 'unsafe-inline' for scripts and styles is needed today because Next.js injects inline scripts
  // and the pages use inline styles; moving to per-request nonces is the step that makes the
  // policy strong, and it is a larger change to make after the reports are reviewed.
  async headers() {
    const csp = [
      "default-src 'self'",
      // challenges.cloudflare.com: the Cloudflare Turnstile check on sign-up and sign-in forms.
      "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com",
      "style-src 'self' 'unsafe-inline'",
      // Writers can paste an image from any https address into an article.
      "img-src 'self' data: blob: https:",
      "font-src 'self' data:",
      "connect-src 'self' https://vnpwmgfxxfmjdebqrdhi.supabase.co wss://vnpwmgfxxfmjdebqrdhi.supabase.co https://vitals.vercel-insights.com https://challenges.cloudflare.com",
      "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://challenges.cloudflare.com",
      "frame-ancestors 'self'",
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
      'report-uri /api/csp-report',
    ].join('; ');
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Content-Security-Policy-Report-Only', value: csp },
        ],
      },
    ];
  },
  async redirects() {
    return [
      // Duplicate articles that were unpublished on 29 Nov 2026: send their old addresses to the copy we kept.
      {
        source: '/articles/the-uaes-opec-exit-a-calculated-bet-on-the-post-oil-future-nxu3',
        destination: '/articles/the-uaes-opec-exit-a-calculated-bet-on-the-post-oil-future',
        permanent: true,
      },
      {
        source: '/articles/botswanas-new-chapter-infrastructure-reform-and-a-region-watching-for-what-comes-at6b',
        destination: '/articles/botswanas-new-chapter-infrastructure-reform-and-a-region-watching-for-what-comes',
        permanent: true,
      },
      {
        // There is no articles index page. Links that lost their slug (an old owner email did)
        // land on the homepage instead of a 404. Temporary, so a real index can be added later.
        source: '/articles',
        destination: '/',
        permanent: false,
      },
      {
        source: '/advertise/register',
        destination: '/advertiser/register',
        permanent: true,
      },
      {
        source: '/advertise/login',
        destination: '/advertiser/dashboard',
        permanent: true,
      },
      {
        source: '/advertise/dashboard',
        destination: '/advertiser/dashboard',
        permanent: true,
      },
      {
        source: '/advertise/new',
        destination: '/advertiser/create-ad',
        permanent: true,
      },
      {
        source: '/advertise/success',
        destination: '/advertiser/dashboard',
        permanent: true,
      },
      {
        source: '/article/:slug*',
        destination: '/articles/:slug*',
        permanent: true,
      },
    ];
  },
};

module.exports = nextConfig;
