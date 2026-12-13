import { describe, expect, it } from 'vitest'

import {
  formatDistinctBilingualName,
  hasArabicScript,
  matchesArabicSearch,
  normalizeArabicSearch,
} from './arabic'

describe('Arabic search normalization', () => {
  it('normalizes hamza, alef maksura, ta marbuta, harakat, tatweel, and Eastern digits', () => {
    expect(normalizeArabicSearch('أَحْمَدُ الحَارِثِي')).toBe('احمد الحارثي')
    expect(normalizeArabicSearch('شَرِكَةُ النُّخْبَةِ')).toBe('شركه النخبه')
    expect(normalizeArabicSearch('مصطفى')).toBe('مصطفي')
    expect(normalizeArabicSearch('عـبـد الله ١٢٣')).toBe('عبد الله 123')
  })

  it('matches Arabic queries across script variants against bilingual fields', () => {
    expect(matchesArabicSearch('احمد', ['Ahmed Al-Harthy', 'أحمد الحارثي', '+96891234567'])).toBe(
      true,
    )
    expect(matchesArabicSearch('شركه', ['Elite Fleet LLC', 'شركة النخبة'])).toBe(true)
    expect(matchesArabicSearch('1234', ['Amina', 'أمينة', '١٢٣٤'])).toBe(true)
    expect(matchesArabicSearch('خالد', ['Ahmed Al-Harthy', 'أحمد الحارثي'])).toBe(false)
  })

  it('detects Arabic script and deduplicates identical bilingual names', () => {
    expect(hasArabicScript('أحمد الحارثي')).toBe(true)
    expect(hasArabicScript('Rajesh Kumar')).toBe(false)
    expect(hasArabicScript('राजेश कुमार')).toBe(false)
    expect(formatDistinctBilingualName('أحمد الحارثي', null)).toBe('أحمد الحارثي')
    expect(formatDistinctBilingualName('أحمد', 'أحمد')).toBe('أحمد')
    expect(formatDistinctBilingualName('Ahmed', 'أحمد')).toBe('Ahmed  /  أحمد')
  })
})
