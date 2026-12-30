import { VENTURES, ventureForCategory, type SpotlightCategory, type VentureId } from '@/lib/ventures';

/**
 * Embeds a writer can place in an article body. Bodies are Markdown stored in the database and cannot contain
 * React components, so a marker alone on its own line stands in for one:
 *
 *   [[venture:motorproof]]   or by subject   [[venture:mobility-ev]]
 *   [[venture:stavlon]]      or by subject   [[venture:tech-events]]
 *   [[newsletter]]
 *
 * Only these fixed markers are recognised; anything else stays ordinary text.
 */
export type ArticleEmbed = { type: 'venture'; venture: VentureId } | { type: 'newsletter' };

export function parseArticleEmbed(text: string): ArticleEmbed | null {
  const marker = /^\[\[([a-z-]+)(?::([a-z-]+))?\]\]$/.exec(text.trim());
  if (!marker) return null;
  const [, kind, value] = marker;
  if (kind === 'newsletter' && !value) return { type: 'newsletter' };
  if (kind !== 'venture' || !value) return null;
  if (Object.prototype.hasOwnProperty.call(VENTURES, value)) return { type: 'venture', venture: value as VentureId };
  const venture = value === 'mobility-ev' || value === 'tech-events' ? ventureForCategory(value as SpotlightCategory) : null;
  return venture ? { type: 'venture', venture } : null;
}
