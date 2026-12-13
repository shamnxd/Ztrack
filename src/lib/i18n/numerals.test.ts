import { describe, expect, it } from 'vitest'

import { documentNumberKey, phoneKey } from '@/features/customers/identity'
import { customerDocumentSchema } from '@/features/customers/schemas'
import { handoverSchema } from '@/features/rentals/schemas'
import { plateComparisonKey } from '@/features/vehicles/normalise'
import { parseMoneyToMinor } from '@/lib/money/money'

import { normalizeUnicodeNumerals } from './numerals'

describe('multi-language numeral & Unicode identifier input', () => {
  it('normalizes Eastern Arabic, Persian, and Devanagari digits', () => {
    expect(normalizeUnicodeNumerals('١٢٣٫٤٥')).toBe('123.45')
    expect(normalizeUnicodeNumerals('۰۹۸۷')).toBe('0987')
    expect(normalizeUnicodeNumerals('१५००')).toBe('1500')
  })

  it('parses money entered with Arabic-Indic or Devanagari numerals', () => {
    expect(parseMoneyToMinor('١٥٠٫٥٠٠', 'OMR')).toBe(150_500)
    expect(parseMoneyToMinor('१५००.५०', 'INR')).toBe(150_050)
  })

  it('normalizes non-ASCII vehicle plates and identity document numbers without losing characters', () => {
    expect(plateComparisonKey('أ ب ج ١٢٣')).toBe('أبج123')
    expect(plateComparisonKey('एमएच 12 एबी 3456')).toBe('एमएच12एबी3456')
    expect(documentNumberKey('بطاقة ١٢٣٤٥')).toBe('بطاقة12345')
    expect(phoneKey('+٩٦٨ ٩٧٨٤ ١١٠٠')).toBe('96897841100')
  })

  it('accepts Arabic & Devanagari document numbers and Unicode odometer digits in schemas', () => {
    const doc = customerDocumentSchema.safeParse({
      documentType: 'national_id',
      documentNumber: 'هوية-١٢٣٤',
      issuingCountry: 'OM',
      issuedOn: '',
      expiresOn: '',
      licenseClasses: '',
      notes: '',
    })
    expect(doc.success).toBe(true)

    const handover = handoverSchema.safeParse({
      odometer: '٥٤٣٢١',
      fuelPercent: '٧٥',
      notes: 'استلام ممتاز',
      at: '2026-12-13T10:00',
    })
    expect(handover.success).toBe(true)
    if (handover.success) {
      expect(handover.data.odometer).toBe(54321)
      expect(handover.data.fuelPercent).toBe(75)
    }
  })
})
