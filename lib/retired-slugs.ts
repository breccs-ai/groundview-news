import retired from './retired-article-slugs.json';

/**
 * Duplicate article copies that were taken down on 29 Nov 2026. Their old addresses redirect to the copy we kept
 * (next.config.js reads the same JSON file). Because they redirect, they must never be listed anywhere as articles:
 * not in the sitemap, the homepage, category pages, the RSS feed or related stories. getPublishedArticles() leaves
 * them out even if someone sets their status back to published.
 *
 * To retire another duplicate, add it to lib/retired-article-slugs.json.
 */
export const RETIRED_ARTICLE_REDIRECTS: ReadonlyArray<{ from: string; to: string }> = retired;
export const RETIRED_ARTICLE_SLUGS: string[] = retired.map((r) => r.from);
