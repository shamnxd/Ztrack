import { addCharge } from '@/features/rentals/api'
import { getSupabaseClient } from '@/lib/supabase/client'
import { toAppError } from '@/lib/supabase/errors'
import type {
  TablesInsert,
  TablesUpdate,
  TollAndFine,
  TollFineKind,
  TollFineStatus,
} from '@/types/database'

import { TOLL_KIND_LABELS } from './domain'

export interface SaveTollFineInput {
  readonly vehicleId: string
  readonly rentalId: string | null
  readonly driverId: string | null
  readonly kind: TollFineKind
  readonly status: TollFineStatus
  readonly occurredAt: string
  readonly dueOn: string | null
  readonly referenceNumber: string | null
  readonly authorityOrPlaza: string | null
  readonly description: string
  readonly currency: string
  readonly amountMinor: number
  readonly notes: string | null
}

export async function fetchTollsAndFines(organizationId: string): Promise<TollAndFine[]> {
  const { data, error } = await getSupabaseClient()
    .from('tolls_and_fines')
    .select('*')
    .eq('organization_id', organizationId)
    .order('occurred_at', { ascending: false })

  if (error) throw toAppError(error)
  return data ?? []
}

export async function createTollOrFine(
  organizationId: string,
  input: SaveTollFineInput,
): Promise<TollAndFine> {
  const payload: TablesInsert<'tolls_and_fines'> = {
    organization_id: organizationId,
    vehicle_id: input.vehicleId,
    rental_id: input.rentalId,
    driver_id: input.driverId,
    kind: input.kind,
    status: input.status,
    occurred_at: input.occurredAt,
    due_on: input.dueOn,
    reference_number: input.referenceNumber,
    authority_or_plaza: input.authorityOrPlaza,
    description: input.description,
    currency: input.currency,
    amount_minor: input.amountMinor,
    notes: input.notes,
  }

  const { data, error } = await getSupabaseClient()
    .from('tolls_and_fines')
    .insert(payload)
    .select('*')
    .single()

  if (error) throw toAppError(error)
  return data
}

export async function updateTollOrFine(
  recordId: string,
  input: SaveTollFineInput,
): Promise<TollAndFine> {
  const payload: TablesUpdate<'tolls_and_fines'> = {
    vehicle_id: input.vehicleId,
    rental_id: input.rentalId,
    driver_id: input.driverId,
    kind: input.kind,
    status: input.status,
    occurred_at: input.occurredAt,
    due_on: input.dueOn,
    reference_number: input.referenceNumber,
    authority_or_plaza: input.authorityOrPlaza,
    description: input.description,
    currency: input.currency,
    amount_minor: input.amountMinor,
    notes: input.notes,
  }

  const { data, error } = await getSupabaseClient()
    .from('tolls_and_fines')
    .update(payload)
    .eq('id', recordId)
    .select('*')
    .single()

  if (error) throw toAppError(error)
  return data
}

/**
 * Adds this toll/fine as a line item onto its linked rental contract and marks
 * the record `billed_to_rental` so the balance appears in Accounts Receivable.
 */
export async function billTollFineToRental(
  organizationId: string,
  record: TollAndFine,
  rentalId: string,
): Promise<TollAndFine> {
  const lineItem = await addCharge({
    organizationId,
    rentalId,
    kind: record.kind === 'late_fee' ? 'late_return' : 'adjustment',
    description: `${TOLL_KIND_LABELS[record.kind]}: ${record.description}${
      record.reference_number ? ` (${record.reference_number})` : ''
    }`,
    quantity: 1,
    unitAmountMinor: record.amount_minor,
    amountMinor: record.amount_minor,
    isTaxable: false,
    sortOrder: 90,
  })

  const { data, error } = await getSupabaseClient()
    .from('tolls_and_fines')
    .update({
      rental_id: rentalId,
      rental_line_item_id: lineItem.id,
      status: 'billed_to_rental',
    })
    .eq('id', record.id)
    .select('*')
    .single()

  if (error) throw toAppError(error)
  return data
}

export async function deleteTollOrFine(recordId: string): Promise<void> {
  const { error } = await getSupabaseClient().from('tolls_and_fines').delete().eq('id', recordId)
  if (error) throw toAppError(error)
}
