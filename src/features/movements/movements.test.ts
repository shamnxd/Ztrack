import { describe, expect, it } from 'vitest'

import { findMovementMatchForToll } from '@/features/movements/domain'
import { isPlanFeatureEnabled } from '@/features/subscription/features'
import type { VehicleMovement } from '@/types/database'

function makeMovement(overrides: Partial<VehicleMovement> = {}): VehicleMovement {
  return {
    id: 'mov-1',
    organization_id: 'org-1',
    vehicle_id: 'veh-1',
    driver_id: null,
    operator_name: 'Salim Al Balushi',
    operator_phone: '+968 91234567',
    movement_type: 'staff',
    status: 'returned',
    started_at: '2026-12-10T08:00:00Z',
    ended_at: '2026-12-10T16:00:00Z',
    odometer_out: 12000,
    odometer_in: 12040,
    fuel_out: 75,
    fuel_in: 70,
    purpose: 'Workshop drop-off',
    notes: null,
    created_by: null,
    created_at: '2026-12-10T08:00:00Z',
    updated_at: '2026-12-10T16:00:00Z',
    ...overrides,
  }
}

describe('findMovementMatchForToll', () => {
  it('matches an overlapping non-revenue movement by exact timestamp', () => {
    const res = findMovementMatchForToll(
      [makeMovement()],
      'veh-1',
      '2026-12-10T11:30:00Z',
      'Asia/Muscat',
    )
    expect(res.kind).toBe('exact')
    expect(res.movement?.operator_name).toBe('Salim Al Balushi')
  })

  it('matches an open movement still out', () => {
    const res = findMovementMatchForToll(
      [makeMovement({ status: 'out', ended_at: null })],
      'veh-1',
      '2026-12-10T20:00:00Z',
      'Asia/Muscat',
    )
    expect(res.kind).toBe('exact')
  })

  it('falls back to same-day match and ignores cancelled movements', () => {
    const res = findMovementMatchForToll(
      [
        makeMovement({ id: 'cancelled', status: 'cancelled' }),
        makeMovement({
          id: 'day',
          started_at: '2026-12-10T14:00:00Z',
          ended_at: '2026-12-10T15:00:00Z',
        }),
      ],
      'veh-1',
      '2026-12-10T11:00:00Z',
      'Asia/Muscat',
    )
    expect(res.kind).toBe('same_day')
    expect(res.movement?.id).toBe('day')
  })
})

describe('custom add-on defaults in isPlanFeatureEnabled', () => {
  it('defaults external custom add-ons off and standard modules on when omitted', () => {
    expect(isPlanFeatureEnabled({}, 'commission_pricing')).toBe(false)
    expect(isPlanFeatureEnabled({}, 'bilingual_arabic_agreement')).toBe(false)
    expect(isPlanFeatureEnabled({}, 'non_revenue_movements')).toBe(true)
    expect(isPlanFeatureEnabled({}, 'finance_receipts')).toBe(true)

    expect(isPlanFeatureEnabled({ commission_pricing: true }, 'commission_pricing')).toBe(true)
    expect(
      isPlanFeatureEnabled({ bilingual_arabic_agreement: true }, 'bilingual_arabic_agreement'),
    ).toBe(true)
    expect(isPlanFeatureEnabled({ non_revenue_movements: false }, 'non_revenue_movements')).toBe(
      false,
    )
  })
})
