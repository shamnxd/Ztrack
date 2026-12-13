const ARABIC_CHAR_MAP: Record<string, string> = {
  أ: 'ا',
  إ: 'ا',
  آ: 'ا',
  ٱ: 'ا',
  ؤ: 'و',
  ئ: 'ي',
  ى: 'ي',
  ة: 'ه',
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
}

/**
 * Mirrors SQL `app.normalize_arabic_search` so Arabic client-side filtering and
 * server-side ILIKE patterns match across hamza/alef/ta-marbuta/diacritic variants.
 */
export function normalizeArabicSearch(input: string): string {
  return input
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱؤئىة٠-٩]/g, (ch) => ARABIC_CHAR_MAP[ch] ?? ch)
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

/** Checks whether any of `fields` matches `query` after Arabic/case normalization. */
export function matchesArabicSearch(
  query: string,
  fields: ReadonlyArray<string | null | undefined>,
): boolean {
  const normalizedQuery = normalizeArabicSearch(query)
  if (!normalizedQuery) return true
  const rawQuery = query.trim().toLowerCase()
  const haystack = fields.filter(Boolean).join(' ')
  return (
    haystack.toLowerCase().includes(rawQuery) ||
    normalizeArabicSearch(haystack).includes(normalizedQuery)
  )
}
