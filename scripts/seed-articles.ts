/**
 * Loads content/seed-articles/*.md into the articles table as DRAFTS, for an editor to review, add an image to
 * and publish in the admin area. Never publishes, and never changes an article that already exists.
 *
 * .env.local points at the PRODUCTION database, so --write creates real (unpublished) rows there.
 *
 * Dry run (default, writes nothing):
 *   npx tsx scripts/seed-articles.ts
 *
 * Create the drafts:
 *   npx tsx scripts/seed-articles.ts --write
 */
import { loadEnvConfig } from '@next/env';
loadEnvConfig(process.cwd());

import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { createClient } from '@supabase/supabase-js';

async function main() {
  const write = process.argv.includes('--write');
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.');
    process.exit(1);
  }
  // Imported here, once the environment is loaded: lib/supabase creates its client on import.
  const { parseSeedArticle } = await import('@/lib/seed-article');
  const supabase = createClient(url, key, { auth: { persistSession: false } });

  const dir = join(process.cwd(), 'content', 'seed-articles');
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.md'))) {
    const row = parseSeedArticle(readFileSync(join(dir, file), 'utf8'));
    const { data: existing, error: lookupError } = await supabase
      .from('articles')
      .select('id, status')
      .eq('slug', row.slug)
      .maybeSingle();
    if (lookupError) throw lookupError;
    if (existing) {
      console.log(`skip   ${row.slug} (already exists, status ${existing.status})`);
    } else if (!write) {
      console.log(`would create draft   ${row.slug}`);
    } else {
      const { error } = await supabase.from('articles').insert(row);
      if (error) throw error;
      console.log(`created draft   ${row.slug}`);
    }
  }
  if (!write) console.log('Dry run: nothing was written. Add --write to create the drafts.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
