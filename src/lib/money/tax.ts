/**
 * Tax formatting and jurisdiction breakdown helpers.
 *
 * Keeps GST / VAT display and India intra-state CGST + SGST splitting consistent
 * across settings, rental quotes, contracts, invoices, previews, PDFs, and expenses.
 */

export interface TaxBreakdownLine {
  readonly label: string
  readonly rateBps: number
  readonly rateText: string
  readonly amountMinor: number
}

/** Formats basis points cleanly as a percentage (e.g. 1800 -> "18%", 900 -> "9%", 750 -> "7.50%"). */
export function formatTaxPercent(taxRateBps: number): string {
  const percent = taxRateBps / 100
  return `${Number.isInteger(percent) ? percent : percent.toFixed(2)}%`
}

/** Whether tax is enabled in agency settings, falling back gracefully for partial test fixtures. */
export function isAgencyTaxEnabled(
  settings:
    | { readonly tax_enabled?: boolean | null; readonly tax_rate_bps?: number | null }
    | null
    | undefined,
): boolean {
  if (!settings) return false
  if (typeof settings.tax_enabled === 'boolean') return settings.tax_enabled
  return (settings.tax_rate_bps ?? 0) > 0
}

/** Sensible tax label default when the agency has not entered a custom one. */
export function resolveDefaultTaxLabel(
  countryCode: string | null | undefined,
  configuredLabel?: string | null,
): string {
  const trimmed = configuredLabel?.trim()
  if (trimmed) return trimmed
  return countryCode?.trim().toUpperCase() === 'IN' ? 'GST' : 'Tax'
}

/**
 * India GST is presented as an equal CGST + SGST split (50% / 50%) unless the
 * agency explicitly labelled the charge as IGST, VAT, or another non-split tax.
 */
export function shouldSplitIndiaGst(options: {
  readonly countryCode?: string | null
  readonly taxLabel?: string | null
}): boolean {
  if (options.countryCode?.trim().toUpperCase() !== 'IN') return false
  const upper = (options.taxLabel ?? '').trim().toUpperCase()
  if (!upper || upper === 'TAX' || upper === 'TAX / VAT') return true
  if (
    upper.includes('IGST') ||
    upper.includes('VAT') ||
    upper.includes('CGST') ||
    upper.includes('SGST')
  ) {
    return false
  }
  return upper.includes('GST')
}

/**
 * Produces display-ready tax lines. For India GST agencies (`countryCode === 'IN'`),
 * splits `taxMinor` and `taxRateBps` into `CGST` and `SGST` while guaranteeing
 * that the split minor amounts sum strictly to `taxMinor`.
 */
export function computeTaxBreakdown(input: {
  readonly taxMinor: number
  readonly taxRateBps: number
  readonly taxLabel?: string | null
  readonly countryCode?: string | null
}): readonly TaxBreakdownLine[] {
  if (shouldSplitIndiaGst({ countryCode: input.countryCode, taxLabel: input.taxLabel })) {
    const cgstMinor = Math.floor(input.taxMinor / 2)
    const sgstMinor = input.taxMinor - cgstMinor
    const halfBps = input.taxRateBps / 2
    const halfRateText = formatTaxPercent(halfBps)
    return [
      { label: 'CGST', rateBps: halfBps, rateText: halfRateText, amountMinor: cgstMinor },
      { label: 'SGST', rateBps: halfBps, rateText: halfRateText, amountMinor: sgstMinor },
    ]
  }

  return [
    {
      label: input.taxLabel?.trim() || 'Tax',
      rateBps: input.taxRateBps,
      rateText: formatTaxPercent(input.taxRateBps),
      amountMinor: input.taxMinor,
    },
  ]
}
