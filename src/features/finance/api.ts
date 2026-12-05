import { getSupabaseClient } from '@/lib/supabase/client'
import { toAppError } from '@/lib/supabase/errors'
import type {
  ApBill,
  ApBillPayment,
  PaymentMethod,
  RentalBoardEntry,
  TablesInsert,
  TablesUpdate,
} from '@/types/database'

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
    .limit(200)

  if (error) throw toAppError(error)
  return data ?? []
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

  if (error) throw toAppError(error)
  return data ?? []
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

export async function voidApBillPayment(paymentId: string): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('ap_bill_payments')
    .update({ voided_at: new Date().toISOString() })
    .eq('id', paymentId)

  if (error) throw toAppError(error)
}
