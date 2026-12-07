import type { BadgeTone } from '@/components/ui'
import type { RentalBoardEntry, TollFineKind, TollFineStatus } from '@/types/database'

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

/**
 * Finds the active/reserved/completed rental contract for a vehicle that covers
 * the exact timestamp when a toll or traffic fine occurred, using actual
 * hand-over (`picked_up_at`) and return (`returned_at`) timestamps when recorded.
 */
export function findMatchingRentalForTimestamp(
  rentals: readonly RentalBoardEntry[],
  vehicleId: string,
  occurredAtIso: string,
): RentalBoardEntry | null {
  const ts = new Date(occurredAtIso).getTime()
  if (Number.isNaN(ts) || !vehicleId) return null

  return (
    rentals.find((rental) => {
      if (rental.vehicle_id !== vehicleId) return false
      if (rental.status === 'draft' || rental.status === 'cancelled') return false
      const startIso = rental.picked_up_at ?? rental.starts_at
      const endIso = rental.returned_at ?? rental.ends_at
      const start = new Date(startIso).getTime()
      const end = new Date(endIso).getTime()
      return ts >= start && ts <= end
    }) ?? null
  )
}
