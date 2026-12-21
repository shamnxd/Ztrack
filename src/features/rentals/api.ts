import { matchesArabicSearch, normalizeArabicSearch } from '@/lib/i18n/arabic'
import { getSupabaseClient } from '@/lib/supabase/client'
import { AppError, toAppError } from '@/lib/supabase/errors'
import {
  type PagedResult,
  buildPagedResult,
  resolvePaginationRange,
} from '@/lib/supabase/pagination'
import type {
  CommissionMode,
  ContractSnapshot,
  ContractStatus,
  Payment,
  PaymentDirection,
  PaymentMethod,
  PaymentPurpose,
  Rental,
  RentalBoardEntry,
  RentalConditionPhoto,
  RentalConflict,
  RentalContract,
  RentalDeleteImpactRow,
  RentalDriver,
  RentalLineItem,
  RentalRatePlan,
  RentalStatus,
  RentalSwapReason,
  RentalUsageRow,
  RentalVehicleAssignment,
  VehicleCheckReport,
} from '@/types/database'

import type { QuoteLine } from './pricing'

/**
 * Everything the rentals module asks of the database.
 *
 * Multi-record operations go through RPCs rather than a sequence of client
 * writes. Checking a vehicle out, for instance, changes the rental, advances
 * the vehicle's odometer and records who did it: as three requests, a dropped
 * connection between them leaves a rental that is active with no reading, or a
 * vehicle whose mileage moved without a contract to explain it. One function
 * call is one transaction.
 *
 * Tenancy is never a `where` clause the caller could forget. Every table and
 * view is under RLS; the organization filters here narrow a result, they do not
 * guard it.
 */

export const RENTAL_SORTS = {
  starting: { column: 'starts_at', ascending: true, label: 'Starting soonest' },
  starting_desc: { column: 'starts_at', ascending: false, label: 'Starting latest' },
  newest: { column: 'created_at', ascending: false, label: 'Recently added' },
  returning: { column: 'ends_at', ascending: true, label: 'Returning soonest' },
  balance: { column: 'balance_due_minor', ascending: false, label: 'Largest balance' },
} as const

export type RentalSort = keyof typeof RENTAL_SORTS

export type RentalStatusFilter = RentalStatus | 'live' | 'all'
export type RentalPaymentFilter = 'any' | 'outstanding' | 'settled'

/** The four things a rental desk looks at, each a count and a list of the same rows. */
export type RentalDeskView = 'collecting' | 'returning' | 'overdue' | 'outstanding'

export const RENTAL_DESK_VIEWS: readonly RentalDeskView[] = [
  'collecting',
  'returning',
  'overdue',
  'outstanding',
]

export function isRentalDeskView(value: string): value is RentalDeskView {
  return (RENTAL_DESK_VIEWS as readonly string[]).includes(value)
}

/**
 * A predicate over the rental board, in the terms the board itself uses.
 *
 * Deliberately not the toolbar's filter shape. The toolbar asks "which status,
 * paid or not"; the desk asks "which contracts start today", which is a bound on
 * an event, not an overlap with a window.
 */
export interface RentalDeskFilter {
  readonly statuses?: readonly RentalStatus[]
  /** Inclusive lower bound on `starts_at`. */
  readonly startsFrom?: string
  /** Exclusive upper bound on `starts_at`. */
  readonly startsBefore?: string
  /** Inclusive lower bound on `ends_at`. */
  readonly endsFrom?: string
  /** Exclusive upper bound on `ends_at`. */
  readonly endsBefore?: string
  readonly overdueOnly?: boolean
  /** `balance_due_minor > 0`. */
  readonly outstandingOnly?: boolean
}

/**
 * The one definition of each desk view.
 *
 * Read by the counts on the Rentals summary and the Overview's Today card, and
 * by the list those counts link to. They were separate expressions of the same
 * idea and had drifted: the counts bounded the pick-up or return *instant*
 * inside the agency's day, while the list asked for any contract *overlapping*
 * that day — so "Due back today: 1" opened a list of every contract currently
 * out, and "contracts owing money" included drafts and cancellations the count
 * had excluded. A saved query that does not return the rows it counted is a
 * wrong answer, not a loose filter.
 *
 * `day` bounds are half-open [start, end), in the agency's own time zone,
 * resolved by the caller.
 */
export function deskViewFilter(
  view: RentalDeskView,
  day: { readonly start: string; readonly end: string },
): RentalDeskFilter {
  switch (view) {
    case 'collecting':
      return { statuses: ['reserved'], startsFrom: day.start, startsBefore: day.end }
    case 'returning':
      return { statuses: ['active'], endsFrom: day.start, endsBefore: day.end }
    case 'overdue':
      // `is_overdue` is the database's own definition: active, past its return
      // time, not yet returned. No status of our own is added to it.
      return { overdueOnly: true }
    case 'outstanding':
      return { statuses: ['reserved', 'active', 'completed'], outstandingOnly: true }
  }
}

export interface RentalQuery extends RentalDeskFilter {
  readonly organizationId: string
  readonly search?: string
  readonly status?: RentalStatusFilter
  readonly payment?: RentalPaymentFilter
  readonly vehicleId?: string
  readonly customerId?: string
  readonly sort?: RentalSort
  readonly page?: number
  readonly pageSize?: number
}

export interface RentalPage {
  readonly rows: RentalBoardEntry[]
  readonly total: number
  readonly page: number
  readonly pageSize: number
  readonly pageCount: number
}

export const DEFAULT_PAGE_SIZE = 25

/** PostgREST `or=` values are comma-separated, so a comma in the term would split it. */
function escapeForOrFilter(term: string): string {
  return term.replace(/[,()]/g, ' ').trim()
}

/**
 * Applies a desk predicate to a query over `rental_board`.
 *
 * Shared by the counts and the list on purpose: this function is what makes a
 * summary tile and the page it opens the same question asked twice.
 */
function applyDeskFilter<Builder extends DeskFilterable>(
  request: Builder,
  filter: RentalDeskFilter,
): Builder {
  let next = request
  if (filter.statuses) next = next.in('status', [...filter.statuses]) as Builder
  if (filter.startsFrom) next = next.gte('starts_at', filter.startsFrom) as Builder
  if (filter.startsBefore) next = next.lt('starts_at', filter.startsBefore) as Builder
  if (filter.endsFrom) next = next.gte('ends_at', filter.endsFrom) as Builder
  if (filter.endsBefore) next = next.lt('ends_at', filter.endsBefore) as Builder
  if (filter.overdueOnly) next = next.eq('is_overdue', true) as Builder
  if (filter.outstandingOnly) next = next.gt('balance_due_minor', 0) as Builder
  return next
}

/** The slice of the PostgREST builder `applyDeskFilter` needs, in either shape. */
interface DeskFilterable {
  in(column: string, values: unknown[]): unknown
  gte(column: string, value: unknown): unknown
  lt(column: string, value: unknown): unknown
  eq(column: string, value: unknown): unknown
  gt(column: string, value: unknown): unknown
}

export async function fetchRentals(query: RentalQuery): Promise<RentalPage> {
  const supabase = getSupabaseClient()
  const page = Math.max(1, query.page ?? 1)
  const pageSize = Math.min(100, Math.max(1, query.pageSize ?? DEFAULT_PAGE_SIZE))
  const sort = RENTAL_SORTS[query.sort ?? 'starting']

  let request = supabase
    .from('rental_board')
    .select('*', { count: 'exact' })
    .eq('organization_id', query.organizationId)

  // A desk view states its own statuses; the toolbar's single-status filter
  // applies only when no desk view is in force.
  if (!query.statuses) {
    const status = query.status ?? 'live'
    if (status === 'live') {
      request = request.in('status', ['draft', 'reserved', 'active'])
    } else if (status !== 'all') {
      request = request.eq('status', status)
    }
  }

  request = applyDeskFilter(request, query)

  if (query.payment === 'outstanding') request = request.gt('balance_due_minor', 0)
  if (query.payment === 'settled') request = request.lte('balance_due_minor', 0)
  if (query.vehicleId) request = request.eq('vehicle_id', query.vehicleId)
  if (query.customerId) request = request.eq('customer_id', query.customerId)

  const search = escapeForOrFilter(query.search ?? '')
  if (search.length > 0) {
    const pattern = `%${search}%`
    const normalized = normalizeArabicSearch(search)
    request = request.or(
      [
        `reference.ilike.${pattern}`,
        `customer_name.ilike.${pattern}`,
        `customer_name_ar.ilike.${pattern}`,
        ...(normalized ? [`customer_name_search_normalized.ilike.%${normalized}%`] : []),
        `assigned_driver_name.ilike.${pattern}`,
        `assigned_driver_name_ar.ilike.${pattern}`,
        ...(normalized ? [`assigned_driver_name_search_normalized.ilike.%${normalized}%`] : []),
        `vehicle_plate.ilike.${pattern}`,
        `vehicle_make.ilike.${pattern}`,
        `vehicle_model.ilike.${pattern}`,
      ].join(','),
    )
  }

  const fromRow = (page - 1) * pageSize
  const { data, error, count } = await request
    .order(sort.column, { ascending: sort.ascending })
    .order('reference', { ascending: false })
    .range(fromRow, fromRow + pageSize - 1)

  if (error) throw toAppError(error)

  const total = count ?? 0
  return {
    rows: data ?? [],
    total,
    page,
    pageSize,
    pageCount: Math.max(1, Math.ceil(total / pageSize)),
  }
}

export interface RentalSummary {
  readonly collectingToday: number
  readonly returningToday: number
  readonly overdue: number
  readonly outstanding: number
}

export interface RentalStatusCounts {
  readonly all: number
  readonly active: number
  readonly reserved: number
  readonly draft: number
  readonly completed: number
}

export async function fetchRentalStatusCounts(organizationId: string): Promise<RentalStatusCounts> {
  const supabase = getSupabaseClient()
  const base = () =>
    supabase
      .from('rental_board')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', organizationId)

  const [all, active, reserved, draft, completed] = await Promise.all([
    base(),
    base().eq('status', 'active'),
    base().eq('status', 'reserved'),
    base().eq('status', 'draft'),
    base().eq('status', 'completed'),
  ])

  for (const result of [all, active, reserved, draft, completed]) {
    if (result.error) throw toAppError(result.error)
  }

  return {
    all: all.count ?? 0,
    active: active.count ?? 0,
    reserved: reserved.count ?? 0,
    draft: draft.count ?? 0,
    completed: completed.count ?? 0,
  }
}

/**
 * What the desk has to deal with today.
 *
 * Four counts rather than four lists: the strip above the table is a set of
 * filters with numbers on them, and fetching the rows behind each one would
 * mean four page-sized requests to render four integers. The day boundaries are
 * resolved in the agency's own time zone by the caller — "today" is the
 * agency's day, not the browser's.
 */
export async function fetchRentalSummary(
  organizationId: string,
  dayStart: string,
  dayEnd: string,
): Promise<RentalSummary> {
  const supabase = getSupabaseClient()
  const base = () =>
    supabase
      .from('rental_board')
      .select('id', { count: 'exact', head: true })
      .eq('organization_id', organizationId)

  const day = { start: dayStart, end: dayEnd }
  // Built from the same definitions the list uses, so a tile cannot count rows
  // the page it opens would not show.
  const countOf = (view: RentalDeskView) => applyDeskFilter(base(), deskViewFilter(view, day))

  const [collecting, returning, overdue, outstanding] = await Promise.all([
    countOf('collecting'),
    countOf('returning'),
    countOf('overdue'),
    countOf('outstanding'),
  ])

  for (const result of [collecting, returning, overdue, outstanding]) {
    if (result.error) throw toAppError(result.error)
  }

  return {
    collectingToday: collecting.count ?? 0,
    returningToday: returning.count ?? 0,
    overdue: overdue.count ?? 0,
    outstanding: outstanding.count ?? 0,
  }
}

export async function fetchRental(rentalId: string): Promise<Rental> {
  const { data, error } = await getSupabaseClient()
    .from('rentals')
    .select('*')
    .eq('id', rentalId)
    .single()

  if (error) throw toAppError(error)
  return data
}

export async function fetchRentalBoardEntry(rentalId: string): Promise<RentalBoardEntry> {
  const { data, error } = await getSupabaseClient()
    .from('rental_board')
    .select('*')
    .eq('id', rentalId)
    .single()

  if (error) throw toAppError(error)
  return data
}

export async function fetchRentalBoardEntriesByIds(
  rentalIds: readonly string[],
): Promise<RentalBoardEntry[]> {
  if (rentalIds.length === 0) return []
  const { data, error } = await getSupabaseClient()
    .from('rental_board')
    .select('*')
    .in('id', [...rentalIds])

  if (error) throw toAppError(error)
  return data ?? []
}

export async function fetchRentalLineItems(rentalId: string): Promise<RentalLineItem[]> {
  const { data, error } = await getSupabaseClient()
    .from('rental_line_items')
    .select('*')
    .eq('rental_id', rentalId)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true })

  if (error) throw toAppError(error)
  return data ?? []
}

export interface RentalDriverWithCustomer extends RentalDriver {
  readonly customer: { id: string; display_name: string } | null
}

export async function fetchRentalDrivers(rentalId: string): Promise<RentalDriverWithCustomer[]> {
  const { data, error } = await getSupabaseClient()
    .from('rental_drivers')
    .select('*, customer:customers(id, display_name)')
    .eq('rental_id', rentalId)
    .order('driver_role', { ascending: true })

  if (error) throw toAppError(error)
  return (data ?? []) as unknown as RentalDriverWithCustomer[]
}

export interface RentalVehicleAssignmentWithVehicle extends RentalVehicleAssignment {
  readonly vehicle: {
    id: string
    make: string
    model: string
    model_year: number | null
    registration_plate: string
    odometer: number
  } | null
}

export async function fetchRentalVehicleAssignments(
  rentalId: string,
): Promise<RentalVehicleAssignmentWithVehicle[]> {
  const { data, error } = await getSupabaseClient()
    .from('rental_vehicle_assignments')
    .select('*, vehicle:vehicles(id, make, model, model_year, registration_plate, odometer)')
    .eq('rental_id', rentalId)
    .order('sequence_no', { ascending: true })

  if (error) throw toAppError(error)
  return (data ?? []) as unknown as RentalVehicleAssignmentWithVehicle[]
}

export async function fetchOrgRentalVehicleAssignments(
  organizationId: string,
): Promise<RentalVehicleAssignment[]> {
  const { data, error } = await getSupabaseClient()
    .from('rental_vehicle_assignments')
    .select('*')
    .eq('organization_id', organizationId)
    .order('started_at', { ascending: false })
    .limit(1000)

  if (error) throw toAppError(error)
  return data ?? []
}

export async function fetchRentalPayments(rentalId: string): Promise<Payment[]> {
  const { data, error } = await getSupabaseClient()
    .from('payments')
    .select('*')
    .eq('rental_id', rentalId)
    .order('paid_at', { ascending: false })

  if (error) throw toAppError(error)
  return data ?? []
}

export async function fetchRentalContracts(rentalId: string): Promise<RentalContract[]> {
  const { data, error } = await getSupabaseClient()
    .from('rental_contracts')
    .select('*')
    .eq('rental_id', rentalId)
    .order('version', { ascending: false })

  if (error) throw toAppError(error)
  return data ?? []
}

export async function fetchConditionPhotos(rentalId: string): Promise<RentalConditionPhoto[]> {
  const { data, error } = await getSupabaseClient()
    .from('rental_condition_photos')
    .select('*')
    .eq('rental_id', rentalId)
    .order('uploaded_at', { ascending: true })

  if (error) throw toAppError(error)
  return data ?? []
}

export async function fetchRentalUsage(rentalId: string): Promise<RentalUsageRow> {
  const { data, error } = await getSupabaseClient().rpc('rental_usage', { p_rental_id: rentalId })
  if (error) throw toAppError(error)
  return (
    data?.[0] ?? {
      line_item_count: 0,
      payment_count: 0,
      contract_count: 0,
      photo_count: 0,
      driver_count: 0,
      can_delete: false,
    }
  )
}

export async function fetchRentalDeleteImpact(rentalId: string): Promise<RentalDeleteImpactRow> {
  const { data, error } = await getSupabaseClient().rpc('rental_delete_impact', {
    p_rental_id: rentalId,
  })
  if (error) throw toAppError(error)
  return (
    data?.[0] ?? {
      rental_status: 'draft',
      line_item_count: 0,
      payment_count: 0,
      contract_count: 0,
      photo_count: 0,
      driver_count: 0,
      assignment_count: 0,
      invoice_count: 0,
      ap_bill_count: 0,
      toll_fine_count: 0,
      expense_count: 0,
    }
  )
}

// -----------------------------------------------------------------------------
// Availability
// -----------------------------------------------------------------------------

/**
 * The vehicles bookable for a period.
 *
 * The answer comes from the same rows the exclusion constraint protects, so it
 * agrees with what the database will accept. It is still only an answer as of
 * now: between this call and the save, someone else may take the last car. The
 * constraint is what makes that safe, and the save is what settles it.
 */
export async function fetchAvailableVehicleIds(
  organizationId: string,
  from: string,
  to: string,
  excludeRentalId?: string,
): Promise<string[]> {
  const { data, error } = await getSupabaseClient().rpc('vehicles_available_between', {
    p_organization_id: organizationId,
    p_from: from,
    p_to: to,
    p_exclude_rental_id: excludeRentalId ?? null,
  })

  if (error) throw toAppError(error)
  return data ?? []
}

export async function fetchPeriodConflicts(
  vehicleId: string,
  from: string,
  to: string,
  excludeRentalId?: string,
): Promise<RentalConflict[]> {
  const { data, error } = await getSupabaseClient().rpc('rental_period_conflicts', {
    p_vehicle_id: vehicleId,
    p_starts_at: from,
    p_ends_at: to,
    p_exclude_rental_id: excludeRentalId ?? null,
  })

  if (error) throw toAppError(error)
  return data ?? []
}

// -----------------------------------------------------------------------------
// Creating a rental
// -----------------------------------------------------------------------------

export interface CreateRentalInput {
  readonly organizationId: string
  readonly vehicleId: string
  readonly customerId: string
  readonly primaryDriverId: string
  readonly additionalDriverIds: readonly string[]
  readonly startsAt: string
  readonly endsAt: string
  readonly pickupLocation: string | null
  readonly returnLocation: string | null
  readonly currency: string
  readonly dailyRateMinor: number
  readonly billableDays: number
  readonly depositMinor: number
  readonly taxRateBps: number
  readonly taxLabel: string | null
  readonly notes: string | null
  readonly lines: readonly QuoteLine[]
  /** Confirm immediately, which is what a booked reservation means. */
  readonly confirm: boolean
  readonly assignedDriverId?: string | null
  readonly assignedDriverDailyMinor?: number
  readonly ratePlan?: RentalRatePlan
  readonly kmsAllowed?: number | null
  readonly excessKmRateMinor?: number
  readonly returnGraceMinutes?: number | null
  readonly monthlyRateMinor?: number | null
}

/**
 * Creates a rental with its drivers and charges atomically in one transaction.
 *
 * Because sequence assignment, driver linking, line-item insertion, and optional
 * confirmation run inside `public.rental_create`, any validation or overlap
 * rejection rolls back the entire transaction cleanly with no skipped contract numbers.
 */
export async function createRental(input: CreateRentalInput): Promise<Rental> {
  const { data, error } = await getSupabaseClient().rpc('rental_create', {
    p_organization_id: input.organizationId,
    p_vehicle_id: input.vehicleId,
    p_customer_id: input.customerId,
    p_primary_driver_id: input.primaryDriverId,
    p_additional_driver_ids: input.additionalDriverIds.filter((id) => id !== input.primaryDriverId),
    p_starts_at: input.startsAt,
    p_ends_at: input.endsAt,
    p_pickup_location: input.pickupLocation,
    p_return_location: input.returnLocation,
    p_currency: input.currency,
    p_daily_rate_minor: input.dailyRateMinor,
    p_billable_days: input.billableDays,
    p_deposit_minor: input.depositMinor,
    p_tax_rate_bps: input.taxRateBps,
    p_tax_label: input.taxLabel,
    p_notes: input.notes,
    p_lines: input.lines.map((line, index) => ({
      kind: line.kind,
      description: line.description,
      quantity: line.quantity,
      unit_amount_minor: line.unitAmountMinor,
      amount_minor: line.amountMinor,
      is_taxable: line.isTaxable,
      sort_order: index,
    })),
    p_confirm: input.confirm,
    p_assigned_driver_id: input.assignedDriverId ?? null,
    p_assigned_driver_daily_minor: input.assignedDriverDailyMinor ?? 0,
    p_rate_plan: input.ratePlan ?? 'daily',
    p_kms_allowed: input.kmsAllowed ?? null,
    p_excess_km_rate_minor: input.excessKmRateMinor ?? 0,
    ...(input.returnGraceMinutes !== undefined && input.returnGraceMinutes !== null
      ? { p_return_grace_minutes: input.returnGraceMinutes }
      : {}),
    ...(input.monthlyRateMinor !== undefined && input.monthlyRateMinor !== null
      ? { p_monthly_rate_minor: input.monthlyRateMinor }
      : {}),
  })

  if (error) throw toAppError(error)
  return firstRow(data)
}

export interface UpdateRentalInput {
  readonly rentalId: string
  readonly pickupLocation: string | null
  readonly returnLocation: string | null
  readonly notes: string | null
  readonly depositMinor: number
  readonly taxRateBps: number
  readonly taxLabel: string | null
}

export async function updateRental(input: UpdateRentalInput): Promise<Rental> {
  const { data, error } = await getSupabaseClient()
    .from('rentals')
    .update({
      pickup_location: input.pickupLocation,
      return_location: input.returnLocation,
      notes: input.notes,
      deposit_minor: input.depositMinor,
      tax_rate_bps: input.taxRateBps,
      tax_label: input.taxLabel,
    })
    .eq('id', input.rentalId)
    .select()
    .single()

  if (error) throw toAppError(error)
  return data
}

export interface SetRentalCommissionInput {
  readonly rentalId: string
  readonly mode: CommissionMode | null
  readonly rateMinor: number
  readonly amountMinor: number
  readonly payeeName: string | null
  readonly vendorId: string | null
  readonly driverId: string | null
}

export async function setRentalCommission(input: SetRentalCommissionInput): Promise<Rental> {
  const { data, error } = await getSupabaseClient().rpc('rental_set_commission', {
    p_rental_id: input.rentalId,
    p_mode: input.mode,
    p_rate_minor: input.rateMinor,
    p_amount_minor: input.amountMinor,
    p_payee_name: input.payeeName,
    p_vendor_id: input.vendorId,
    p_driver_id: input.driverId,
  })
  if (error) throw toAppError(error)
  return firstRow(data)
}

export interface UpdateRentalAgreementMetaInput {
  readonly rentalId: string
  readonly ratePlan?: RentalRatePlan
  readonly kmsAllowed: number | null
  readonly excessKmRateMinor: number
  readonly returnGraceMinutes?: number
  readonly cdwAccepted: boolean | null
  readonly paiAccepted: boolean | null
  readonly documentsDeposited: string | null
  readonly documentsDepositedExpiry: string | null
  readonly deliveredBy: string | null
  readonly collectedBy: string | null
}

export async function updateRentalAgreementMeta(
  input: UpdateRentalAgreementMetaInput,
): Promise<Rental> {
  const { data, error } = await getSupabaseClient()
    .from('rentals')
    .update({
      ...(input.ratePlan !== undefined ? { rate_plan: input.ratePlan } : {}),
      kms_allowed: input.kmsAllowed,
      excess_km_rate_minor: input.excessKmRateMinor,
      ...(input.returnGraceMinutes !== undefined
        ? { return_grace_minutes: input.returnGraceMinutes }
        : {}),
      cdw_accepted: input.cdwAccepted,
      pai_accepted: input.paiAccepted,
      documents_deposited: input.documentsDeposited,
      documents_deposited_expiry: input.documentsDepositedExpiry,
      delivered_by: input.deliveredBy,
      collected_by: input.collectedBy,
    })
    .eq('id', input.rentalId)
    .select()
    .single()
  if (error) throw toAppError(error)
  return data
}

export async function updateRentalVehicleCheckReport(
  rentalId: string,
  report: VehicleCheckReport | null,
): Promise<Rental> {
  const { data, error } = await getSupabaseClient()
    .from('rentals')
    .update({ vehicle_check_report: report })
    .eq('id', rentalId)
    .select()
    .single()
  if (error) throw toAppError(error)
  return data
}

export async function deleteRental(rentalId: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('rental_delete_record', {
    p_rental_id: rentalId,
  })
  if (error) throw toAppError(error)
}

// -----------------------------------------------------------------------------
// Lifecycle
// -----------------------------------------------------------------------------

function firstRow<T>(data: T | T[] | null): T {
  if (Array.isArray(data)) {
    const row = data[0]
    if (!row) throw toAppError(new Error('The database returned nothing for that operation.'))
    return row
  }
  if (data === null)
    throw toAppError(new Error('The database returned nothing for that operation.'))
  return data
}

export async function confirmRental(rentalId: string): Promise<Rental> {
  const { data, error } = await getSupabaseClient().rpc('rental_confirm', { p_rental_id: rentalId })
  if (error) throw toAppError(error)
  return firstRow(data)
}

export interface HandoverInput {
  readonly rentalId: string
  readonly odometer: number
  readonly fuelPercent: number | null
  readonly notes: string | null
  readonly at: string
}

export async function checkOutRental(input: HandoverInput): Promise<Rental> {
  const { data, error } = await getSupabaseClient().rpc('rental_check_out', {
    p_rental_id: input.rentalId,
    p_odometer: input.odometer,
    p_fuel_percent: input.fuelPercent,
    p_notes: input.notes,
    p_picked_up_at: input.at,
  })
  if (error) throw toAppError(error)
  return firstRow(data)
}

export async function checkInRental(input: HandoverInput): Promise<Rental> {
  const { data, error } = await getSupabaseClient().rpc('rental_check_in', {
    p_rental_id: input.rentalId,
    p_odometer: input.odometer,
    p_fuel_percent: input.fuelPercent,
    p_notes: input.notes,
    p_returned_at: input.at,
  })
  if (error) throw toAppError(error)
  return firstRow(data)
}

export async function completeRental(rentalId: string): Promise<Rental> {
  const { data, error } = await getSupabaseClient().rpc('rental_complete', {
    p_rental_id: rentalId,
  })
  if (error) throw toAppError(error)
  return firstRow(data)
}

export async function reopenRental(rentalId: string): Promise<Rental> {
  const { data, error } = await getSupabaseClient().rpc('rental_reopen', {
    p_rental_id: rentalId,
  })
  if (error) throw toAppError(error)
  return firstRow(data)
}

export async function cancelRental(rentalId: string, reason: string | null): Promise<Rental> {
  const { data, error } = await getSupabaseClient().rpc('rental_cancel', {
    p_rental_id: rentalId,
    p_reason: reason,
  })
  if (error) throw toAppError(error)
  return firstRow(data)
}

export interface ExtendRentalInput {
  readonly rentalId: string
  readonly newEndsAt: string
  readonly chargeMinor: number
  readonly description: string | null
  readonly additionalDays: number
  readonly kmsAllowed?: number | null
}

export async function extendRental(input: ExtendRentalInput): Promise<Rental> {
  const { data, error } = await getSupabaseClient().rpc('rental_extend', {
    p_rental_id: input.rentalId,
    p_new_ends_at: input.newEndsAt,
    p_charge_minor: input.chargeMinor,
    p_charge_description: input.description,
    p_additional_days: input.additionalDays,
    ...(input.kmsAllowed !== undefined ? { p_kms_allowed: input.kmsAllowed } : {}),
  })
  if (error) throw toAppError(error)
  return firstRow(data)
}

export interface UpdateRentalAgreementInput {
  readonly rentalId: string
  readonly customerId: string
  readonly startsAt: string
  readonly endsAt: string
  readonly dailyRateMinor: number
  readonly monthlyRateMinor?: number | null
}

export async function updateRentalAgreement(input: UpdateRentalAgreementInput): Promise<Rental> {
  const { data, error } = await getSupabaseClient().rpc('rental_update_agreement', {
    p_rental_id: input.rentalId,
    p_customer_id: input.customerId,
    p_starts_at: input.startsAt,
    p_ends_at: input.endsAt,
    p_daily_rate_minor: input.dailyRateMinor,
    p_monthly_rate_minor: input.monthlyRateMinor ?? null,
  })
  if (error) throw toAppError(error)
  return firstRow(data)
}

export async function substituteVehicle(rentalId: string, vehicleId: string): Promise<Rental> {
  const { data, error } = await getSupabaseClient().rpc('rental_substitute_vehicle', {
    p_rental_id: rentalId,
    p_vehicle_id: vehicleId,
  })
  if (error) throw toAppError(error)
  return firstRow(data)
}

export interface SwapVehicleInput {
  readonly rentalId: string
  readonly replacementVehicleId: string
  readonly oldOdometerIn: number
  readonly newOdometerOut: number
  readonly oldFuelIn: number | null
  readonly newFuelOut: number | null
  readonly reason: Exclude<RentalSwapReason, 'initial'>
  readonly notes: string | null
  readonly swappedAt: string
  readonly markOldMaintenance: boolean
  readonly oldCheckReport?: VehicleCheckReport | null
  readonly newCheckReport?: VehicleCheckReport | null
  readonly updateCheckReport?: boolean
}

export async function swapVehicle(input: SwapVehicleInput): Promise<Rental> {
  const { data, error } = await getSupabaseClient().rpc('rental_swap_vehicle', {
    p_rental_id: input.rentalId,
    p_replacement_vehicle_id: input.replacementVehicleId,
    p_old_odometer_in: input.oldOdometerIn,
    p_new_odometer_out: input.newOdometerOut,
    p_old_fuel_in: input.oldFuelIn,
    p_new_fuel_out: input.newFuelOut,
    p_reason: input.reason,
    p_notes: input.notes,
    p_swapped_at: input.swappedAt,
    p_mark_old_maintenance: input.markOldMaintenance,
    ...(input.oldCheckReport !== undefined ? { p_old_check_report: input.oldCheckReport } : {}),
    ...(input.newCheckReport !== undefined ? { p_new_check_report: input.newCheckReport } : {}),
    ...(input.updateCheckReport !== undefined
      ? { p_update_check_report: input.updateCheckReport }
      : {}),
  })
  if (error) throw toAppError(error)
  return firstRow(data)
}

// -----------------------------------------------------------------------------
// Charges
// -----------------------------------------------------------------------------

export interface AddChargeInput {
  readonly organizationId: string
  readonly rentalId: string
  readonly kind: QuoteLine['kind']
  readonly description: string
  readonly quantity: number
  readonly unitAmountMinor: number
  readonly amountMinor: number
  readonly isTaxable: boolean
  readonly sortOrder: number
}

export async function addCharge(input: AddChargeInput): Promise<RentalLineItem> {
  const { data, error } = await getSupabaseClient()
    .from('rental_line_items')
    .insert({
      organization_id: input.organizationId,
      rental_id: input.rentalId,
      kind: input.kind,
      description: input.description,
      quantity: input.quantity,
      unit_amount_minor: input.unitAmountMinor,
      amount_minor: input.amountMinor,
      is_taxable: input.isTaxable,
      sort_order: input.sortOrder,
    })
    .select()
    .single()

  if (error) throw toAppError(error)
  return data
}

export async function removeCharge(lineItemId: string): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('rental_line_items')
    .delete()
    .eq('id', lineItemId)
  if (error) throw toAppError(error)
}

// -----------------------------------------------------------------------------
// Money
// -----------------------------------------------------------------------------

export interface RecordPaymentInput {
  readonly rentalId: string
  readonly amountMinor: number
  readonly direction: PaymentDirection
  readonly purpose: PaymentPurpose
  readonly method: PaymentMethod
  readonly paidAt: string
  readonly reference: string | null
  readonly notes: string | null
}

export async function recordPayment(input: RecordPaymentInput): Promise<Payment> {
  const { data, error } = await getSupabaseClient().rpc('rental_record_payment', {
    p_rental_id: input.rentalId,
    p_amount_minor: input.amountMinor,
    p_direction: input.direction,
    p_purpose: input.purpose,
    p_method: input.method,
    p_paid_at: input.paidAt,
    p_reference: input.reference,
    p_notes: input.notes,
  })
  if (error) throw toAppError(error)
  return firstRow(data)
}

export async function voidPayment(paymentId: string, reason: string | null): Promise<Payment> {
  const { data, error } = await getSupabaseClient().rpc('rental_void_payment', {
    p_payment_id: paymentId,
    p_reason: reason,
  })
  if (error) throw toAppError(error)
  return firstRow(data)
}

export interface RetainDepositInput {
  readonly rentalId: string
  readonly amountMinor: number
  readonly notes: string | null
  readonly occurredAt: string
}

export async function retainDeposit(input: RetainDepositInput): Promise<Payment> {
  const { data, error } = await getSupabaseClient().rpc('rental_retain_deposit', {
    p_rental_id: input.rentalId,
    p_amount_minor: input.amountMinor,
    p_notes: input.notes,
    p_occurred_at: input.occurredAt,
  })
  if (error) throw toAppError(error)
  return firstRow(data)
}

// -----------------------------------------------------------------------------
// Contracts
// -----------------------------------------------------------------------------

export async function issueContract(
  rentalId: string,
  reason: string | null,
): Promise<RentalContract> {
  const { data, error } = await getSupabaseClient().rpc('rental_issue_contract', {
    p_rental_id: rentalId,
    p_reason: reason,
  })
  if (error) throw toAppError(error)
  return firstRow(data)
}

export async function deleteRentalContract(contractId: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('rental_delete_contract', {
    p_contract_id: contractId,
  })
  if (error) throw toAppError(error)
}

export interface SignContractInput {
  readonly contractId: string
  readonly renterSignatureName: string
  readonly renterSignaturePath: string | null
  readonly agencySignatureName: string | null
  readonly agencySignaturePath: string | null
  readonly agencySealPath: string | null
}

export interface ReusableContractSignatures {
  readonly renterSignaturePath: string | null
  readonly agencySignaturePath: string | null
  readonly agencySealPath: string | null
}

export async function signContract(input: SignContractInput): Promise<RentalContract> {
  const { data, error } = await getSupabaseClient()
    .from('rental_contracts')
    .update({
      status: 'signed',
      signed_at: new Date().toISOString(),
      renter_signature_name: input.renterSignatureName,
      renter_signature_path: input.renterSignaturePath,
      agency_signature_name: input.agencySignatureName,
      agency_signature_path: input.agencySignaturePath,
      agency_seal_path: input.agencySealPath,
      // Force fresh PDF generation on next download so the uploaded signature and seal appear.
      pdf_path: null,
      pdf_generated_at: null,
      pdf_byte_size: null,
      pdf_sha256: null,
    })
    .eq('id', input.contractId)
    .select()
    .single()

  if (error) throw toAppError(error)
  return data
}

export async function fetchReusableContractSignatures(
  organizationId: string,
  renterId: string,
): Promise<ReusableContractSignatures> {
  const supabase = getSupabaseClient()

  const [customerRes, orgRes, recentContractsRes] = await Promise.all([
    supabase.from('customers').select('signature_path').eq('id', renterId).maybeSingle(),
    supabase
      .from('organizations')
      .select('signature_path, seal_path')
      .eq('id', organizationId)
      .single(),
    supabase
      .from('rental_contracts')
      .select('renter_signature_path, agency_signature_path, agency_seal_path, snapshot')
      .eq('organization_id', organizationId)
      .eq('status', 'signed')
      .order('signed_at', { ascending: false })
      .limit(25),
  ])

  const recentContracts = recentContractsRes.data ?? []
  const matchingRenterContract = recentContracts.find((row) => {
    const snap = row.snapshot as ContractSnapshot | null
    return snap?.renter?.id === renterId && Boolean(row.renter_signature_path)
  })
  const fallbackAgencySigContract = recentContracts.find((row) =>
    Boolean(row.agency_signature_path),
  )
  const fallbackAgencySealContract = recentContracts.find((row) => Boolean(row.agency_seal_path))

  return {
    renterSignaturePath:
      customerRes.data?.signature_path ?? matchingRenterContract?.renter_signature_path ?? null,
    agencySignaturePath:
      orgRes.data?.signature_path ?? fallbackAgencySigContract?.agency_signature_path ?? null,
    agencySealPath: orgRes.data?.seal_path ?? fallbackAgencySealContract?.agency_seal_path ?? null,
  }
}

export async function saveReusableCustomerSignature(
  customerId: string,
  signaturePath: string | null,
): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('customers')
    .update({ signature_path: signaturePath })
    .eq('id', customerId)

  if (error) throw toAppError(error)
}

export type AgreementLifecycleStatus = 'open' | 'closed' | 'cancelled'
export type AgreementStatusFilter = AgreementLifecycleStatus | 'all'

export interface AgreementContractRow extends RentalContract {
  readonly rental_status: RentalStatus
}

export function deriveAgreementStatus(
  contractStatus: ContractStatus,
  rentalStatus: RentalStatus,
): AgreementLifecycleStatus {
  if (rentalStatus === 'cancelled' || contractStatus === 'voided') return 'cancelled'
  if (rentalStatus === 'completed') return 'closed'
  return 'open'
}

export interface AgreementsQuery {
  readonly organizationId: string
  readonly vehicleId?: string
  readonly mode?: 'live' | 'versioned'
  readonly status?: AgreementStatusFilter | ContractStatus
  readonly search?: string
  readonly page?: number
  readonly pageSize?: number
}

export async function fetchAgreementsPage(
  query: AgreementsQuery,
): Promise<PagedResult<AgreementContractRow>> {
  const supabase = getSupabaseClient()
  const { page, pageSize, from, to } = resolvePaginationRange(query.page, query.pageSize)
  const mode = query.mode ?? 'live'

  let rentalIdsFilter: string[] | null = null
  if (query.vehicleId) {
    const [rentalsRes, assignmentsRes] = await Promise.all([
      supabase
        .from('rentals')
        .select('id')
        .eq('organization_id', query.organizationId)
        .eq('vehicle_id', query.vehicleId)
        .limit(500),
      supabase
        .from('rental_vehicle_assignments')
        .select('rental_id')
        .eq('organization_id', query.organizationId)
        .eq('vehicle_id', query.vehicleId)
        .limit(500),
    ])

    if (rentalsRes.error) throw toAppError(rentalsRes.error)
    if (assignmentsRes.error) throw toAppError(assignmentsRes.error)

    rentalIdsFilter = [
      ...new Set([
        ...(rentalsRes.data ?? []).map((r) => r.id),
        ...(assignmentsRes.data ?? []).map((a) => a.rental_id),
      ]),
    ]

    if (rentalIdsFilter.length === 0) {
      return buildPagedResult([], 0, page, pageSize)
    }
  }

  let request = supabase
    .from('rental_contracts')
    .select('*, rentals!inner(status)')
    .eq('organization_id', query.organizationId)

  if (mode === 'live') {
    request = request.neq('status', 'superseded')
  }

  if (rentalIdsFilter) {
    request = request.in('rental_id', rentalIdsFilter)
  }

  const { data, error } = await request
    .order('issued_at', { ascending: false })
    .order('version', { ascending: false })
    .limit(1000)

  if (error) throw toAppError(error)

  const allRows: AgreementContractRow[] = (data ?? []).map((row) => {
    const { rentals, ...contract } = row as RentalContract & {
      rentals?: { status?: RentalStatus } | null
    }
    const rentalStatus: RentalStatus = rentals?.status ?? 'active'
    return {
      ...contract,
      rental_status: rentalStatus,
    }
  })

  const statusFiltered =
    query.status && query.status !== 'all'
      ? allRows.filter((contract) =>
          mode === 'versioned'
            ? contract.status === query.status
            : deriveAgreementStatus(contract.status, contract.rental_status) === query.status,
        )
      : allRows

  const search = query.search?.trim() ?? ''
  const filtered =
    search.length > 0
      ? statusFiltered.filter((contract) => {
          const snap = contract.snapshot
          return matchesArabicSearch(search, [
            contract.contract_number,
            snap.renter?.display_name,
            snap.renter?.name_ar,
            snap.vehicle?.make,
            snap.vehicle?.model,
            snap.vehicle?.registration_plate,
          ])
        })
      : statusFiltered

  return buildPagedResult(filtered.slice(from, to + 1), filtered.length, page, pageSize)
}

// -----------------------------------------------------------------------------
// Remote customer contract signing
// -----------------------------------------------------------------------------

const CONTRACT_SIGNING_FUNCTION = 'contract-signing'

export interface ContractSigningLinkResult {
  readonly linkId: string
  readonly url: string
  readonly expiresAt: string
}

export interface ContractSigningAgreement {
  readonly contractNumber: string
  readonly version: number
  readonly expiresAt: string
  readonly bilingualArabicEnabled: boolean
  readonly locale: string
  readonly timeZone: string
  readonly agency: {
    readonly name: string
    readonly legalName: string | null
    readonly nameAr: string | null
    readonly commercialRegistrationNo: string | null
    readonly phone: string | null
    readonly email: string | null
    readonly addressLine: string | null
    readonly addressAr: string | null
    readonly logoUrl: string | null
  }
  readonly renter: {
    readonly displayName: string
    readonly nameAr: string | null
  }
  readonly vehicle: {
    readonly make: string
    readonly model: string
    readonly modelAr: string | null
    readonly plate: string
    readonly color: string | null
    readonly colorAr: string | null
    readonly odometerOut: number | null
    readonly fuelOutPercent: number | null
    readonly vehicleCheckReport?: VehicleCheckReport | null
  }
  readonly rental: {
    readonly startsAt: string | null
    readonly endsAt: string | null
    readonly pickupLocation: string | null
    readonly returnLocation: string | null
    readonly allowedKmTotal: number | null
    readonly notes: string | null
  }
  readonly pricing: {
    readonly currency: string
    readonly subtotalMinor: number
    readonly discountMinor: number
    readonly taxMinor: number
    readonly totalMinor: number
    readonly depositMinor: number
    readonly amountPaidMinor: number
    readonly balanceDueMinor: number
    readonly lineItems: ReadonlyArray<{
      readonly description: string
      readonly quantity: number
      readonly amountMinor: number
    }>
  }
  readonly terms: {
    readonly fuelPolicy: string | null
    readonly mileagePolicy: string | null
    readonly lateReturnPolicy: string | null
    readonly damagePolicy: string | null
    readonly depositPolicy: string | null
    readonly contractTerms: string | null
    readonly contractTermsAr: string | null
    readonly accidentExcessMinor: number | null
    readonly footer: string | null
  }
}

export type ContractSigningPreviewResult =
  | { readonly state: 'pending'; readonly agreement: ContractSigningAgreement }
  | {
      readonly state: 'already_signed' | 'expired' | 'revoked'
      readonly summary: {
        readonly contractNumber: string
        readonly version?: number
        readonly agencyName: string
        readonly agencyNameAr?: string | null
        readonly signedAt?: string | null
        readonly signerName?: string | null
        readonly expiresAt?: string | null
      }
    }

async function unwrapSigningError(error: unknown): Promise<never> {
  const context = (error as { context?: Response })?.context
  if (context && typeof context.json === 'function') {
    try {
      const body = (await context.clone().json()) as {
        error?: { category?: string; message?: string }
      }
      if (body?.error?.message) {
        throw new AppError(
          body.error.category === 'permission_denied' ? 'permission' : 'validation',
          body.error.message,
        )
      }
    } catch (parsed) {
      if (parsed instanceof AppError) throw parsed
    }
  }
  throw toAppError(error)
}

async function invokeSigningFunction<T>(
  body: Record<string, unknown>,
  fallback: string,
): Promise<T> {
  const result = await getSupabaseClient().functions.invoke<T>(CONTRACT_SIGNING_FUNCTION, { body })
  if (result.error) await unwrapSigningError(result.error)
  if (!result.data) throw new AppError('validation', fallback)
  return result.data
}

export async function createContractSigningLink(
  contractId: string,
): Promise<ContractSigningLinkResult> {
  const { data, error } = await getSupabaseClient().rpc('create_contract_signing_link', {
    p_contract_id: contractId,
  })

  if (error) throw toAppError(error)
  const row = data?.[0]
  if (!row) {
    throw new AppError('validation', 'Could not create a contract signing link.')
  }

  const url = new URL('/sign-contract', window.location.origin)
  url.hash = `token=${encodeURIComponent(row.token)}`

  return {
    linkId: row.link_id,
    url: url.toString(),
    expiresAt: row.expires_at,
  }
}

export function blobToPngDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result)
      else reject(new Error('Could not encode signature image.'))
    }
    reader.onerror = () => reject(new Error('Could not encode signature image.'))
    reader.readAsDataURL(blob)
  })
}

export async function previewContractSigning(token: string): Promise<ContractSigningPreviewResult> {
  return invokeSigningFunction<ContractSigningPreviewResult>(
    { action: 'preview', token },
    'Could not load this rental agreement link.',
  )
}

export async function submitRemoteContractSignature(input: {
  readonly token: string
  readonly signerName: string
  readonly signatureDataUrl: string
  readonly acceptedTerms: boolean
}): Promise<{
  readonly signedAt: string
  readonly contractNumber: string
  readonly signerName: string
}> {
  return invokeSigningFunction<{
    signedAt: string
    contractNumber: string
    signerName: string
  }>(
    {
      action: 'submit',
      token: input.token,
      signerName: input.signerName,
      signatureDataUrl: input.signatureDataUrl,
      acceptedTerms: input.acceptedTerms,
    },
    'Could not submit your signature.',
  )
}
