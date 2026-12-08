import { describe, expect, it } from 'vitest'

import { driverLicenseBadge } from '@/features/drivers/domain'
import { resolveExpenseCategoryId } from '@/features/expenses/allocation'

import {
  apBillDueTiming,
  arAgingBucket,
  arDaysPastDue,
  depositEscrowState,
  reconcileInvoiceWithRental,
  sumByCurrency,
  unappliedCreditsByRentalMap,
} from './domain'

describe('driver compliance', () => {
  it('flags expired, expiring soon, valid, and unrecorded licences accurately', () => {
    const now = new Date('2026-12-05T10:00:00Z')

    expect(driverLicenseBadge({ license_expires_on: '2026-12-01' }, 'UTC', now).state).toBe(
      'expired',
    )
    expect(driverLicenseBadge({ license_expires_on: '2026-12-20' }, 'UTC', now).state).toBe(
      'due-soon',
    )
    expect(driverLicenseBadge({ license_expires_on: '2027-06-01' }, 'UTC', now).state).toBe('valid')
    expect(driverLicenseBadge({ license_expires_on: null }, 'UTC', now).state).toBe('unrecorded')
  })
})

describe('accounts receivable aging', () => {
  it('classifies open contracts into current, 1–30d, 31–60d, and 60+d buckets', () => {
    const now = new Date('2026-12-05T10:00:00Z')

    expect(arDaysPastDue({ ends_at: '2026-12-07T10:00:00Z', status: 'active' }, now)).toBe(0)
    expect(arAgingBucket({ ends_at: '2026-12-07T10:00:00Z', status: 'active' }, now)).toBe(
      'current',
    )
    expect(arAgingBucket({ ends_at: '2026-11-20T10:00:00Z', status: 'completed' }, now)).toBe(
      '1_30',
    )
    expect(arAgingBucket({ ends_at: '2026-10-20T10:00:00Z', status: 'completed' }, now)).toBe(
      '31_60',
    )
    expect(arAgingBucket({ ends_at: '2026-09-15T10:00:00Z', status: 'completed' }, now)).toBe(
      '61_plus',
    )
  })
})

describe('security deposit escrow states', () => {
  it('separates pending refunds on closed contracts from active escrow and shortfalls', () => {
    expect(
      depositEscrowState({ status: 'completed', deposit_minor: 50000, deposit_held_minor: 50000 }),
    ).toBe('needs_refund')
    expect(
      depositEscrowState({ status: 'completed', deposit_minor: 50000, deposit_held_minor: 0 }),
    ).toBe('settled')
    expect(
      depositEscrowState({ status: 'active', deposit_minor: 50000, deposit_held_minor: 20000 }),
    ).toBe('awaiting_collection')
    expect(
      depositEscrowState({ status: 'active', deposit_minor: 50000, deposit_held_minor: 50000 }),
    ).toBe('held')
    // A returned vehicle still status = 'active' must immediately surface for refund.
    expect(
      depositEscrowState({
        status: 'active',
        returned_at: '2026-12-05T09:00:00Z',
        deposit_minor: 50000,
        deposit_held_minor: 50000,
      }),
    ).toBe('needs_refund')
    expect(
      depositEscrowState({
        status: 'active',
        returned_at: '2026-12-05T09:00:00Z',
        deposit_minor: 50000,
        deposit_held_minor: 0,
      }),
    ).toBe('settled')
  })
})

describe('invoice and credit note reconciliation', () => {
  it('reconciles live rental payments, contract drift, and unapplied credit notes', () => {
    const creditMap = unappliedCreditsByRentalMap([
      {
        rental_id: 'rnt-2',
        document_type: 'credit_note',
        status: 'issued',
        total_minor: 20_000,
        rental_line_item_id: null,
      },
      {
        // Already posted onto rental_line_items — must not reduce live balance twice.
        rental_id: 'rnt-2',
        document_type: 'credit_note',
        status: 'issued',
        total_minor: 10_000,
        rental_line_item_id: 'line-1',
      },
      {
        rental_id: 'rnt-2',
        document_type: 'credit_note',
        status: 'voided',
        total_minor: 50_000,
        rental_line_item_id: null,
      },
    ])

    expect(creditMap.get('rnt-2')).toBe(20_000)

    const settled = reconcileInvoiceWithRental(
      { document_type: 'tax_invoice', status: 'issued', total_minor: 250_000, rental_id: 'rnt-1' },
      { total_minor: 250_000, amount_paid_minor: 250_000, balance_due_minor: 0 },
    )
    expect(settled.liveDueMinor).toBe(0)
    expect(settled.livePaidMinor).toBe(250_000)
    expect(settled.settledOnContract).toBe(true)
    expect(settled.hasContractDrift).toBe(false)

    const drifted = reconcileInvoiceWithRental(
      { document_type: 'tax_invoice', status: 'issued', total_minor: 341_460, rental_id: 'rnt-2' },
      { total_minor: 356_460, amount_paid_minor: 200_000, balance_due_minor: 156_460 },
      creditMap.get('rnt-2') ?? 0,
    )
    expect(drifted.hasContractDrift).toBe(true)
    expect(drifted.contractDriftMinor).toBe(15_000)
    expect(drifted.livePaidMinor).toBe(200_000)
    expect(drifted.liveDueMinor).toBe(121_460)

    const paidMismatch = reconcileInvoiceWithRental(
      { document_type: 'tax_invoice', status: 'paid', total_minor: 100_000, rental_id: 'rnt-3' },
      { total_minor: 100_000, amount_paid_minor: 40_000, balance_due_minor: 60_000 },
    )
    expect(paidMismatch.paidMismatchOnContract).toBe(true)
    expect(paidMismatch.livePaidMinor).toBe(40_000)
    expect(paidMismatch.liveDueMinor).toBe(60_000)
  })
})

describe('expense category auto-resolution', () => {
  it('prefers non-archived matching system keys and falls back to other', () => {
    const categories = [
      { id: 'c-repair-old', system_key: 'repair', archived_at: '2026-01-01T00:00:00Z' },
      { id: 'c-maint', system_key: 'maintenance', archived_at: null },
      { id: 'c-other', system_key: 'other', archived_at: null },
    ]
    expect(resolveExpenseCategoryId(categories, ['repair', 'maintenance'])).toBe('c-maint')
    expect(resolveExpenseCategoryId(categories, ['tolls'])).toBe('c-other')
  })
})

describe('accounts payable due timing and multi-currency sums', () => {
  it('classifies unpaid bills by due date and groups sums by currency without mixing', () => {
    const now = new Date('2026-12-05T10:00:00Z')

    expect(apBillDueTiming({ due_on: '2026-12-01', status: 'unpaid' }, 'UTC', now).isOverdue).toBe(
      true,
    )
    expect(
      apBillDueTiming({ due_on: '2026-12-08', status: 'partially_paid' }, 'UTC', now).isDueSoon,
    ).toBe(true)
    expect(apBillDueTiming({ due_on: '2026-12-01', status: 'paid' }, 'UTC', now).label).toBe(
      'Settled',
    )

    const sums = sumByCurrency(
      [
        { currency: 'INR', amount: 15000 },
        { currency: 'INR', amount: 25000 },
        { currency: 'USD', amount: 5000 },
      ],
      (r) => r.amount,
    )
    expect(sums.get('INR')).toBe(40000)
    expect(sums.get('USD')).toBe(5000)
  })
})
