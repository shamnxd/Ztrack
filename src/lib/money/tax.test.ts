import { describe, expect, it } from 'vitest'

import {
  computeTaxBreakdown,
  formatTaxPercent,
  isAgencyTaxEnabled,
  resolveDefaultTaxLabel,
  shouldSplitIndiaGst,
} from './tax'

describe('tax helpers', () => {
  it('detects agency tax enablement explicitly and falls back for partial fixtures', () => {
    expect(isAgencyTaxEnabled(null)).toBe(false)
    expect(isAgencyTaxEnabled({ tax_enabled: false, tax_rate_bps: 1800 })).toBe(false)
    expect(isAgencyTaxEnabled({ tax_enabled: true, tax_rate_bps: 0 })).toBe(true)
    expect(isAgencyTaxEnabled({ tax_rate_bps: 1800 })).toBe(true)
    expect(isAgencyTaxEnabled({ tax_rate_bps: 0 })).toBe(false)
  })

  it('defaults tax label to GST for India, VAT for Oman, and Tax elsewhere when unset', () => {
    expect(resolveDefaultTaxLabel('IN')).toBe('GST')
    expect(resolveDefaultTaxLabel('IN', '')).toBe('GST')
    expect(resolveDefaultTaxLabel('IN', 'VAT')).toBe('VAT')
    expect(resolveDefaultTaxLabel('OM')).toBe('VAT')
    expect(resolveDefaultTaxLabel('OM', '')).toBe('VAT')
    expect(resolveDefaultTaxLabel('AE')).toBe('Tax')
    expect(resolveDefaultTaxLabel('GB', 'VAT')).toBe('VAT')
  })

  it('splits GST into equal CGST and SGST lines only for Indian intra-state GST', () => {
    expect(shouldSplitIndiaGst({ countryCode: 'IN', taxLabel: 'GST' })).toBe(true)
    expect(shouldSplitIndiaGst({ countryCode: 'in', taxLabel: '' })).toBe(true)
    expect(shouldSplitIndiaGst({ countryCode: 'IN', taxLabel: 'IGST' })).toBe(false)
    expect(shouldSplitIndiaGst({ countryCode: 'IN', taxLabel: 'VAT' })).toBe(false)
    expect(shouldSplitIndiaGst({ countryCode: 'US', taxLabel: 'GST' })).toBe(false)

    const evenSplit = computeTaxBreakdown({
      taxMinor: 18000,
      taxRateBps: 1800,
      taxLabel: 'GST',
      countryCode: 'IN',
    })
    expect(evenSplit).toEqual([
      { label: 'CGST', rateBps: 900, rateText: '9%', amountMinor: 9000 },
      { label: 'SGST', rateBps: 900, rateText: '9%', amountMinor: 9000 },
    ])

    // Odd minor unit preserves exact sum: cgst + sgst === taxMinor.
    const oddSplit = computeTaxBreakdown({
      taxMinor: 101,
      taxRateBps: 500,
      taxLabel: 'GST',
      countryCode: 'IN',
    })
    expect(oddSplit).toEqual([
      { label: 'CGST', rateBps: 250, rateText: '2.50%', amountMinor: 50 },
      { label: 'SGST', rateBps: 250, rateText: '2.50%', amountMinor: 51 },
    ])
    expect(oddSplit[0]!.amountMinor + oddSplit[1]!.amountMinor).toBe(101)
  })

  it('keeps single tax line for non-India agencies or IGST', () => {
    expect(
      computeTaxBreakdown({
        taxMinor: 2000,
        taxRateBps: 2000,
        taxLabel: 'VAT',
        countryCode: 'GB',
      }),
    ).toEqual([{ label: 'VAT', rateBps: 2000, rateText: '20%', amountMinor: 2000 }])

    expect(
      computeTaxBreakdown({
        taxMinor: 1800,
        taxRateBps: 1800,
        taxLabel: 'IGST',
        countryCode: 'IN',
      }),
    ).toEqual([{ label: 'IGST', rateBps: 1800, rateText: '18%', amountMinor: 1800 }])
  })

  it('formats fractional and integer percentages cleanly', () => {
    expect(formatTaxPercent(1800)).toBe('18%')
    expect(formatTaxPercent(250)).toBe('2.50%')
    expect(formatTaxPercent(125)).toBe('1.25%')
  })
})
