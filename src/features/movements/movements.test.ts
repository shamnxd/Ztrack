import { describe, expect, it } from 'vitest'

import { findMovementMatchForToll } from '@/features/movements/domain'
import {
  buildDateRangeBounds,
  doesIntervalOverlapRange,
  mergeAndFilterUnifiedMovements,
} from '@/features/movements/unified'
import { isPlanFeatureEnabled } from '@/features/subscription/features'
import type { RentalBoardEntry, RentalVehicleAssignment, VehicleMovement } from '@/types/database'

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

function makeRental(overrides: Partial<RentalBoardEntry> = {}): RentalBoardEntry {
  return {
    id: 'rent-1',
    organization_id: 'org-1',
    reference: 'RNT-2026-00010',
    status: 'completed',
    starts_at: '2026-12-01T08:00:00Z',
    ends_at: '2026-12-10T08:00:00Z',
    pickup_location: 'Muscat Airport',
    return_location: 'Muscat Airport',
    currency: 'OMR',
    total_minor: 80000,
    amount_paid_minor: 80000,
    balance_due_minor: 0,
    deposit_minor: 0,
    deposit_held_minor: 0,
    payment_status: 'paid',
    picked_up_at: '2026-12-01T08:00:00Z',
    returned_at: '2026-12-10T08:00:00Z',
    extension_count: 0,
    created_at: '2026-12-01T08:00:00Z',
    vehicle_id: 'veh-1',
    vehicle_make: 'Nissan',
    vehicle_model: 'Sunny',
    vehicle_model_year: 2024,
    vehicle_plate: '4111 B',
    customer_id: 'cust-1',
    customer_name: 'Ahmed Al Harthi',
    customer_name_ar: 'أحمد الحارثي',
    customer_type: 'individual',
    primary_driver_id: null,
    primary_driver_name: null,
    renter_is_not_driver: false,
    driver_count: 1,
    is_overdue: false,
    contract_version: 1,
    contract_status: 'signed',
    contract_pdf_path: null,
    contract_signed_at: null,
    ...overrides,
  }
}

function makeAssignment(overrides: Partial<RentalVehicleAssignment> = {}): RentalVehicleAssignment {
  return {
    id: 'leg-1',
    organization_id: 'org-1',
    rental_id: 'rent-1',
    vehicle_id: 'veh-1',
    sequence_no: 1,
    started_at: '2026-12-01T08:00:00Z',
    ended_at: '2026-12-05T10:00:00Z',
    odometer_out: 10000,
    odometer_in: 10450,
    fuel_out: 100,
    fuel_in: 100,
    swap_reason: 'initial',
    notes: null,
    created_by: null,
    created_at: '2026-12-01T08:00:00Z',
    ...overrides,
  }
}

describe('mergeAndFilterUnifiedMovements', () => {
  const lookup = new Map([
    ['veh-1', { label: 'Nissan Sunny 2024', plate: '4111 B' }],
    ['veh-2', { label: 'Toyota Yaris 2023', plate: '5444 TJ' }],
  ])

  it('merges rental legs and non-revenue movements and filters by overlapping date range', () => {
    const rentals = [
      makeRental({ id: 'rent-1', vehicle_id: 'veh-2', vehicle_leg_count: 2 }),
      makeRental({ id: 'rent-cancelled', status: 'cancelled', reference: 'RNT-CANCELLED' }),
    ]
    const assignments = [
      makeAssignment({
        id: 'leg-1',
        rental_id: 'rent-1',
        vehicle_id: 'veh-1',
        sequence_no: 1,
        started_at: '2026-12-01T08:00:00Z',
        ended_at: '2026-12-05T10:00:00Z',
      }),
      makeAssignment({
        id: 'leg-2',
        rental_id: 'rent-1',
        vehicle_id: 'veh-2',
        sequence_no: 2,
        swap_reason: 'maintenance',
        started_at: '2026-12-05T10:00:00Z',
        ended_at: '2026-12-10T08:00:00Z',
      }),
    ]
    const movements = [
      makeMovement({
        id: 'mov-in-window',
        vehicle_id: 'veh-1',
        started_at: '2026-12-06T09:00:00Z',
        ended_at: '2026-12-06T12:00:00Z',
      }),
      makeMovement({
        id: 'mov-earlier',
        vehicle_id: 'veh-1',
        started_at: '2026-11-20T09:00:00Z',
        ended_at: '2026-11-20T12:00:00Z',
      }),
    ]

    const bounds = buildDateRangeBounds('2026-12-05', '2026-12-07', 'Asia/Muscat')
    expect(doesIntervalOverlapRange('2026-12-01T08:00:00Z', '2026-12-05T10:00:00Z', bounds)).toBe(
      true,
    )

    const result = mergeAndFilterUnifiedMovements({
      rentals,
      assignments,
      nonRevenueMovements: movements,
      vehicleLookup: lookup,
      vehicleId: 'veh-1',
      fromDate: '2026-12-05',
      toDate: '2026-12-07',
      timeZone: 'Asia/Muscat',
    })

    expect(result.map((r) => [r.kind, r.sourceId])).toEqual([
      ['non_revenue', 'mov-in-window'],
      ['rental', 'rent-1'],
    ])

    const replacementOnly = mergeAndFilterUnifiedMovements({
      rentals,
      assignments,
      nonRevenueMovements: movements,
      vehicleLookup: lookup,
      vehicleId: 'veh-2',
      kind: 'rental',
      timeZone: 'Asia/Muscat',
    })
    expect(replacementOnly).toHaveLength(1)
    expect(replacementOnly[0]?.movementSubType).toBe('replacement')
  })

  it('supports Arabic customer search and filters by kind', () => {
    const rentals = [
      makeRental({ id: 'rent-ar', customer_name: 'Ahmed', customer_name_ar: 'أحمد الحارثي' }),
    ]
    const movements = [makeMovement({ id: 'mov-staff', vehicle_id: 'veh-1' })]

    const filtered = mergeAndFilterUnifiedMovements({
      rentals,
      assignments: [],
      nonRevenueMovements: movements,
      vehicleLookup: lookup,
      search: 'احمد',
      timeZone: 'Asia/Muscat',
    })

    expect(filtered).toHaveLength(1)
    expect(filtered[0]?.sourceId).toBe('rent-ar')
  })
})
