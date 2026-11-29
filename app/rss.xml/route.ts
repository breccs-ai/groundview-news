import { getPublishedArticles } from '@/lib/supabase';
import { articleCanonicalUrl, getPublicSiteOrigin } from '@/lib/article-public-url';
import { articleDescription } from '@/lib/article-description';

// RSS 2.0 feed of the latest published articles, for feed readers and news aggregators.
export const revalidate = 600;

function xml(value: unknown): string {
  return String(value ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function GET() {
  const origin = getPublicSiteOrigin();
  const articles = (await getPublishedArticles({ limit: 30 })).filter((a) => a.slug && a.published_at);

  const items = articles
    .map((a) => {
      const link = articleCanonicalUrl(a.slug);
      return `    <item>
      <title>${xml(a.title)}</title>
      <link>${xml(link)}</link>
      <guid isPermaLink="true">${xml(link)}</guid>
      <pubDate>${new Date(a.published_at as string).toUTCString()}</pubDate>
      <dc:creator>${xml(a.author_name || 'Ground View News')}</dc:creator>
      <category>${xml(a.category)}</category>
      <description>${xml(articleDescription(a))}</description>
    </item>`;
    })
    .join('\n');

  const lastBuild = articles[0]?.published_at ? new Date(articles[0].published_at as string).toUTCString() : new Date().toUTCString();
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>Ground View News</title>
    <link>${xml(origin)}</link>
    <atom:link href="${xml(origin)}/rss.xml" rel="self" type="application/rss+xml" />
    <description>Independent global commentary on world politics, human rights, business and more.</description>
    <language>en-gb</language>
    <lastBuildDate>${lastBuild}</lastBuildDate>
${items}
  </channel>
</rss>
`;
  return new Response(body, {
    headers: { 'Content-Type': 'application/rss+xml; charset=utf-8', 'Cache-Control': 'public, s-maxage=600, stale-while-revalidate=3600' },
  });
}
