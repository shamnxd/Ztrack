import { describe, expect, it } from 'vitest'

import { driverLicenseBadge } from '@/features/drivers/domain'

import {
  apBillDueTiming,
  arAgingBucket,
  arDaysPastDue,
  depositEscrowState,
  sumByCurrency,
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
