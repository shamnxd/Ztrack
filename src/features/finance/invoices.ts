import type { BadgeTone } from '@/components/ui'
import type { InvoiceGstMode } from '@/lib/money/tax'
import { normalizeArabicSearch } from '@/lib/i18n/arabic'
import { getSupabaseClient } from '@/lib/supabase/client'
import { toAppError } from '@/lib/supabase/errors'
import {
  type PagedResult,
  buildPagedResult,
  escapeForOrFilter,
  resolvePaginationRange,
} from '@/lib/supabase/pagination'
import type {
  InvoiceDocumentType,
  InvoiceRecord,
  InvoiceStatus,
  TablesInsert,
  TablesUpdate,
} from '@/types/database'

import {
  DEFAULT_CREDIT_NOTE_PREFIX,
  DEFAULT_INVOICE_PREFIX,
  normalizeInvoicePrefix,
  sanitizeInvoiceStartNumber,
} from './invoice-presets'

export const INVOICE_TYPE_LABELS: Readonly<Record<InvoiceDocumentType, string>> = {
  tax_invoice: 'Tax invoice',
  credit_note: 'Credit note',
}

export const INVOICE_STATUS_LABELS: Readonly<Record<InvoiceStatus, string>> = {
  draft: 'Draft',
  issued: 'Issued',
  paid: 'Paid',
  voided: 'Voided',
}

export const INVOICE_STATUS_TONES: Readonly<Record<InvoiceStatus, BadgeTone>> = {
  draft: 'neutral',
  issued: 'info',
  paid: 'positive',
  voided: 'neutral',
}

export function computeInvoiceTaxAndTotal(
  subtotalMinor: number,
  taxRateBps: number,
): { taxMinor: number; totalMinor: number } {
  const taxMinor = Math.round((subtotalMinor * taxRateBps) / 10_000)
  return { taxMinor, totalMinor: subtotalMinor + taxMinor }
}

export interface InvoiceNumberOptions {
  readonly invoicePrefix?: string | null
  readonly creditNotePrefix?: string | null
  readonly startingNumber?: number | null
  readonly includeYear?: boolean
  readonly year?: number
}

function buildInvoiceFullPrefix(
  documentType: InvoiceDocumentType,
  options?: InvoiceNumberOptions,
): string {
  const basePrefix =
    documentType === 'credit_note'
      ? normalizeInvoicePrefix(options?.creditNotePrefix, DEFAULT_CREDIT_NOTE_PREFIX)
      : normalizeInvoicePrefix(options?.invoicePrefix, DEFAULT_INVOICE_PREFIX)

  if (options?.includeYear) {
    const year = options.year ?? new Date().getFullYear()
    return `${basePrefix}-${year}-`
  }
  return `${basePrefix}-`
}

/** Formats a formatted sample number for Settings preview (e.g. `INV-0001` or `KC-2026-0100`). */
export function formatInvoiceNumberSample(
  documentType: InvoiceDocumentType,
  options?: InvoiceNumberOptions,
): string {
  const fullPrefix = buildInvoiceFullPrefix(documentType, options)
  const start = sanitizeInvoiceStartNumber(options?.startingNumber)
  return `${fullPrefix}${String(start).padStart(4, '0')}`
}

/**
 * Suggests the next sequential invoice or credit-note number (e.g. `INV-0001` /
 * `CN-0001`), honoring the agency's configured prefix, optional year segment,
 * and minimum starting sequence number.
 */
export function suggestNextInvoiceNumber(
  existing: readonly InvoiceRecord[],
  documentType: InvoiceDocumentType,
  options?: InvoiceNumberOptions,
): string {
  const prefix = buildInvoiceFullPrefix(documentType, options)
  const startFloor = sanitizeInvoiceStartNumber(options?.startingNumber)
  let maxSeq = 0
  for (const row of existing) {
    if (!row.invoice_number.startsWith(prefix)) continue
    const suffix = row.invoice_number.slice(prefix.length)
    if (!/^\d+$/.test(suffix)) continue
    const num = Number.parseInt(suffix, 10)
    if (Number.isFinite(num) && num > maxSeq) maxSeq = num
  }
  const nextSeq = Math.max(startFloor, maxSeq + 1)
  return `${prefix}${String(nextSeq).padStart(4, '0')}`
}

export interface InvoiceStructuredLineItem {
  readonly description: string
  readonly kindLabel?: string | null
  readonly sacCode?: string | null
  readonly quantity: number
  readonly unitAmountMinor: number
  readonly amountMinor: number
  readonly taxable: boolean
}

export interface SaveInvoiceInput {
  readonly rentalId: string | null
  readonly customerId: string
  readonly documentType: InvoiceDocumentType
  readonly invoiceNumber: string
  readonly status: InvoiceStatus
  readonly currency: string
  readonly issuedOn: string
  readonly dueOn: string | null
  readonly subtotalMinor: number
  readonly taxRateBps: number
  readonly taxMinor: number
  readonly totalMinor: number
  readonly taxLabel: string | null
  readonly lineSummary: string
  readonly notes: string | null
  readonly sacCode?: string | null
  readonly placeOfSupply?: string | null
  readonly gstMode?: InvoiceGstMode
  readonly sellerGstin?: string | null
  readonly customerGstin?: string | null
  readonly lineItems?: readonly InvoiceStructuredLineItem[]
  readonly rentalLineItemId?: string | null
}

export async function fetchInvoices(organizationId: string): Promise<InvoiceRecord[]> {
  const { data, error } = await getSupabaseClient()
    .from('invoices')
    .select('*')
    .eq('organization_id', organizationId)
    .order('issued_on', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(2000)

  if (error) throw toAppError(error)
  return data ?? []
}

export interface InvoicesPageQuery {
  readonly organizationId: string
  readonly search?: string
  readonly documentType?: '' | InvoiceDocumentType
  readonly status?: '' | InvoiceStatus
  readonly page?: number
  readonly pageSize?: number
}

export async function fetchInvoicesPage(
  query: InvoicesPageQuery,
): Promise<PagedResult<InvoiceRecord>> {
  const { page, pageSize, from, to } = resolvePaginationRange(query.page, query.pageSize)
  const supabase = getSupabaseClient()
  let request = supabase
    .from('invoices')
    .select('*', { count: 'exact' })
    .eq('organization_id', query.organizationId)

  if (query.documentType) {
    request = request.eq('document_type', query.documentType)
  }
  if (query.status) {
    request = request.eq('status', query.status)
  }

  const search = escapeForOrFilter(query.search ?? '')
  if (search.length > 0) {
    const pattern = `%${search}%`
    const normalized = normalizeArabicSearch(search)
    const customerClauses = [
      `display_name.ilike.${pattern}`,
      `name_ar.ilike.${pattern}`,
      ...(normalized ? [`name_search_normalized.ilike.%${normalized}%`] : []),
    ]
    const [customersRes, rentalsRes] = await Promise.all([
      supabase
        .from('customers')
        .select('id')
        .eq('organization_id', query.organizationId)
        .or(customerClauses.join(','))
        .limit(200),
      supabase
        .from('rentals')
        .select('id')
        .eq('organization_id', query.organizationId)
        .ilike('reference', pattern)
        .limit(200),
    ])

    if (customersRes.error) throw toAppError(customersRes.error)
    if (rentalsRes.error) throw toAppError(rentalsRes.error)

    const clauses = [`invoice_number.ilike.${pattern}`, `line_summary.ilike.${pattern}`]
    const customerIds = (customersRes.data ?? []).map((c) => c.id)
    if (customerIds.length > 0) {
      clauses.push(`customer_id.in.(${customerIds.join(',')})`)
    }
    const rentalIds = (rentalsRes.data ?? []).map((r) => r.id)
    if (rentalIds.length > 0) {
      clauses.push(`rental_id.in.(${rentalIds.join(',')})`)
    }
    request = request.or(clauses.join(','))
  }

  const { data, error, count } = await request
    .order('issued_on', { ascending: false })
    .order('created_at', { ascending: false })
    .order('id', { ascending: true })
    .range(from, to)

  if (error) throw toAppError(error)
  return buildPagedResult(data ?? [], count, page, pageSize)
}

export async function fetchInvoice(invoiceId: string): Promise<InvoiceRecord> {
  const { data, error } = await getSupabaseClient()
    .from('invoices')
    .select('*')
    .eq('id', invoiceId)
    .single()

  if (error) throw toAppError(error)
  return data
}

export async function createInvoice(
  organizationId: string,
  input: SaveInvoiceInput,
): Promise<InvoiceRecord> {
  const payload: TablesInsert<'invoices'> = {
    organization_id: organizationId,
    rental_id: input.rentalId,
    customer_id: input.customerId,
    document_type: input.documentType,
    invoice_number: input.invoiceNumber,
    status: input.status,
    currency: input.currency,
    issued_on: input.issuedOn,
    due_on: input.dueOn,
    subtotal_minor: input.subtotalMinor,
    tax_rate_bps: input.taxRateBps,
    tax_minor: input.taxMinor,
    total_minor: input.totalMinor,
    tax_label: input.taxLabel,
    line_summary: input.lineSummary,
    notes: input.notes,
    ...(input.sacCode !== undefined ? { sac_code: input.sacCode } : {}),
    ...(input.placeOfSupply !== undefined ? { place_of_supply: input.placeOfSupply } : {}),
    ...(input.gstMode !== undefined ? { gst_mode: input.gstMode } : {}),
    ...(input.sellerGstin !== undefined ? { seller_gstin: input.sellerGstin } : {}),
    ...(input.customerGstin !== undefined ? { customer_gstin: input.customerGstin } : {}),
    ...(input.lineItems !== undefined ? { line_items: input.lineItems as unknown[] } : {}),
    ...(input.rentalLineItemId !== undefined
      ? { rental_line_item_id: input.rentalLineItemId }
      : {}),
  }

  const { data, error } = await getSupabaseClient()
    .from('invoices')
    .insert(payload)
    .select('*')
    .single()

  if (error) throw toAppError(error)
  return data
}

export async function updateInvoice(
  invoiceId: string,
  input: Partial<SaveInvoiceInput> & { voidedAt?: string | null },
): Promise<InvoiceRecord> {
  const payload: TablesUpdate<'invoices'> = {
    ...(input.rentalId !== undefined ? { rental_id: input.rentalId } : {}),
    ...(input.customerId !== undefined ? { customer_id: input.customerId } : {}),
    ...(input.documentType !== undefined ? { document_type: input.documentType } : {}),
    ...(input.invoiceNumber !== undefined ? { invoice_number: input.invoiceNumber } : {}),
    ...(input.status !== undefined ? { status: input.status } : {}),
    ...(input.currency !== undefined ? { currency: input.currency } : {}),
    ...(input.issuedOn !== undefined ? { issued_on: input.issuedOn } : {}),
    ...(input.dueOn !== undefined ? { due_on: input.dueOn } : {}),
    ...(input.subtotalMinor !== undefined ? { subtotal_minor: input.subtotalMinor } : {}),
    ...(input.taxRateBps !== undefined ? { tax_rate_bps: input.taxRateBps } : {}),
    ...(input.taxMinor !== undefined ? { tax_minor: input.taxMinor } : {}),
    ...(input.totalMinor !== undefined ? { total_minor: input.totalMinor } : {}),
    ...(input.taxLabel !== undefined ? { tax_label: input.taxLabel } : {}),
    ...(input.lineSummary !== undefined ? { line_summary: input.lineSummary } : {}),
    ...(input.notes !== undefined ? { notes: input.notes } : {}),
    ...(input.sacCode !== undefined ? { sac_code: input.sacCode } : {}),
    ...(input.placeOfSupply !== undefined ? { place_of_supply: input.placeOfSupply } : {}),
    ...(input.gstMode !== undefined ? { gst_mode: input.gstMode } : {}),
    ...(input.sellerGstin !== undefined ? { seller_gstin: input.sellerGstin } : {}),
    ...(input.customerGstin !== undefined ? { customer_gstin: input.customerGstin } : {}),
    ...(input.lineItems !== undefined ? { line_items: input.lineItems as unknown[] } : {}),
    ...(input.voidedAt !== undefined ? { voided_at: input.voidedAt } : {}),
    ...(input.rentalLineItemId !== undefined
      ? { rental_line_item_id: input.rentalLineItemId }
      : {}),
  }

  const { data, error } = await getSupabaseClient()
    .from('invoices')
    .update(payload)
    .eq('id', invoiceId)
    .select('*')
    .single()

  if (error) throw toAppError(error)
  return data
}

export async function deleteInvoice(invoiceId: string): Promise<void> {
  const { error } = await getSupabaseClient().from('invoices').delete().eq('id', invoiceId)
  if (error) throw toAppError(error)
}
