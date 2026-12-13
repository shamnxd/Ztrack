import { addCharge } from '@/features/rentals/api'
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
  RentalBoardEntry,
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

export interface TollsPageQuery {
  readonly organizationId: string
  readonly search?: string
  readonly kind?: '' | TollFineKind
  readonly status?: '' | TollFineStatus
  readonly page?: number
  readonly pageSize?: number
}

export async function fetchTollsPage(query: TollsPageQuery): Promise<PagedResult<TollAndFine>> {
  const { page, pageSize, from, to } = resolvePaginationRange(query.page, query.pageSize)
  const supabase = getSupabaseClient()
  let request = supabase
    .from('tolls_and_fines')
    .select('*', { count: 'exact' })
    .eq('organization_id', query.organizationId)

  if (query.kind) {
    request = request.eq('kind', query.kind)
  }
  if (query.status) {
    request = request.eq('status', query.status)
  }

  const search = escapeForOrFilter(query.search ?? '')
  if (search.length > 0) {
    const normalized = normalizeArabicSearch(search)
    const pattern = `%${search}%`
    const normalizedPattern =
      normalized && normalized !== search.toLowerCase() ? `%${normalized}%` : null
    const rentalOrClauses = [
      `reference.ilike.${pattern}`,
      `customer_name.ilike.${pattern}`,
      `customer_name_ar.ilike.${pattern}`,
      ...(normalizedPattern ? [`customer_name_ar.ilike.${normalizedPattern}`] : []),
    ].join(',')
    const [vehiclesRes, rentalsRes] = await Promise.all([
      supabase
        .from('vehicles')
        .select('id')
        .eq('organization_id', query.organizationId)
        .ilike('registration_plate', normalizedPattern ?? pattern)
        .limit(200),
      supabase
        .from('rental_board')
        .select('id')
        .eq('organization_id', query.organizationId)
        .or(rentalOrClauses)
        .limit(200),
    ])

    if (vehiclesRes.error) throw toAppError(vehiclesRes.error)
    if (rentalsRes.error) throw toAppError(rentalsRes.error)

    const clauses = [
      `description.ilike.${pattern}`,
      `reference_number.ilike.${pattern}`,
      `authority_or_plaza.ilike.${pattern}`,
      ...(normalizedPattern
        ? [
            `description.ilike.${normalizedPattern}`,
            `authority_or_plaza.ilike.${normalizedPattern}`,
          ]
        : []),
    ]
    const vehicleIds = (vehiclesRes.data ?? []).map((v) => v.id)
    if (vehicleIds.length > 0) {
      clauses.push(`vehicle_id.in.(${vehicleIds.join(',')})`)
    }
    const rentalIds = (rentalsRes.data ?? []).map((r) => r.id)
    if (rentalIds.length > 0) {
      clauses.push(`rental_id.in.(${rentalIds.join(',')})`)
    }
    request = request.or(clauses.join(','))
  }

  const { data, error, count } = await request
    .order('occurred_at', { ascending: false })
    .order('id', { ascending: true })
    .range(from, to)

  if (error) throw toAppError(error)
  return buildPagedResult(data ?? [], count, page, pageSize)
}

export async function fetchTollOrFine(recordId: string): Promise<TollAndFine> {
  const { data, error } = await getSupabaseClient()
    .from('tolls_and_fines')
    .select('*')
    .eq('id', recordId)
    .single()

  if (error) throw toAppError(error)
  return data
}

export async function fetchVehicleRentalsForMatching(
  organizationId: string,
  vehicleId: string,
): Promise<RentalBoardEntry[]> {
  const supabase = getSupabaseClient()
  const [{ data, error }, { data: legRows, error: legError }] = await Promise.all([
    supabase
      .from('rental_board')
      .select('*')
      .eq('organization_id', organizationId)
      .eq('vehicle_id', vehicleId)
      .not('status', 'in', '(draft,cancelled)')
      .order('starts_at', { ascending: false })
      .limit(250),
    supabase
      .from('rental_vehicle_assignments')
      .select('rental_id')
      .eq('organization_id', organizationId)
      .eq('vehicle_id', vehicleId)
      .order('started_at', { ascending: false })
      .limit(250),
  ])

  if (error) throw toAppError(error)
  if (legError) throw toAppError(legError)

  const byId = new Map<string, RentalBoardEntry>()
  for (const row of data ?? []) {
    byId.set(row.id, row)
  }

  const missingIds = Array.from(
    new Set((legRows ?? []).map((row) => row.rental_id).filter((id) => !byId.has(id))),
  )
  if (missingIds.length > 0) {
    const { data: extraRows, error: extraError } = await supabase
      .from('rental_board')
      .select('*')
      .eq('organization_id', organizationId)
      .in('id', missingIds)
      .not('status', 'in', '(draft,cancelled)')

    if (extraError) throw toAppError(extraError)
    for (const row of extraRows ?? []) {
      byId.set(row.id, row)
    }
  }

  return Array.from(byId.values())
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
