import { formatMoney, getCurrencySymbol } from '@/lib/money/money'
import type { InvoiceGstMode } from '@/lib/money/tax'
import type {
  Customer,
  InvoiceDocumentType,
  InvoicePresetId,
  InvoiceRecord,
  InvoiceStatus,
  Organization,
  RentalBoardEntry,
  RentalLineItem,
} from '@/types/database'

import { DEFAULT_INVOICE_PRESET, type InvoiceTemplatePreferences } from './invoice-presets'

export interface InvoicePdfLineItem {
  readonly description: string
  readonly kindLabel?: string | null
  readonly sacCode?: string | null
  readonly quantity: number
  readonly unitAmountMinor: number
  readonly amountMinor: number
  readonly isTaxable: boolean
}

export interface InvoicePdfData {
  readonly preset: InvoicePresetId
  readonly documentType: InvoiceDocumentType
  readonly invoiceNumber: string
  readonly status: InvoiceStatus
  readonly currency: string
  readonly issuedOn: string
  readonly dueOn: string | null
  readonly sacCode?: string | null
  readonly placeOfSupply?: string | null
  readonly gstMode?: InvoiceGstMode
  readonly agency: {
    readonly name: string
    readonly legalName: string | null
    readonly taxIdentifier: string | null
    readonly email: string | null
    readonly phone: string | null
    readonly website: string | null
    readonly addressLines: readonly string[]
    readonly countryCode?: string | null
    readonly timeZone: string
    readonly locale: string
    readonly logoUrl: string | null
  }
  readonly customer: {
    readonly displayName: string
    readonly taxIdentifier?: string | null
    readonly email: string | null
    readonly phone: string | null
    readonly addressLines: readonly string[]
  }
  readonly rental: {
    readonly reference: string
    readonly vehicleLabel: string | null
    readonly vehiclePlate: string | null
    readonly pickupAt: string | null
    readonly returnAt: string | null
  } | null
  readonly lineItems: readonly InvoicePdfLineItem[]
  readonly lineSummary: string
  readonly subtotalMinor: number
  readonly taxRateBps: number
  readonly taxLabel: string | null
  readonly taxMinor: number
  readonly totalMinor: number
  readonly paidMinor: number | null
  readonly balanceDueMinor: number | null
  readonly notes: string | null
  readonly paymentDetails: string | null
  readonly footer: string | null
}

function buildAddressLines(parts: {
  address_line1?: string | null
  address_line2?: string | null
  city?: string | null
  region?: string | null
  postal_code?: string | null
  country_code?: string | null
}): string[] {
  const lines: string[] = []
  if (parts.address_line1?.trim()) lines.push(parts.address_line1.trim())
  if (parts.address_line2?.trim()) lines.push(parts.address_line2.trim())
  const cityLine = [parts.city, parts.region, parts.postal_code]
    .map((v) => v?.trim())
    .filter((v): v is string => Boolean(v))
    .join(', ')
  if (cityLine) lines.push(cityLine)
  if (parts.country_code?.trim()) lines.push(parts.country_code.trim().toUpperCase())
  return lines
}

const CHARGE_KIND_LABELS: Record<string, string> = {
  base_rental: 'Rental rate',
  additional_driver: 'Additional driver',
  delivery: 'Delivery',
  collection: 'Collection',
  child_seat: 'Child seat',
  insurance: 'Insurance',
  cleaning: 'Cleaning',
  late_return: 'Late return',
  fuel: 'Fuel',
  damage: 'Damage',
  adjustment: 'Adjustment',
  discount: 'Discount',
  other: 'Charge',
}

export type InvoiceCustomerLike = Pick<
  Customer,
  | 'display_name'
  | 'email'
  | 'phone'
  | 'address_line1'
  | 'address_line2'
  | 'city'
  | 'region'
  | 'postal_code'
  | 'country_code'
>

export interface BuildInvoicePdfInput {
  readonly invoice: InvoiceRecord
  readonly organization: Pick<
    Organization,
    | 'name'
    | 'legal_name'
    | 'tax_identifier'
    | 'email'
    | 'phone'
    | 'website'
    | 'address_line1'
    | 'address_line2'
    | 'city'
    | 'region'
    | 'postal_code'
    | 'country_code'
    | 'time_zone'
    | 'locale'
  >
  readonly customer?: InvoiceCustomerLike | null
  readonly customerNameFallback?: string
  readonly rental?: RentalBoardEntry | null
  readonly rentalRefFallback?: string | null
  readonly rentalLineItems?: readonly RentalLineItem[]
  readonly livePaidMinor?: number | null
  readonly liveDueMinor?: number | null
  readonly templatePrefs?: Partial<InvoiceTemplatePreferences>
  readonly logoUrl?: string | null
}

/**
 * Normalizes an invoice record plus related agency, customer, and contract
 * context into a single snapshot shared by the on-screen preview dialog and
 * the `@react-pdf/renderer` document generator.
 */
const WINANSI_SAFE_SYMBOL = /^[\u0020-\u00FF\u20AC]+$/

/**
 * Built-in Type1 Helvetica in PDF only covers WinAnsiEncoding (Latin-1 + €).
 * Currencies whose narrow symbol sits outside that range (e.g. ₹ INR, ₫ VND, ₺ TRY)
 * would render as missing-glyph boxes in PDF viewers, so we format those with
 * the explicit ISO 4217 code instead ("INR 1,200.00").
 */
export function formatPdfMoney(amountMinor: number, currency: string, locale = 'en'): string {
  const code = currency.toUpperCase()
  const symbol = getCurrencySymbol(code, locale)
  if (!WINANSI_SAFE_SYMBOL.test(symbol)) {
    const num = formatMoney(amountMinor, code, { locale, withoutSymbol: true })
    return `${code} ${num}`
  }
  return formatMoney(amountMinor, code, { locale })
}

export function buildInvoicePdfData(input: BuildInvoicePdfInput): InvoicePdfData {
  const {
    invoice,
    organization,
    customer,
    customerNameFallback = 'Customer',
    rental,
    rentalRefFallback = null,
    rentalLineItems,
    livePaidMinor = null,
    liveDueMinor = null,
    templatePrefs,
    logoUrl = null,
  } = input

  const nonTaxLines = (rentalLineItems ?? []).slice().sort((a, b) => a.sort_order - b.sort_order)

  const storedLines: InvoicePdfLineItem[] = Array.isArray(invoice.line_items)
    ? invoice.line_items
        .filter((item): item is Record<string, unknown> =>
          Boolean(item && typeof item === 'object'),
        )
        .map((item) => ({
          description:
            typeof item.description === 'string' && item.description.trim()
              ? item.description
              : invoice.line_summary || 'Rental services',
          kindLabel: typeof item.kindLabel === 'string' ? item.kindLabel : null,
          sacCode:
            typeof item.sacCode === 'string' && item.sacCode.trim()
              ? item.sacCode.trim()
              : (invoice.sac_code ?? null),
          quantity: typeof item.quantity === 'number' && item.quantity > 0 ? item.quantity : 1,
          unitAmountMinor:
            typeof item.unitAmountMinor === 'number'
              ? item.unitAmountMinor
              : typeof item.amountMinor === 'number'
                ? item.amountMinor
                : 0,
          amountMinor: typeof item.amountMinor === 'number' ? item.amountMinor : 0,
          isTaxable: item.taxable !== false && item.isTaxable !== false,
        }))
    : []

  const mappedLines: InvoicePdfLineItem[] =
    storedLines.length > 0
      ? storedLines
      : invoice.document_type === 'tax_invoice' && nonTaxLines.length > 0
        ? nonTaxLines.map((item) => ({
            description: item.description,
            kindLabel: CHARGE_KIND_LABELS[item.kind] ?? 'Charge',
            sacCode: invoice.sac_code ?? null,
            quantity: item.quantity,
            unitAmountMinor: item.unit_amount_minor,
            amountMinor: item.amount_minor,
            isTaxable: item.is_taxable,
          }))
        : [
            {
              description:
                invoice.line_summary ||
                (invoice.document_type === 'credit_note' ? 'Credit adjustment' : 'Rental services'),
              kindLabel: invoice.document_type === 'credit_note' ? 'Credit' : 'Summary',
              sacCode: invoice.sac_code ?? null,
              quantity: 1,
              unitAmountMinor: invoice.subtotal_minor,
              amountMinor: invoice.subtotal_minor,
              isTaxable: invoice.tax_minor > 0,
            },
          ]

  const paidMinor =
    invoice.document_type === 'tax_invoice' && invoice.status !== 'voided'
      ? invoice.status === 'paid' && livePaidMinor == null
        ? invoice.total_minor
        : livePaidMinor
      : null

  const balanceDueMinor =
    invoice.document_type === 'tax_invoice' && invoice.status !== 'voided'
      ? invoice.status === 'paid' && liveDueMinor == null
        ? 0
        : liveDueMinor
      : null

  const vehicleLabel = rental
    ? [
        rental.vehicle_make,
        rental.vehicle_model,
        rental.vehicle_model_year ? `${rental.vehicle_model_year}` : null,
      ]
        .filter(Boolean)
        .join(' ')
    : null

  const rentalReference = rental?.reference ?? rentalRefFallback
  const pickupAt = rental ? (rental.picked_up_at ?? rental.starts_at) : null
  const returnAt = rental ? (rental.returned_at ?? rental.ends_at) : null

  return {
    preset: templatePrefs?.invoicePreset ?? DEFAULT_INVOICE_PRESET,
    documentType: invoice.document_type,
    invoiceNumber: invoice.invoice_number,
    status: invoice.status,
    currency: invoice.currency,
    issuedOn: invoice.issued_on,
    dueOn: invoice.due_on,
    sacCode: invoice.sac_code ?? null,
    placeOfSupply: invoice.place_of_supply ?? null,
    gstMode: invoice.gst_mode ?? 'auto',
    agency: {
      name: organization.name,
      legalName: organization.legal_name,
      taxIdentifier: invoice.seller_gstin?.trim() || organization.tax_identifier,
      email: organization.email,
      phone: organization.phone,
      website: organization.website,
      addressLines: buildAddressLines(organization),
      countryCode: organization.country_code ?? null,
      timeZone: organization.time_zone || 'UTC',
      locale: organization.locale || 'en',
      logoUrl,
    },
    customer: {
      displayName: customer?.display_name ?? customerNameFallback,
      taxIdentifier:
        invoice.customer_gstin?.trim() ||
        ('tax_identifier' in (customer ?? {})
          ? ((customer as { tax_identifier?: string | null }).tax_identifier ?? null)
          : null),
      email: customer?.email ?? null,
      phone: customer?.phone ?? null,
      addressLines: customer ? buildAddressLines(customer) : [],
    },
    rental: rentalReference
      ? {
          reference: rentalReference,
          vehicleLabel: vehicleLabel || null,
          vehiclePlate: rental?.vehicle_plate ?? null,
          pickupAt,
          returnAt,
        }
      : null,
    lineItems: mappedLines,
    lineSummary: invoice.line_summary,
    subtotalMinor: invoice.subtotal_minor,
    taxRateBps: invoice.tax_rate_bps,
    taxLabel: invoice.tax_label,
    taxMinor: invoice.tax_minor,
    totalMinor: invoice.total_minor,
    paidMinor,
    balanceDueMinor,
    notes: invoice.notes,
    paymentDetails: templatePrefs?.invoicePaymentDetails?.trim() || null,
    footer: templatePrefs?.invoiceFooter?.trim() || null,
  }
}

export function invoiceFileName(data: Pick<InvoicePdfData, 'invoiceNumber'>): string {
  const safe = data.invoiceNumber.replace(/[^A-Za-z0-9._-]/g, '-') || 'invoice'
  return `${safe}.pdf`
}
