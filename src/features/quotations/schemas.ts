import { z } from 'zod'

import { minorToDecimalString } from '@/lib/money/money'
import type { Quotation, QuotationItem, RentalRatePlan } from '@/types/database'

export const DEFAULT_QUOTATION_PREFIX = 'QTN'

export const DEFAULT_QUOTATION_TERMS = [
  '1. Comprehensive insurance and regular maintenance included.',
  '2. Fuel and traffic fines are excluded.',
  '3. Quotation is valid for 15 days from the quote date.',
].join('\n')

export const quotationItemSchema = z.object({
  vehicle_id: z.string().uuid().nullable().optional().default(null),
  vehicle_model: z
    .string()
    .trim()
    .min(1, 'Vehicle model is required.')
    .max(160, 'Vehicle model is too long.'),
  unit: z.string().trim().min(1, 'Unit is required.').max(60, 'Unit is too long.'),
  price_minor: z.number().int().min(0, 'Price cannot be negative.'),
})

export const quotationFormSchema = z.object({
  quotation_number: z
    .string()
    .trim()
    .max(40, 'Quotation number is too long.')
    .optional()
    .default(''),
  quote_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid date.'),
  customer_id: z.string().uuid().nullable().optional().default(null),
  recipient_name: z
    .string()
    .trim()
    .min(1, 'Recipient name is required.')
    .max(180, 'Recipient name is too long.'),
  recipient_name_ar: z
    .string()
    .trim()
    .max(180, 'Arabic recipient name is too long.')
    .nullable()
    .optional(),
  currency: z
    .string()
    .trim()
    .regex(/^[A-Z]{3}$/, 'Select a 3-letter currency code.'),
  items: z.array(quotationItemSchema).min(1, 'Add at least one vehicle line item.'),
  terms: z.string().max(4000, 'Terms text is too long.').nullable().optional(),
  notes: z.string().max(2000, 'Notes text is too long.').nullable().optional(),
})

export const quotationSettingsSchema = z.object({
  prefix: z
    .string()
    .trim()
    .min(1, 'Quotation prefix is required.')
    .max(20, 'Quotation prefix must be 20 characters or less.'),
  next_number: z
    .number()
    .int('Enter a whole number.')
    .min(1, 'Next quotation number must be at least 1.')
    .max(9999999, 'Next quotation number is too large.'),
  terms: z.string().max(4000, 'Terms text is too long.').nullable().optional(),
})

export type QuotationFormValues = z.infer<typeof quotationFormSchema>
export type QuotationSettingsValues = z.infer<typeof quotationSettingsSchema>

/** Formats minor units into the grouped decimal string printed in quotation tables (e.g. `140.000` for OMR). */
export function formatQuotationPrice(amountMinor: number, currency: string): string {
  const plain = minorToDecimalString(amountMinor, currency)
  const dotIndex = plain.indexOf('.')
  if (dotIndex < 0) {
    return plain.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  }
  const intPart = plain.slice(0, dotIndex).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  const fracPart = plain.slice(dotIndex)
  return `${intPart}${fracPart}`
}

/** Formats ISO date `YYYY-MM-DD` as `DD.MM.YYYY` matching the client's quotation template. */
export function formatQuotationDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim())
  if (!match) return isoDate
  return `${match[3]}.${match[2]}.${match[1]}`
}

/** Formats a preview of the next auto-generated quotation number matching SQL `app.assign_quotation_number()`. */
export function formatNextQuotationNumberPreview(prefix: string, nextNumber: number): string {
  const cleanPrefix = prefix.trim() || DEFAULT_QUOTATION_PREFIX
  const padded = String(Math.max(1, Math.trunc(nextNumber))).padStart(4, '0')
  return cleanPrefix.endsWith('-') || cleanPrefix.endsWith('/')
    ? `${cleanPrefix}${padded}`
    : `${cleanPrefix}-${padded}`
}

/** Safely coerces JSONB `items` from PostgREST or drafts into typed `QuotationItem[]`. */
export function parseQuotationItems(raw: unknown): QuotationItem[] {
  if (!Array.isArray(raw)) return []
  const items: QuotationItem[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const row = entry as Record<string, unknown>
    const vehicleModel = typeof row.vehicle_model === 'string' ? row.vehicle_model : ''
    const unit = typeof row.unit === 'string' ? row.unit : ''
    const priceMinor =
      typeof row.price_minor === 'number' && Number.isFinite(row.price_minor)
        ? Math.max(0, Math.round(row.price_minor))
        : 0
    const vehicleId = typeof row.vehicle_id === 'string' && row.vehicle_id ? row.vehicle_id : null
    items.push({
      vehicle_id: vehicleId,
      vehicle_model: vehicleModel,
      unit,
      price_minor: priceMinor,
    })
  }
  return items
}

/** Splits stored terms text into clean non-empty lines for rendering. */
export function splitQuotationTermsLines(terms: string | null | undefined): string[] {
  if (!terms) return []
  return terms
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
}

export interface QuotationRateSource {
  readonly daily_rate_minor: number
  readonly monthly_rate_minor?: number | null
}

/**
 * Calculates a suggested quotation price (in minor units) from a vehicle's
 * daily/monthly rate and the quoted `unit` text (e.g. `1 Day`, `2 Weeks`, `1 Month`).
 */
export function calculateQuotationVehicleRateMinor(
  vehicle: QuotationRateSource,
  unit: string,
  monthlyDays = 30,
): number {
  const trimmed = unit.trim().toLowerCase()
  const match = /^(\d+(?:\.\d+)?)/.exec(trimmed)
  const rawQty = match ? Number(match[1]) : 1
  const qty = Number.isFinite(rawQty) && rawQty > 0 ? rawQty : 1

  const safeMonthlyDays = Math.max(1, Math.trunc(monthlyDays))
  if (trimmed.includes('month')) {
    const monthlyBase =
      vehicle.monthly_rate_minor !== null &&
      vehicle.monthly_rate_minor !== undefined &&
      vehicle.monthly_rate_minor > 0
        ? vehicle.monthly_rate_minor
        : vehicle.daily_rate_minor * safeMonthlyDays
    return Math.max(0, Math.round(monthlyBase * qty))
  }

  if (trimmed.includes('week')) {
    return Math.max(0, Math.round(vehicle.daily_rate_minor * 7 * qty))
  }

  return Math.max(0, Math.round(vehicle.daily_rate_minor * qty))
}

export interface QuotationRentalPrefill {
  readonly quotationId: string
  readonly quotationNumber: string
  readonly customerId: string | null
  readonly recipientName: string
  readonly vehicleId: string | null
  readonly vehicleModel: string | null
  readonly ratePlan: RentalRatePlan
  readonly rateMinor: number | null
  readonly notes: string
}

/**
 * Extracts best-effort prefill fields for `/rentals/new?quotationId=...`
 * from a saved quotation's customer and primary line item.
 */
export function inferRentalPrefillFromQuotation(quotation: Quotation): QuotationRentalPrefill {
  const items = parseQuotationItems(quotation.items)
  const primaryItem = items.find((item) => item.vehicle_id) ?? items[0] ?? null

  const unitText = (primaryItem?.unit ?? '').toLowerCase()
  let ratePlan: RentalRatePlan = 'daily'
  if (unitText.includes('month')) {
    ratePlan = 'monthly'
  } else if (unitText.includes('week')) {
    ratePlan = 'weekly'
  }

  const itemSummary = items
    .map(
      (item) =>
        `${item.vehicle_model} (${item.unit} — ${formatQuotationPrice(item.price_minor, quotation.currency)} ${quotation.currency})`,
    )
    .join('; ')

  const noteLines = [
    `Quoted via ${quotation.quotation_number} (${formatQuotationDate(quotation.quote_date)}) for ${quotation.recipient_name}`,
    itemSummary ? `Items: ${itemSummary}` : '',
    quotation.notes?.trim() ? quotation.notes.trim() : '',
  ].filter(Boolean)

  return {
    quotationId: quotation.id,
    quotationNumber: quotation.quotation_number,
    customerId: quotation.customer_id,
    recipientName: quotation.recipient_name,
    vehicleId: primaryItem?.vehicle_id ?? null,
    vehicleModel: primaryItem?.vehicle_model ?? null,
    ratePlan,
    rateMinor: primaryItem ? primaryItem.price_minor : null,
    notes: noteLines.join('\n'),
  }
}
