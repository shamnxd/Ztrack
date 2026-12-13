import type { BadgeTone } from '@/components/ui'
import { addDaysInTimeZone, startOfDayInTimeZone } from '@/lib/datetime/timezone'
import type {
  RentalBoardEntry,
  RentalVehicleAssignment,
  TollFineKind,
  TollFineStatus,
} from '@/types/database'

export const TOLL_KIND_OPTIONS: readonly { value: TollFineKind; label: string }[] = [
  { value: 'toll', label: 'Toll / FASTag' },
  { value: 'traffic_fine', label: 'Traffic fine / challan' },
  { value: 'parking_fine', label: 'Parking ticket' },
  { value: 'late_fee', label: 'Late / administrative fee' },
  { value: 'other', label: 'Other' },
]

export const TOLL_KIND_LABELS: Readonly<Record<TollFineKind, string>> = {
  toll: 'Toll / FASTag',
  traffic_fine: 'Traffic fine',
  parking_fine: 'Parking ticket',
  late_fee: 'Late fee',
  other: 'Other',
}

export const TOLL_STATUS_OPTIONS: readonly { value: TollFineStatus; label: string }[] = [
  { value: 'unbilled', label: 'Unbilled' },
  { value: 'billed_to_rental', label: 'Billed to rental' },
  { value: 'paid_by_agency', label: 'Absorbed by agency' },
  { value: 'disputed', label: 'Disputed' },
  { value: 'waived', label: 'Waived' },
]

export const TOLL_STATUS_LABELS: Readonly<Record<TollFineStatus, string>> = {
  unbilled: 'Unbilled',
  billed_to_rental: 'Billed to rental',
  paid_by_agency: 'Absorbed',
  disputed: 'Disputed',
  waived: 'Waived',
}

export const TOLL_STATUS_TONES: Readonly<Record<TollFineStatus, BadgeTone>> = {
  unbilled: 'caution',
  billed_to_rental: 'positive',
  paid_by_agency: 'neutral',
  disputed: 'critical',
  waived: 'neutral',
}

function rentalIntervalsForVehicle(
  rental: RentalBoardEntry,
  vehicleId: string,
  assignmentsByRental: Map<string, RentalVehicleAssignment[]> | null,
): Array<{ start: number; end: number }> {
  const legs = assignmentsByRental?.get(rental.id)
  if (legs && legs.length > 0) {
    return legs
      .filter((leg) => leg.vehicle_id === vehicleId)
      .map((leg) => ({
        start: new Date(leg.started_at).getTime(),
        end: new Date(leg.ended_at ?? rental.returned_at ?? rental.ends_at).getTime(),
      }))
  }

  if (rental.vehicle_id !== vehicleId) return []
  return [
    {
      start: new Date(rental.picked_up_at ?? rental.starts_at).getTime(),
      end: new Date(rental.returned_at ?? rental.ends_at).getTime(),
    },
  ]
}

function buildAssignmentsMap(
  assignments?: readonly RentalVehicleAssignment[],
): Map<string, RentalVehicleAssignment[]> | null {
  if (!assignments || assignments.length === 0) return null
  const map = new Map<string, RentalVehicleAssignment[]>()
  for (const leg of assignments) {
    const existing = map.get(leg.rental_id)
    if (existing) existing.push(leg)
    else map.set(leg.rental_id, [leg])
  }
  return map
}

/**
 * Finds the active/reserved/completed rental contract for a vehicle that covers
 * the exact timestamp when a toll or traffic fine occurred, using vehicle swap
 * segments when present and hand-over/return timestamps otherwise.
 */
export function findMatchingRentalForTimestamp(
  rentals: readonly RentalBoardEntry[],
  vehicleId: string,
  occurredAtIso: string,
  assignments?: readonly RentalVehicleAssignment[],
): RentalBoardEntry | null {
  const ts = new Date(occurredAtIso).getTime()
  if (Number.isNaN(ts) || !vehicleId) return null
  const assignmentsByRental = buildAssignmentsMap(assignments)

  return (
    rentals.find((rental) => {
      if (rental.status === 'draft' || rental.status === 'cancelled') return false
      return rentalIntervalsForVehicle(rental, vehicleId, assignmentsByRental).some(
        ({ start, end }) => ts >= start && ts <= end,
      )
    }) ?? null
  )
}

export type TollMatchKind = 'exact' | 'same_day' | 'none'

export interface TollRentalMatchResult {
  readonly kind: TollMatchKind
  /** Exact-timestamp match, or closest same-day rental when no exact match exists. */
  readonly rental: RentalBoardEntry | null
  /** Rentals on that vehicle overlapping the incident calendar day in `timeZone`. */
  readonly sameDayRentals: readonly RentalBoardEntry[]
}

/**
 * Resolves who had a vehicle on a toll/fine date, preferring an exact timestamp
 * match and falling back to rentals overlapping the same calendar day in the
 * agency's time zone when no exact timestamp covers the notice.
 */
export function findRentalMatchesForToll(
  rentals: readonly RentalBoardEntry[],
  vehicleId: string,
  occurredAtIso: string,
  timeZone: string,
  assignments?: readonly RentalVehicleAssignment[],
): TollRentalMatchResult {
  const instant = new Date(occurredAtIso)
  const ts = instant.getTime()
  if (Number.isNaN(ts) || !vehicleId) {
    return { kind: 'none', rental: null, sameDayRentals: [] }
  }

  const exact = findMatchingRentalForTimestamp(rentals, vehicleId, occurredAtIso, assignments)
  if (exact) {
    return { kind: 'exact', rental: exact, sameDayRentals: [exact] }
  }

  const dayStart = startOfDayInTimeZone(instant, timeZone).getTime()
  const nextDayStart = addDaysInTimeZone(instant, timeZone, 1).getTime()
  const assignmentsByRental = buildAssignmentsMap(assignments)

  const sameDayRentals = rentals
    .filter((rental) => {
      if (rental.status === 'draft' || rental.status === 'cancelled') return false
      return rentalIntervalsForVehicle(rental, vehicleId, assignmentsByRental).some(
        ({ start, end }) => start < nextDayStart && end >= dayStart,
      )
    })
    .sort((a, b) => {
      const aIntervals = rentalIntervalsForVehicle(a, vehicleId, assignmentsByRental)
      const bIntervals = rentalIntervalsForVehicle(b, vehicleId, assignmentsByRental)
      const aDist = Math.min(
        ...aIntervals.flatMap(({ start, end }) => [Math.abs(ts - start), Math.abs(ts - end)]),
      )
      const bDist = Math.min(
        ...bIntervals.flatMap(({ start, end }) => [Math.abs(ts - start), Math.abs(ts - end)]),
      )
      return aDist - bDist
    })

  if (sameDayRentals.length > 0) {
    return {
      kind: 'same_day',
      rental: sameDayRentals[0]!,
      sameDayRentals,
    }
  }

  return { kind: 'none', rental: null, sameDayRentals: [] }
}
