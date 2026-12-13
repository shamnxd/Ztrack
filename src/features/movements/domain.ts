import { toIsoDateInTimeZone } from '@/lib/datetime/timezone'
import type { VehicleMovement, VehicleMovementStatus, VehicleMovementType } from '@/types/database'

export const MOVEMENT_TYPE_LABELS: Record<VehicleMovementType, string> = {
  personal: 'Personal / Owner',
  staff: 'Staff errand',
  workshop: 'Workshop / Service',
  delivery: 'Transfer / Delivery',
  fuel_wash: 'Fuel & wash',
  other: 'Other internal trip',
}

export const MOVEMENT_TYPE_OPTIONS: ReadonlyArray<{
  value: VehicleMovementType
  label: string
}> = [
  { value: 'personal', label: 'Personal / Owner' },
  { value: 'staff', label: 'Staff errand' },
  { value: 'workshop', label: 'Workshop / Service' },
  { value: 'delivery', label: 'Transfer / Delivery' },
  { value: 'fuel_wash', label: 'Fuel & wash' },
  { value: 'other', label: 'Other internal trip' },
]

export const MOVEMENT_STATUS_LABELS: Record<VehicleMovementStatus, string> = {
  out: 'Out now',
  returned: 'Returned',
  cancelled: 'Cancelled',
}

export const MOVEMENT_STATUS_TONES: Record<VehicleMovementStatus, 'info' | 'positive' | 'neutral'> =
  {
    out: 'info',
    returned: 'positive',
    cancelled: 'neutral',
  }

export interface MovementMatchResult {
  readonly movement: VehicleMovement | null
  readonly kind: 'exact' | 'same_day' | 'none'
}

/**
 * Matches a non-revenue movement to a toll/fine timestamp on the same vehicle,
 * first by exact time overlap (`started_at <= occurred_at <= ended_at` or open `out`),
 * then falling back to same calendar day in the agency timezone.
 */
export function findMovementMatchForToll(
  movements: readonly VehicleMovement[],
  vehicleId: string,
  occurredAtIso: string | null | undefined,
  timeZone: string,
): MovementMatchResult {
  if (!occurredAtIso) return { movement: null, kind: 'none' }
  const occurredMs = new Date(occurredAtIso).getTime()
  if (Number.isNaN(occurredMs)) return { movement: null, kind: 'none' }

  const active = movements.filter((m) => m.vehicle_id === vehicleId && m.status !== 'cancelled')

  const exact = active.find((m) => {
    const startMs = new Date(m.started_at).getTime()
    if (Number.isNaN(startMs) || startMs > occurredMs) return false
    if (m.ended_at) {
      const endMs = new Date(m.ended_at).getTime()
      return !Number.isNaN(endMs) && occurredMs <= endMs
    }
    return m.status === 'out'
  })

  if (exact) {
    return { movement: exact, kind: 'exact' }
  }

  const targetDay = toIsoDateInTimeZone(new Date(occurredMs), timeZone)
  const sameDay = active.find((m) => {
    const startDay = toIsoDateInTimeZone(new Date(m.started_at), timeZone)
    const endDay = m.ended_at ? toIsoDateInTimeZone(new Date(m.ended_at), timeZone) : startDay
    return targetDay >= startDay && targetDay <= endDay
  })

  return sameDay ? { movement: sameDay, kind: 'same_day' } : { movement: null, kind: 'none' }
}
