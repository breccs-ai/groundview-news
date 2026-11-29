import { escapeHtml } from '@/lib/email-branding';
import { articleCanonicalUrl } from '@/lib/article-public-url';

/**
 * The "New Article Published" notice sent to the owner. The link is built from the article's
 * real slug; callers must resolve it from the database, never from request input. (An admin
 * publish from the dashboard sends no slug, which produced a link to "/articles/" and a 404.)
 */
export function articlePublishedOpsEmail(args: {
  title: string;
  category: string;
  author: string;
  slug: string;
}): { subject: string; html: string } {
  const url = articleCanonicalUrl(args.slug);
  return {
    subject: `New Article Published: ${args.title}`,
    html: `<p><strong>Title:</strong> ${escapeHtml(args.title)}</p>
<p><strong>Category:</strong> ${escapeHtml(args.category || 'N/A')}</p>
<p><strong>Author:</strong> ${escapeHtml(args.author || 'N/A')}</p>
<p><strong>Link:</strong> <a href="${escapeHtml(url)}">${escapeHtml(url)}</a></p>`,
  };
}
