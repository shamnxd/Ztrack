import type { BadgeTone } from '@/components/ui'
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

/** Suggests the next sequential invoice or credit-note number (e.g. INV-0001 / CN-0001). */
export function suggestNextInvoiceNumber(
  existing: readonly InvoiceRecord[],
  documentType: InvoiceDocumentType,
): string {
  const prefix = documentType === 'credit_note' ? 'CN-' : 'INV-'
  let maxSeq = 0
  for (const row of existing) {
    if (!row.invoice_number.startsWith(prefix)) continue
    const num = Number.parseInt(row.invoice_number.slice(prefix.length), 10)
    if (Number.isFinite(num) && num > maxSeq) maxSeq = num
  }
  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`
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
  readonly rentalLineItemId?: string | null
}

export async function fetchInvoices(organizationId: string): Promise<InvoiceRecord[]> {
  const { data, error } = await getSupabaseClient()
    .from('invoices')
    .select('*')
    .eq('organization_id', organizationId)
    .order('issued_on', { ascending: false })
    .order('created_at', { ascending: false })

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
    const [customersRes, rentalsRes] = await Promise.all([
      supabase
        .from('customers')
        .select('id')
        .eq('organization_id', query.organizationId)
        .ilike('display_name', pattern)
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
    ...(input.rentalLineItemId !== undefined
      ? { rental_line_item_id: input.rentalLineItemId }
      : {}),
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
    ...(input.voidedAt !== undefined ? { voided_at: input.voidedAt } : {}),
    ...(input.rentalLineItemId !== undefined
      ? { rental_line_item_id: input.rentalLineItemId }
      : {}),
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
