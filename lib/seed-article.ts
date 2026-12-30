import { CATEGORIES } from '@/lib/supabase';
import { LABEL_OPTIONS } from '@/lib/admin-auth';
import { EDITORIAL_CATEGORY_VALUES } from '@/lib/editorial-category';
import { markdownBodyPayload } from '@/lib/article-markdown';
import { generateSlug } from '@/lib/slug';

const FIELDS = ['title', 'subtitle', 'excerpt', 'category', 'label', 'editorial_category', 'author_name'] as const;
type Field = (typeof FIELDS)[number];

/**
 * Turns a content/seed-articles/*.md file into a row for the `articles` table. The header is plain
 * "field: value" lines between two "---" lines; everything after it is the article body.
 * The row is always a draft: an editor reviews and publishes it in the admin area.
 */
export function parseSeedArticle(source: string) {
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(source.replace(/\r\n/g, '\n'));
  if (!match) throw new Error('Missing the "---" header at the top of the file.');

  const fields = {} as Record<Field, string>;
  for (const line of match[1].split('\n')) {
    const split = line.indexOf(':');
    const key = line.slice(0, split).trim() as Field;
    if (split < 1 || !FIELDS.includes(key)) throw new Error(`Unknown header line: ${line}`);
    fields[key] = line.slice(split + 1).trim();
  }
  for (const key of FIELDS) if (!fields[key]) throw new Error(`Missing header field: ${key}`);
  if (!CATEGORIES.some((c) => c.slug === fields.category)) throw new Error(`Unknown category: ${fields.category}`);
  // The database rejects any other label.
  if (!(LABEL_OPTIONS as readonly string[]).includes(fields.label)) throw new Error(`Unknown label: ${fields.label}`);
  if (!EDITORIAL_CATEGORY_VALUES.includes(fields.editorial_category)) {
    throw new Error(`Unknown editorial_category: ${fields.editorial_category}`);
  }

  return { ...fields, slug: generateSlug(fields.title), body: markdownBodyPayload(match[2].trim()), status: 'draft' as const };
}
