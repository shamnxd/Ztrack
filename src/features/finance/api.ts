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
  ApBill,
  ApBillPayment,
  ApBillStatus,
  PaymentMethod,
  RentalBoardEntry,
  RentalStatus,
  TablesInsert,
  TablesUpdate,
} from '@/types/database'

import { type ArAgingBucket, type DepositEscrowState, depositEscrowState } from './domain'

// =============================================================================
// Accounts Receivable & Security Deposits (derived from rental_board & payments)
// =============================================================================

export async function fetchReceivables(organizationId: string): Promise<RentalBoardEntry[]> {
  const { data, error } = await getSupabaseClient()
    .from('rental_board')
    .select('*')
    .eq('organization_id', organizationId)
    .in('status', ['reserved', 'active', 'completed'])
    .gt('balance_due_minor', 0)
    .order('ends_at', { ascending: true })
    .limit(2000)

  if (error) throw toAppError(error)
  return data ?? []
}

function buildRentalBoardSearchClauses(search: string): string {
  const pattern = `%${search}%`
  const normalized = normalizeArabicSearch(search)
  return [
    `reference.ilike.${pattern}`,
    `customer_name.ilike.${pattern}`,
    `customer_name_ar.ilike.${pattern}`,
    ...(normalized ? [`customer_name_search_normalized.ilike.%${normalized}%`] : []),
    `assigned_driver_name.ilike.${pattern}`,
    `assigned_driver_name_ar.ilike.${pattern}`,
    ...(normalized ? [`assigned_driver_name_search_normalized.ilike.%${normalized}%`] : []),
    `vehicle_plate.ilike.${pattern}`,
  ].join(',')
}

export interface ReceivablesPageQuery {
  readonly organizationId: string
  readonly search?: string
  readonly bucket?: '' | ArAgingBucket
  readonly status?: '' | RentalStatus
  /** UTC ms snapshot (day-level quantized) for aging cutoffs. */
  readonly nowIso?: string
  readonly page?: number
  readonly pageSize?: number
}

export async function fetchReceivablesPage(
  query: ReceivablesPageQuery,
): Promise<PagedResult<RentalBoardEntry>> {
  const { page, pageSize, from, to } = resolvePaginationRange(query.page, query.pageSize)
  let request = getSupabaseClient()
    .from('rental_board')
    .select('*', { count: 'exact' })
    .eq('organization_id', query.organizationId)
    .in('status', ['reserved', 'active', 'completed'])
    .gt('balance_due_minor', 0)

  if (query.status) {
    request = request.eq('status', query.status)
  }

  if (query.bucket) {
    const nowMs = query.nowIso ? new Date(query.nowIso).getTime() : Date.now()
    const cutoff1d = new Date(nowMs - 86_400_000).toISOString()
    const cutoff31d = new Date(nowMs - 31 * 86_400_000).toISOString()
    const cutoff61d = new Date(nowMs - 61 * 86_400_000).toISOString()
    if (query.bucket === 'current') {
      request = request.gt('ends_at', cutoff1d)
    } else if (query.bucket === '1_30') {
      request = request.lte('ends_at', cutoff1d).gt('ends_at', cutoff31d)
    } else if (query.bucket === '31_60') {
      request = request.lte('ends_at', cutoff31d).gt('ends_at', cutoff61d)
    } else if (query.bucket === '61_plus') {
      request = request.lte('ends_at', cutoff61d)
    }
  }

  const search = escapeForOrFilter(query.search ?? '')
  if (search.length > 0) {
    request = request.or(buildRentalBoardSearchClauses(search))
  }

  const { data, error, count } = await request
    .order('ends_at', { ascending: true })
    .order('id', { ascending: true })
    .range(from, to)

  if (error) throw toAppError(error)
  return buildPagedResult(data ?? [], count, page, pageSize)
}

export async function fetchOverpayments(organizationId: string): Promise<RentalBoardEntry[]> {
  const { data, error } = await getSupabaseClient()
    .from('rental_board')
    .select('*')
    .eq('organization_id', organizationId)
    .neq('status', 'draft')
    .lt('balance_due_minor', 0)
    .order('ends_at', { ascending: true })
    .limit(2000)

  if (error) throw toAppError(error)
  return data ?? []
}

export async function fetchDepositLedger(organizationId: string): Promise<RentalBoardEntry[]> {
  const { data, error } = await getSupabaseClient()
    .from('rental_board')
    .select('*')
    .eq('organization_id', organizationId)
    .or('deposit_minor.gt.0,deposit_held_minor.gt.0')
    .order('ends_at', { ascending: false })
    .limit(2000)

  if (error) throw toAppError(error)
  return data ?? []
}

export interface DepositsPageQuery {
  readonly organizationId: string
  readonly search?: string
  readonly escrowState?: '' | DepositEscrowState | 'active_escrow'
  readonly page?: number
  readonly pageSize?: number
}

export async function fetchDepositsPage(
  query: DepositsPageQuery,
): Promise<PagedResult<RentalBoardEntry>> {
  const { page, pageSize, from, to } = resolvePaginationRange(query.page, query.pageSize)
  const supabase = getSupabaseClient()
  let request = supabase
    .from('rental_board')
    .select('*', { count: 'exact' })
    .eq('organization_id', query.organizationId)
    .or('deposit_minor.gt.0,deposit_held_minor.gt.0')

  const state = query.escrowState
  if (state === 'needs_refund') {
    request = request
      .or('status.in.(completed,cancelled),returned_at.not.is.null')
      .gt('deposit_held_minor', 0)
  } else if (state === 'active_escrow') {
    request = request.or(
      'and(status.not.in.(completed,cancelled),returned_at.is.null),deposit_held_minor.gt.0',
    )
  } else if (state === 'settled' || state === 'awaiting_collection' || state === 'held') {
    // `awaiting_collection` / `held` compare deposit_held_minor vs deposit_minor, so resolve matching IDs first.
    const { data: candidates, error: candErr } = await supabase
      .from('rental_board')
      .select('id, status, returned_at, deposit_minor, deposit_held_minor')
      .eq('organization_id', query.organizationId)
      .or('deposit_minor.gt.0,deposit_held_minor.gt.0')
      .limit(2000)

    if (candErr) throw toAppError(candErr)
    const ids = (candidates ?? [])
      .filter((row) => depositEscrowState(row) === state)
      .map((row) => row.id)

    if (ids.length === 0) {
      return buildPagedResult([], 0, page, pageSize)
    }
    request = request.in('id', ids)
  }

  const search = escapeForOrFilter(query.search ?? '')
  if (search.length > 0) {
    request = request.or(buildRentalBoardSearchClauses(search))
  }

  const { data, error, count } = await request
    .order('ends_at', { ascending: false })
    .order('id', { ascending: true })
    .range(from, to)

  if (error) throw toAppError(error)
  return buildPagedResult(data ?? [], count, page, pageSize)
}

// =============================================================================
// Accounts Payable (ap_bills & ap_bill_payments)
// =============================================================================

export interface SaveApBillInput {
  readonly vendorId: string | null
  readonly driverId: string | null
  readonly vehicleId: string | null
  readonly categoryId: string | null
  readonly payeeName: string
  readonly billNumber: string | null
  readonly description: string
  readonly currency: string
  readonly issuedOn: string
  readonly dueOn: string
  readonly totalMinor: number
  readonly notes: string | null
  readonly maintenanceRecordId?: string | null
  readonly tollFineId?: string | null
}

export interface RecordApPaymentInput {
  readonly organizationId: string
  readonly billId: string
  readonly amountMinor: number
  readonly currency: string
  readonly paidOn: string
  readonly method: PaymentMethod
  readonly reference: string | null
  readonly notes: string | null
}

export async function fetchApBills(organizationId: string): Promise<ApBill[]> {
  const { data, error } = await getSupabaseClient()
    .from('ap_bills')
    .select('*')
    .eq('organization_id', organizationId)
    .order('due_on', { ascending: true })
    .order('created_at', { ascending: false })
    .limit(2000)

  if (error) throw toAppError(error)
  return data ?? []
}

export interface ApBillsPageQuery {
  readonly organizationId: string
  readonly search?: string
  readonly status?: 'open' | 'overdue' | 'all' | ApBillStatus
  /** Today's ISO date (`YYYY-MM-DD`) in organization time zone, used when `status === 'overdue'`. */
  readonly today?: string
  readonly page?: number
  readonly pageSize?: number
}

export async function fetchApBillsPage(query: ApBillsPageQuery): Promise<PagedResult<ApBill>> {
  const { page, pageSize, from, to } = resolvePaginationRange(query.page, query.pageSize)
  let request = getSupabaseClient()
    .from('ap_bills')
    .select('*', { count: 'exact' })
    .eq('organization_id', query.organizationId)

  const status = query.status ?? 'open'
  if (status === 'open') {
    request = request.in('status', ['unpaid', 'partially_paid'])
  } else if (status === 'overdue') {
    request = request.in('status', ['unpaid', 'partially_paid'])
    if (query.today) {
      request = request.lt('due_on', query.today)
    }
  } else if (status !== 'all') {
    request = request.eq('status', status)
  }

  const search = escapeForOrFilter(query.search ?? '')
  if (search.length > 0) {
    const pattern = `%${search}%`
    const normalized = normalizeArabicSearch(search)
    const clauses = [
      `payee_name.ilike.${pattern}`,
      `bill_number.ilike.${pattern}`,
      `description.ilike.${pattern}`,
    ]
    if (normalized && normalized !== search.toLowerCase()) {
      const normalizedPattern = `%${normalized}%`
      clauses.push(
        `payee_name.ilike.${normalizedPattern}`,
        `description.ilike.${normalizedPattern}`,
      )
    }
    request = request.or(clauses.join(','))
  }

  const { data, error, count } = await request
    .order('due_on', { ascending: true })
    .order('created_at', { ascending: false })
    .order('id', { ascending: true })
    .range(from, to)

  if (error) throw toAppError(error)
  return buildPagedResult(data ?? [], count, page, pageSize)
}

export async function fetchApBill(billId: string): Promise<ApBill> {
  const { data, error } = await getSupabaseClient()
    .from('ap_bills')
    .select('*')
    .eq('id', billId)
    .single()

  if (error) throw toAppError(error)
  return data
}

export async function fetchApBillPayments(billId: string): Promise<ApBillPayment[]> {
  const { data, error } = await getSupabaseClient()
    .from('ap_bill_payments')
    .select('*')
    .eq('bill_id', billId)
    .order('paid_on', { ascending: false })
    .order('created_at', { ascending: false })

  if (error) throw toAppError(error)
  return data ?? []
}

export async function createApBill(
  organizationId: string,
  input: SaveApBillInput,
): Promise<ApBill> {
  const payload: TablesInsert<'ap_bills'> = {
    organization_id: organizationId,
    vendor_id: input.vendorId,
    driver_id: input.driverId,
    vehicle_id: input.vehicleId,
    category_id: input.categoryId,
    payee_name: input.payeeName,
    bill_number: input.billNumber,
    description: input.description,
    currency: input.currency,
    issued_on: input.issuedOn,
    due_on: input.dueOn,
    total_minor: input.totalMinor,
    notes: input.notes,
    ...(input.maintenanceRecordId !== undefined
      ? { maintenance_record_id: input.maintenanceRecordId }
      : {}),
    ...(input.tollFineId !== undefined ? { toll_fine_id: input.tollFineId } : {}),
  }

  const { data, error } = await getSupabaseClient()
    .from('ap_bills')
    .insert(payload)
    .select('*')
    .single()

  if (error) throw toAppError(error)
  return data
}

export async function updateApBill(billId: string, input: SaveApBillInput): Promise<ApBill> {
  const payload: TablesUpdate<'ap_bills'> = {
    vendor_id: input.vendorId,
    driver_id: input.driverId,
    vehicle_id: input.vehicleId,
    category_id: input.categoryId,
    payee_name: input.payeeName,
    bill_number: input.billNumber,
    description: input.description,
    currency: input.currency,
    issued_on: input.issuedOn,
    due_on: input.dueOn,
    total_minor: input.totalMinor,
    notes: input.notes,
    ...(input.maintenanceRecordId !== undefined
      ? { maintenance_record_id: input.maintenanceRecordId }
      : {}),
    ...(input.tollFineId !== undefined ? { toll_fine_id: input.tollFineId } : {}),
  }

  const { data, error } = await getSupabaseClient()
    .from('ap_bills')
    .update(payload)
    .eq('id', billId)
    .select('*')
    .single()

  if (error) throw toAppError(error)
  return data
}

export async function voidApBill(billId: string, reason: string | null): Promise<ApBill> {
  const { data, error } = await getSupabaseClient()
    .from('ap_bills')
    .update({
      status: 'voided',
      void_reason: reason,
      voided_at: new Date().toISOString(),
    })
    .eq('id', billId)
    .select('*')
    .single()

  if (error) throw toAppError(error)
  return data
}

export async function deleteApBill(billId: string): Promise<void> {
  const { error } = await getSupabaseClient().from('ap_bills').delete().eq('id', billId)
  if (error) throw toAppError(error)
}

export async function recordApBillPayment(input: RecordApPaymentInput): Promise<ApBillPayment> {
  const payload: TablesInsert<'ap_bill_payments'> = {
    organization_id: input.organizationId,
    bill_id: input.billId,
    amount_minor: input.amountMinor,
    currency: input.currency,
    paid_on: input.paidOn,
    method: input.method,
    reference: input.reference,
    notes: input.notes,
  }

  const { data, error } = await getSupabaseClient()
    .from('ap_bill_payments')
    .insert(payload)
    .select('*')
    .single()

  if (error) throw toAppError(error)
  return data
}

export async function voidApBillPayment(paymentId: string, reason: string | null): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('ap_bill_payments')
    .update({
      voided_at: new Date().toISOString(),
      void_reason: reason?.trim() || null,
    })
    .eq('id', paymentId)

  if (error) throw toAppError(error)
}
