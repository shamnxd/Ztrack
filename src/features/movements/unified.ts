import { useQuery } from '@tanstack/react-query'

import { paths, rentalDetailPath, vehicleMovementEditPath } from '@/app/routes/paths'
import { movementKeys } from '@/features/movements/queries'
import { useOrganization } from '@/features/workspace/workspace-context'
import { addDaysInTimeZone, fromDateTimeLocalValue } from '@/lib/datetime/timezone'
import { matchesArabicSearch } from '@/lib/i18n/arabic'
import { getSupabaseClient } from '@/lib/supabase/client'
import { toAppError } from '@/lib/supabase/errors'
import type { RentalBoardEntry, RentalVehicleAssignment, VehicleMovement } from '@/types/database'

export type UnifiedMovementKind = 'rental' | 'non_revenue'

export interface UnifiedVehicleMovement {
  readonly id: string
  readonly kind: UnifiedMovementKind
  readonly sourceId: string
  readonly vehicleId: string
  readonly vehicleLabel: string
  readonly vehiclePlate: string
  readonly reference: string
  readonly personName: string
  readonly personNameAr: string | null
  readonly secondaryPersonName: string | null
  readonly movementSubType: string
  readonly status: string
  readonly startedAt: string
  readonly endedAt: string | null
  readonly scheduledEndsAt: string | null
  readonly odometerOut: number | null
  readonly odometerIn: number | null
  readonly purpose: string | null
  readonly detailHref: string
  readonly logFineHref: string
  readonly rawMovement?: VehicleMovement
}

export interface UnifiedMovementDateBounds {
  readonly fromIso: string | null
  readonly toExclusiveIso: string | null
}

export interface UnifiedMovementQuery {
  readonly vehicleId?: string
  readonly kind?: UnifiedMovementKind | 'all'
  readonly fromDate?: string
  readonly toDate?: string
  readonly search?: string
  readonly includeRentals: boolean
  readonly includeNonRevenue: boolean
}

export interface VehicleSummaryRef {
  readonly label: string
  readonly plate: string
}

/**
 * Converts `YYYY-MM-DD` date inputs (in the agency's time zone) into half-open
 * UTC ISO bounds `[fromIso, toExclusiveIso)`.
 */
export function buildDateRangeBounds(
  fromDate?: string,
  toDate?: string,
  timeZone = 'UTC',
): UnifiedMovementDateBounds {
  const fromTrimmed = (fromDate ?? '').trim()
  const toTrimmed = (toDate ?? '').trim()

  const fromInstant = fromTrimmed
    ? fromDateTimeLocalValue(`${fromTrimmed}T00:00:00`, timeZone)
    : null
  const toStart = toTrimmed ? fromDateTimeLocalValue(`${toTrimmed}T00:00:00`, timeZone) : null
  const toExclusive = toStart ? addDaysInTimeZone(toStart, timeZone, 1) : null

  return {
    fromIso: fromInstant ? fromInstant.toISOString() : null,
    toExclusiveIso: toExclusive ? toExclusive.toISOString() : null,
  }
}

/**
 * True when `[startedAt, endedAt]` overlaps `[bounds.fromIso, bounds.toExclusiveIso)`.
 * Open-ended active trips (`endedAt === null` when not cancelled) stay visible for
 * any range whose upper edge is at or after their start.
 */
export function doesIntervalOverlapRange(
  startedAt: string,
  endedAt: string | null,
  bounds: UnifiedMovementDateBounds,
  isCancelled = false,
): boolean {
  const startMs = Date.parse(startedAt)
  if (Number.isNaN(startMs)) return false

  const fromMs = bounds.fromIso ? Date.parse(bounds.fromIso) : null
  const toExclusiveMs = bounds.toExclusiveIso ? Date.parse(bounds.toExclusiveIso) : null

  if (toExclusiveMs !== null && startMs >= toExclusiveMs) {
    return false
  }

  const effectiveEndIso = endedAt ?? (isCancelled ? startedAt : null)
  if (fromMs !== null && effectiveEndIso !== null) {
    const endMs = Date.parse(effectiveEndIso)
    if (!Number.isNaN(endMs) && endMs < fromMs) {
      return false
    }
  }

  return true
}

function resolveVehicleInfo(
  vehicleId: string,
  lookup: ReadonlyMap<string, VehicleSummaryRef>,
  fallbackLabel?: string,
  fallbackPlate?: string,
): VehicleSummaryRef {
  const entry = lookup.get(vehicleId)
  if (entry) return entry
  return {
    label: fallbackLabel || '—',
    plate: fallbackPlate || '',
  }
}

function buildLogFineHref(vehicleId: string, rentalId?: string): string {
  const params = new URLSearchParams({ vehicleId })
  if (rentalId) params.set('rentalId', rentalId)
  return `${paths.tollsFinesNew}?${params.toString()}`
}

function rentalBoardLabel(rental: RentalBoardEntry): string {
  return [rental.vehicle_make, rental.vehicle_model, rental.vehicle_model_year]
    .filter(Boolean)
    .join(' ')
}

function buildRentalDriverName(rental: RentalBoardEntry): string | null {
  return rental.assigned_driver_name ?? rental.primary_driver_name ?? null
}

function mapAssignmentToUnified(
  rental: RentalBoardEntry,
  leg: RentalVehicleAssignment,
  lookup: ReadonlyMap<string, VehicleSummaryRef>,
): UnifiedVehicleMovement {
  const vehicle = resolveVehicleInfo(leg.vehicle_id, lookup)
  const effectiveEndedAt =
    leg.ended_at ?? (rental.status === 'completed' ? (rental.returned_at ?? rental.ends_at) : null)

  return {
    id: `rental-leg-${leg.id}`,
    kind: 'rental',
    sourceId: rental.id,
    vehicleId: leg.vehicle_id,
    vehicleLabel: vehicle.label,
    vehiclePlate: vehicle.plate,
    reference: rental.reference,
    personName: rental.customer_name,
    personNameAr: rental.customer_name_ar ?? null,
    secondaryPersonName: buildRentalDriverName(rental),
    movementSubType: leg.sequence_no > 1 ? 'replacement' : 'rental',
    status: rental.status,
    startedAt: leg.started_at,
    endedAt: effectiveEndedAt,
    scheduledEndsAt: rental.ends_at,
    odometerOut: leg.odometer_out,
    odometerIn: leg.odometer_in,
    purpose: leg.notes ?? rental.pickup_location ?? null,
    detailHref: rentalDetailPath(rental.id),
    logFineHref: buildLogFineHref(leg.vehicle_id, rental.id),
  }
}

function mapRentalBoardToUnified(
  rental: RentalBoardEntry,
  lookup: ReadonlyMap<string, VehicleSummaryRef>,
): UnifiedVehicleMovement {
  const vehicle = resolveVehicleInfo(
    rental.vehicle_id,
    lookup,
    rentalBoardLabel(rental),
    rental.vehicle_plate,
  )
  const startedAt = rental.picked_up_at ?? rental.starts_at
  const endedAt = rental.returned_at ?? (rental.status === 'active' ? null : rental.ends_at)

  return {
    id: `rental-${rental.id}`,
    kind: 'rental',
    sourceId: rental.id,
    vehicleId: rental.vehicle_id,
    vehicleLabel: vehicle.label,
    vehiclePlate: vehicle.plate,
    reference: rental.reference,
    personName: rental.customer_name,
    personNameAr: rental.customer_name_ar ?? null,
    secondaryPersonName: buildRentalDriverName(rental),
    movementSubType: 'rental',
    status: rental.status,
    startedAt,
    endedAt,
    scheduledEndsAt: rental.ends_at,
    odometerOut: null,
    odometerIn: null,
    purpose: rental.pickup_location ?? null,
    detailHref: rentalDetailPath(rental.id),
    logFineHref: buildLogFineHref(rental.vehicle_id, rental.id),
  }
}

function mapNonRevenueToUnified(
  movement: VehicleMovement,
  lookup: ReadonlyMap<string, VehicleSummaryRef>,
): UnifiedVehicleMovement {
  const vehicle = resolveVehicleInfo(movement.vehicle_id, lookup)
  return {
    id: `movement-${movement.id}`,
    kind: 'non_revenue',
    sourceId: movement.id,
    vehicleId: movement.vehicle_id,
    vehicleLabel: vehicle.label,
    vehiclePlate: vehicle.plate,
    reference: movement.purpose ?? '—',
    personName: movement.operator_name,
    personNameAr: null,
    secondaryPersonName: movement.operator_phone,
    movementSubType: movement.movement_type,
    status: movement.status,
    startedAt: movement.started_at,
    endedAt: movement.ended_at,
    scheduledEndsAt: null,
    odometerOut: movement.odometer_out,
    odometerIn: movement.odometer_in,
    purpose: movement.purpose,
    detailHref: vehicleMovementEditPath(movement.id),
    logFineHref: buildLogFineHref(movement.vehicle_id),
    rawMovement: movement,
  }
}

function matchesSearchTerm(item: UnifiedVehicleMovement, term: string): boolean {
  const trimmed = term.trim()
  if (!trimmed) return true

  return matchesArabicSearch(trimmed, [
    item.personName,
    item.personNameAr,
    item.secondaryPersonName,
    item.reference,
    item.vehicleLabel,
    item.vehiclePlate,
    item.purpose,
  ])
}

export interface MergeUnifiedMovementsInput {
  readonly rentals: readonly RentalBoardEntry[]
  readonly assignments: readonly RentalVehicleAssignment[]
  readonly nonRevenueMovements: readonly VehicleMovement[]
  readonly vehicleLookup: ReadonlyMap<string, VehicleSummaryRef>
  readonly vehicleId?: string
  readonly kind?: UnifiedMovementKind | 'all'
  readonly fromDate?: string
  readonly toDate?: string
  readonly timeZone?: string
  readonly search?: string
}

/**
 * Combines rentals (expanding per-vehicle swap legs when present), non-revenue
 * movements, date-range overlap filtering, and multilingual search into one
 * chronological timeline ordered newest first.
 */
export function mergeAndFilterUnifiedMovements({
  rentals,
  assignments,
  nonRevenueMovements,
  vehicleLookup,
  vehicleId,
  kind = 'all',
  fromDate,
  toDate,
  timeZone = 'UTC',
  search = '',
}: MergeUnifiedMovementsInput): UnifiedVehicleMovement[] {
  const bounds = buildDateRangeBounds(fromDate, toDate, timeZone)
  const items: UnifiedVehicleMovement[] = []

  if (kind === 'all' || kind === 'rental') {
    const rentalById = new Map<string, RentalBoardEntry>()
    for (const rental of rentals) {
      if (rental.status !== 'draft' && rental.status !== 'cancelled') {
        rentalById.set(rental.id, rental)
      }
    }

    const rentalIdsWithLegs = new Set<string>()
    for (const leg of assignments) {
      const rental = rentalById.get(leg.rental_id)
      if (!rental) continue
      rentalIdsWithLegs.add(rental.id)
      if (vehicleId && leg.vehicle_id !== vehicleId) continue
      items.push(mapAssignmentToUnified(rental, leg, vehicleLookup))
    }

    for (const rental of rentalById.values()) {
      if (rentalIdsWithLegs.has(rental.id) || (rental.vehicle_leg_count ?? 0) > 0) continue
      if (vehicleId && rental.vehicle_id !== vehicleId) continue
      items.push(mapRentalBoardToUnified(rental, vehicleLookup))
    }
  }

  if (kind === 'all' || kind === 'non_revenue') {
    for (const movement of nonRevenueMovements) {
      if (vehicleId && movement.vehicle_id !== vehicleId) continue
      items.push(mapNonRevenueToUnified(movement, vehicleLookup))
    }
  }

  return items
    .filter(
      (item) =>
        doesIntervalOverlapRange(
          item.startedAt,
          item.endedAt,
          bounds,
          item.status === 'cancelled',
        ) && matchesSearchTerm(item, search),
    )
    .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
}

interface FetchUnifiedMovementsParams extends UnifiedMovementQuery {
  readonly organizationId: string
  readonly timeZone: string
  readonly vehicleLookup: ReadonlyMap<string, VehicleSummaryRef>
}

export async function fetchUnifiedVehicleMovements({
  organizationId,
  vehicleId,
  kind = 'all',
  fromDate,
  toDate,
  timeZone,
  search = '',
  includeRentals,
  includeNonRevenue,
  vehicleLookup,
}: FetchUnifiedMovementsParams): Promise<UnifiedVehicleMovement[]> {
  const supabase = getSupabaseClient()
  const bounds = buildDateRangeBounds(fromDate, toDate, timeZone)

  const shouldFetchRentals = includeRentals && kind !== 'non_revenue'
  const shouldFetchNonRevenue = includeNonRevenue && kind !== 'rental'

  const rentalPromise = shouldFetchRentals
    ? (async () => {
        let rentalReq = supabase
          .from('rental_board')
          .select('*')
          .eq('organization_id', organizationId)
          .not('status', 'in', '(draft,cancelled)')
          .order('starts_at', { ascending: false })
          .limit(500)

        if (vehicleId) {
          rentalReq = rentalReq.eq('vehicle_id', vehicleId)
        }
        if (bounds.toExclusiveIso) {
          rentalReq = rentalReq.lt('starts_at', bounds.toExclusiveIso)
        }

        let legReq = supabase
          .from('rental_vehicle_assignments')
          .select('*')
          .eq('organization_id', organizationId)
          .order('started_at', { ascending: false })
          .limit(1000)

        if (vehicleId) {
          legReq = legReq.eq('vehicle_id', vehicleId)
        }

        const [{ data: rentalRows, error: rentalErr }, { data: legRows, error: legErr }] =
          await Promise.all([rentalReq, legReq])

        if (rentalErr) throw toAppError(rentalErr)
        if (legErr) throw toAppError(legErr)

        const byId = new Map<string, RentalBoardEntry>()
        for (const row of rentalRows ?? []) {
          byId.set(row.id, row)
        }

        // If any matching vehicle leg references a rental outside the first page or
        // currently swapped to a replacement vehicle, pull those rental rows too.
        const missingIds = Array.from(
          new Set((legRows ?? []).map((leg) => leg.rental_id).filter((id) => !byId.has(id))),
        )
        if (missingIds.length > 0) {
          const { data: extraRentals, error: extraErr } = await supabase
            .from('rental_board')
            .select('*')
            .eq('organization_id', organizationId)
            .in('id', missingIds)
            .not('status', 'in', '(draft,cancelled)')

          if (extraErr) throw toAppError(extraErr)
          for (const row of extraRentals ?? []) {
            byId.set(row.id, row)
          }
        }

        return {
          rentals: Array.from(byId.values()),
          assignments: legRows ?? [],
        }
      })()
    : Promise.resolve({
        rentals: [] as RentalBoardEntry[],
        assignments: [] as RentalVehicleAssignment[],
      })

  const nonRevenuePromise = shouldFetchNonRevenue
    ? (async () => {
        let movReq = supabase
          .from('vehicle_movements')
          .select('*')
          .eq('organization_id', organizationId)
          .order('started_at', { ascending: false })
          .limit(500)

        if (vehicleId) {
          movReq = movReq.eq('vehicle_id', vehicleId)
        }
        if (bounds.toExclusiveIso) {
          movReq = movReq.lt('started_at', bounds.toExclusiveIso)
        }
        if (bounds.fromIso) {
          movReq = movReq.or(`ended_at.gte.${bounds.fromIso},ended_at.is.null`)
        }

        const { data, error } = await movReq
        if (error) throw toAppError(error)
        return data ?? []
      })()
    : Promise.resolve([] as VehicleMovement[])

  const [{ rentals, assignments }, nonRevenueMovements] = await Promise.all([
    rentalPromise,
    nonRevenuePromise,
  ])

  return mergeAndFilterUnifiedMovements({
    rentals,
    assignments,
    nonRevenueMovements,
    vehicleLookup,
    vehicleId,
    kind,
    fromDate,
    toDate,
    timeZone,
    search,
  })
}

export function useUnifiedVehicleMovements(
  query: UnifiedMovementQuery,
  vehicleLookup: ReadonlyMap<string, VehicleSummaryRef>,
) {
  const organization = useOrganization()
  const timeZone = organization.time_zone || 'UTC'

  return useQuery({
    queryKey: [
      ...movementKeys.all(organization.id),
      'unified',
      {
        vehicleId: query.vehicleId ?? 'all',
        kind: query.kind ?? 'all',
        fromDate: query.fromDate ?? '',
        toDate: query.toDate ?? '',
        search: query.search ?? '',
        includeRentals: query.includeRentals,
        includeNonRevenue: query.includeNonRevenue,
        timeZone,
        vehicleCount: vehicleLookup.size,
      },
    ],
    queryFn: () =>
      fetchUnifiedVehicleMovements({
        ...query,
        organizationId: organization.id,
        timeZone,
        vehicleLookup,
      }),
    enabled: query.includeRentals || query.includeNonRevenue,
  })
}
