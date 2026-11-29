import { supabase, CATEGORIES } from '@/lib/supabase';

/**
 * Slugs of the sections that currently have at least one published article.
 * The menus, footer and sitemap list only these, so visitors and search engines never land on
 * an empty section. A section reappears by itself the moment an article is published in it.
 *
 * If the lookup fails, or nothing is published at all, every section is returned: a hiccup must
 * never make the navigation disappear.
 */
export async function getActiveCategorySlugs(): Promise<string[]> {
  const all = CATEGORIES.map((c) => c.slug);
  try {
    const { data, error } = await supabase.from('articles').select('category').eq('status', 'published');
    if (error || !data) return all;
    const have = new Set(data.map((r) => String((r as { category?: unknown }).category || '')));
    const active = all.filter((slug) => have.has(slug));
    return active.length > 0 ? active : all;
  } catch {
    return all;
  }
}
