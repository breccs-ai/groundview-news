const MAX_SLUG_LENGTH = 96;

function trimSlugToWordBoundary(slug: string, maxLength = MAX_SLUG_LENGTH): string {
  if (slug.length <= maxLength) return slug;

  const truncated = slug.slice(0, maxLength);
  const lastDash = truncated.lastIndexOf('-');
  // Cut at a word boundary when there is one; one enormous word is cut hard instead of being kept whole.
  return (lastDash > 0 ? truncated.slice(0, lastDash) : truncated).replace(/-+$/, '');
}

// Letters that do not decompose into a base letter plus an accent.
const SPECIAL_LETTERS: Record<string, string> = {
  ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', đ: 'd', ð: 'd', þ: 'th', ł: 'l', ı: 'i',
};

export function generateSlug(title: string): string {
  const slug = title
    .toLowerCase()
    // Côte d'Ivoire -> cote d'ivoire: split accents off their letters, then drop the accents.
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[ßæœøđðþłı]/g, (c) => SPECIAL_LETTERS[c] || c)
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');

  // A title with no Latin letters or digits at all (for example Cyrillic or Arabic) has nothing to
  // build a readable address from; a generic base keeps it from becoming "-" or empty.
  return trimSlugToWordBoundary(slug) || 'article';
}

export function generateUniqueSlug(title: string): string {
  const base = generateSlug(title);
  // Using slice(-4) to reliably take the last 4 chars.
  const timestamp = Date.now().toString(36).slice(-4);
  return `${base}-${timestamp}`;
}
