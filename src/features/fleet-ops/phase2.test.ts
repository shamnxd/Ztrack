import { describe, expect, it } from 'vitest'

import { computeInvoiceTaxAndTotal, suggestNextInvoiceNumber } from '@/features/finance/invoices'
import { buildUnifiedComplianceItems, complianceLabel } from '@/features/fleet-ops/domain'
import { findMatchingRentalForTimestamp, findRentalMatchesForToll } from '@/features/tolls/domain'
import type {
  Driver,
  InvoiceRecord,
  RentalBoardEntry,
  RentalVehicleAssignment,
  VehicleDocument,
} from '@/types/database'

const BASE_RENTAL: RentalBoardEntry = {
  id: 'ren-1',
  organization_id: 'org-1',
  reference: 'RNT-0001',
  status: 'active',
  starts_at: '2026-12-01T08:00:00Z',
  ends_at: '2026-12-05T08:00:00Z',
  picked_up_at: '2026-12-01T08:15:00Z',
  returned_at: null,
  pickup_location: null,
  return_location: null,
  vehicle_id: 'veh-1',
  vehicle_plate: 'KL-01-AA-1234',
  vehicle_make: 'Toyota',
  vehicle_model: 'Camry',
  vehicle_model_year: 2024,
  customer_id: 'cus-1',
  customer_name: 'Asha Nair',
  customer_type: 'individual',
  primary_driver_id: null,
  primary_driver_name: null,
  renter_is_not_driver: false,
  driver_count: 1,
  currency: 'USD',
  total_minor: 50_000,
  amount_paid_minor: 20_000,
  balance_due_minor: 30_000,
  deposit_minor: 10_000,
  deposit_held_minor: 10_000,
  payment_status: 'partially_paid',
  extension_count: 0,
  is_overdue: false,
  contract_version: null,
  contract_status: null,
  contract_pdf_path: null,
  contract_signed_at: null,
  created_at: '2026-12-01T00:00:00Z',
}

describe('Phase 2 Compliance & Renewals', () => {
  it('merges vehicle documents and active driver licences/permits sorted by urgency', () => {
    const now = new Date('2026-12-04T12:00:00Z')
    const vehicleDocs: VehicleDocument[] = [
      {
        id: 'vd-1',
        organization_id: 'org-1',
        vehicle_id: 'veh-1',
        document_type: 'insurance',
        document_number: 'POL-99',
        issuer: 'Allianz',
        issued_on: '2025-12-01',
        expires_on: '2026-12-10',
        file_path: null,
        notes: null,
        created_by: null,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      },
      {
        id: 'vd-2',
        organization_id: 'org-1',
        vehicle_id: 'veh-1',
        document_type: 'road_tax',
        document_number: 'TAX-1',
        issuer: null,
        issued_on: null,
        expires_on: '2026-12-01',
        file_path: null,
        notes: null,
        created_by: null,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      },
    ]

    const drivers: Driver[] = [
      {
        id: 'drv-1',
        organization_id: 'org-1',
        full_name: 'Ravi Kumar',
        phone: '+919888888888',
        email: null,
        driver_type: 'chauffeur',
        status: 'active',
        default_vehicle_id: null,
        license_number: 'DL-44',
        license_class: 'LMV',
        license_country: 'IN',
        license_issued_on: '2022-06-01',
        license_expires_on: '2027-06-01',
        commercial_permit_number: 'CP-10',
        commercial_permit_expires_on: null,
        daily_allowance_minor: 2000,
        currency: 'USD',
        notes: null,
        archived_at: null,
        created_by: null,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      },
      {
        id: 'drv-archived',
        organization_id: 'org-1',
        full_name: 'Former Driver',
        phone: null,
        email: null,
        driver_type: 'freelance',
        status: 'off_duty',
        default_vehicle_id: null,
        license_number: 'DL-OLD',
        license_class: null,
        license_country: null,
        license_issued_on: null,
        license_expires_on: '2025-01-01',
        commercial_permit_number: null,
        commercial_permit_expires_on: null,
        daily_allowance_minor: 0,
        currency: 'USD',
        notes: null,
        archived_at: '2026-11-01T00:00:00Z',
        created_by: null,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-11-01T00:00:00Z',
      },
    ]

    const items = buildUnifiedComplianceItems({
      vehicleDocuments: vehicleDocs,
      vehicles: [
        { id: 'veh-1', make: 'Toyota', model: 'Camry', registration_plate: 'KL-01-AA-1234' },
      ],
      drivers,
      timeZone: 'UTC',
      leadDays: 30,
      now,
    })

    // Excludes archived driver, keeps 2 vehicle docs + 1 driver licence + 1 commercial permit
    expect(items).toHaveLength(4)
    expect(items[0]?.state).toBe('expired')
    expect(items[0]?.documentLabel).toBe('Road tax')
    expect(complianceLabel(items[0]!)).toBe('Expired 3d ago')

    expect(items[1]?.state).toBe('due-soon')
    expect(items[1]?.documentLabel).toBe('Insurance')
    expect(items[2]?.state).toBe('unrecorded')
    expect(items[3]?.state).toBe('valid')
    expect(complianceLabel(items[3]!)).toMatch(/^Valid · till [A-Z][a-z]{2} \d{4}$/)
  })
})

describe('Phase 2 Tolls & Traffic Fines', () => {
  it('auto-matches non-draft/non-cancelled rentals covering the occurrence timestamp', () => {
    const cancelled: RentalBoardEntry = {
      ...BASE_RENTAL,
      id: 'ren-cancelled',
      reference: 'RNT-CANC',
      status: 'cancelled',
    }
    const draft: RentalBoardEntry = {
      ...BASE_RENTAL,
      id: 'ren-draft',
      reference: 'RNT-DRFT',
      status: 'draft',
    }

    const match = findMatchingRentalForTimestamp(
      [cancelled, draft, BASE_RENTAL],
      'veh-1',
      '2026-12-03T15:20:00Z',
    )
    expect(match?.id).toBe('ren-1')

    expect(
      findMatchingRentalForTimestamp([BASE_RENTAL], 'veh-1', '2026-12-06T00:00:00Z'),
    ).toBeNull()
    expect(
      findMatchingRentalForTimestamp([BASE_RENTAL], 'veh-other', '2026-12-03T15:20:00Z'),
    ).toBeNull()
  })

  it('falls back to same-day rentals and returns none when nobody rented the vehicle that day', () => {
    const afternoonPickup: RentalBoardEntry = {
      ...BASE_RENTAL,
      id: 'ren-same-day',
      reference: 'RNT-0002',
      starts_at: '2026-12-10T14:00:00Z',
      ends_at: '2026-12-12T10:00:00Z',
      picked_up_at: '2026-12-10T14:00:00Z',
      returned_at: null,
    }

    const sameDay = findRentalMatchesForToll(
      [afternoonPickup],
      'veh-1',
      '2026-12-10T09:00:00Z',
      'UTC',
    )
    expect(sameDay.kind).toBe('same_day')
    expect(sameDay.rental?.id).toBe('ren-same-day')

    const noRecord = findRentalMatchesForToll(
      [afternoonPickup],
      'veh-1',
      '2026-12-15T12:00:00Z',
      'UTC',
    )
    expect(noRecord.kind).toBe('none')
    expect(noRecord.rental).toBeNull()
  })

  it('attributes tolls accurately across mid-rental replacement vehicle segments', () => {
    const swappedRental: RentalBoardEntry = {
      ...BASE_RENTAL,
      id: 'ren-swap',
      vehicle_id: 'veh-2', // currently on replacement car
    }
    const assignments: RentalVehicleAssignment[] = [
      {
        id: 'leg-1',
        organization_id: 'org-1',
        rental_id: 'ren-swap',
        vehicle_id: 'veh-1',
        sequence_no: 1,
        started_at: '2026-12-01T08:15:00Z',
        ended_at: '2026-12-03T12:00:00Z',
        odometer_out: 10000,
        odometer_in: 10400,
        fuel_out: 100,
        fuel_in: 75,
        swap_reason: 'maintenance',
        notes: null,
        created_by: null,
        created_at: '2026-12-01T08:15:00Z',
      },
      {
        id: 'leg-2',
        organization_id: 'org-1',
        rental_id: 'ren-swap',
        vehicle_id: 'veh-2',
        sequence_no: 2,
        started_at: '2026-12-03T12:00:00Z',
        ended_at: null,
        odometer_out: 22000,
        odometer_in: null,
        fuel_out: 100,
        fuel_in: null,
        swap_reason: 'maintenance',
        notes: null,
        created_by: null,
        created_at: '2026-12-03T12:00:00Z',
      },
    ]

    // Fine on original car BEFORE swap -> matches ren-swap.
    expect(
      findMatchingRentalForTimestamp([swappedRental], 'veh-1', '2026-12-02T10:00:00Z', assignments)
        ?.id,
    ).toBe('ren-swap')
    // Fine on original car AFTER swap -> does NOT match ren-swap.
    expect(
      findMatchingRentalForTimestamp([swappedRental], 'veh-1', '2026-12-04T10:00:00Z', assignments),
    ).toBeNull()
    // Fine on replacement car AFTER swap -> matches ren-swap.
    expect(
      findMatchingRentalForTimestamp([swappedRental], 'veh-2', '2026-12-04T10:00:00Z', assignments)
        ?.id,
    ).toBe('ren-swap')
  })
})

describe('Phase 2 Invoices & Credit Notes', () => {
  it('computes integer tax and totals from basis points', () => {
    expect(computeInvoiceTaxAndTotal(100_00, 1800)).toEqual({
      taxMinor: 18_00,
      totalMinor: 118_00,
    })
    expect(computeInvoiceTaxAndTotal(33_33, 500)).toEqual({
      taxMinor: 1_67,
      totalMinor: 35_00,
    })
  })

  it('suggests the next sequential invoice or credit note number per prefix', () => {
    const existing: InvoiceRecord[] = [
      {
        id: 'inv-1',
        organization_id: 'org-1',
        rental_id: null,
        customer_id: 'cus-1',
        document_type: 'tax_invoice',
        invoice_number: 'INV-0004',
        status: 'issued',
        currency: 'USD',
        issued_on: '2026-12-01',
        due_on: '2026-12-15',
        subtotal_minor: 10000,
        tax_rate_bps: 0,
        tax_minor: 0,
        total_minor: 10000,
        tax_label: null,
        line_summary: 'Rental',
        notes: null,
        voided_at: null,
        rental_line_item_id: null,
        created_by: null,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      },
      {
        id: 'cn-1',
        organization_id: 'org-1',
        rental_id: null,
        customer_id: 'cus-1',
        document_type: 'credit_note',
        invoice_number: 'CN-0002',
        status: 'issued',
        currency: 'USD',
        issued_on: '2026-12-02',
        due_on: null,
        subtotal_minor: 2000,
        tax_rate_bps: 0,
        tax_minor: 0,
        total_minor: 2000,
        tax_label: null,
        line_summary: 'Adjustment',
        notes: null,
        voided_at: null,
        rental_line_item_id: null,
        created_by: null,
        created_at: '2026-12-02T00:00:00Z',
        updated_at: '2026-12-02T00:00:00Z',
      },
    ]

    expect(suggestNextInvoiceNumber(existing, 'tax_invoice')).toBe('INV-0005')
    expect(suggestNextInvoiceNumber(existing, 'credit_note')).toBe('CN-0003')
    expect(suggestNextInvoiceNumber([], 'tax_invoice')).toBe('INV-0001')

    expect(
      suggestNextInvoiceNumber([], 'tax_invoice', {
        invoicePrefix: 'KC',
        startingNumber: 50,
        includeYear: true,
        year: 2026,
      }),
    ).toBe('KC-2026-0050')

    expect(
      suggestNextInvoiceNumber(
        [
          {
            ...existing[0]!,
            invoice_number: 'KC-2026-0052',
          },
        ],
        'tax_invoice',
        {
          invoicePrefix: 'KC',
          startingNumber: 50,
          includeYear: true,
          year: 2026,
        },
      ),
    ).toBe('KC-2026-0053')

    expect(
      suggestNextInvoiceNumber([], 'credit_note', {
        creditNotePrefix: 'CR',
        startingNumber: 100,
      }),
    ).toBe('CR-0100')
  })
})
