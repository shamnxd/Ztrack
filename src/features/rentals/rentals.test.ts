import { describe, expect, it } from 'vitest'

import { RENTAL_DESK_VIEWS, deriveAgreementStatus, deskViewFilter, isRentalDeskView } from './api'
import {
  computeCommissionBreakdown,
  computeUpdatedCommissionForDays,
  emptyCommissionDraft,
} from './commission'
import { actionState, canTransition, isTerminal, primaryAction } from './lifecycle'
import type { RentalSnapshot } from './lifecycle'
import {
  baseRentalLine,
  billableDays,
  calculateDefaultAllowedKm,
  calculateExcessMileage,
  calculateMonthlyHireMinor,
  describeDayRounding,
  driverChargeLine,
  formatGracePeriod,
  formatTaxRate,
  lateReturnBillableDays,
  monthlyRentalLine,
  parseTaxRatePercent,
  quoteFromLines,
  suggestDefaultRatePlan,
} from './pricing'
import type { QuoteLine } from './pricing'
import { buildRentalSchema, handoverSchema } from './schemas'

/**
 * The rental rules that live in the interface.
 *
 * Each of these has a twin in the database. The point of testing both is that
 * the two agree — a quote that disagrees with what the contract will say is
 * worse than no quote at all.
 */

const at = (iso: string) => new Date(iso)

describe('billable days', () => {
  it('charges a full day for a few hours', () => {
    expect(billableDays(at('2028-06-01T09:00:00Z'), at('2028-06-01T13:00:00Z'))).toBe(1)
  })

  it('charges one day for exactly twenty-four hours', () => {
    expect(billableDays(at('2028-06-01T09:00:00Z'), at('2028-06-02T09:00:00Z'))).toBe(1)
  })

  it('charges the started day', () => {
    expect(billableDays(at('2028-06-01T09:00:00Z'), at('2028-06-02T09:01:00Z'))).toBe(2)
  })

  it('counts a week as seven', () => {
    expect(billableDays(at('2028-06-01T09:00:00Z'), at('2028-06-08T09:00:00Z'))).toBe(7)
  })

  it('is unmoved by a daylight-saving change inside the hire', () => {
    // Europe/Paris springs forward at 02:00 on 2028-03-26. These two instants
    // are 47 hours apart however the local clock behaved in between.
    const before = at('2028-03-25T09:00:00Z')
    const after = at('2028-03-27T08:00:00Z')
    expect(billableDays(before, after)).toBe(2)
  })

  it('never returns zero for a mistyped period', () => {
    expect(billableDays(at('2028-06-02T09:00:00Z'), at('2028-06-01T09:00:00Z'))).toBe(1)
  })

  it('explains how it reached the number', () => {
    const text = describeDayRounding(at('2028-06-01T18:00:00Z'), at('2028-06-03T10:00:00Z'))
    expect(text).toContain('2 days')
    expect(text).toContain('started day')
  })

  it('applies return grace period so return within 4 hours avoids charging the next day, and exceeding it charges +1 day', () => {
    const start = at('2028-06-01T10:00:00Z')
    const agreedReturn = at('2028-06-02T10:00:00Z')
    const withinGrace = at('2028-06-02T14:00:00Z')
    const pastGrace = at('2028-06-02T14:01:00Z')

    expect(billableDays(start, withinGrace, 240)).toBe(1)
    expect(billableDays(start, pastGrace, 240)).toBe(2)

    expect(lateReturnBillableDays(agreedReturn, withinGrace, 240)).toBe(0)
    expect(lateReturnBillableDays(agreedReturn, pastGrace, 240)).toBe(1)
    expect(lateReturnBillableDays(agreedReturn, at('2028-06-03T14:01:00Z'), 240)).toBe(2)

    expect(formatGracePeriod(240)).toBe('4 hours')
    expect(formatGracePeriod(90)).toBe('1 hr 30 min')
    expect(describeDayRounding(start, withinGrace, 240)).toContain('4 hours grace period applied')
  })
})

describe('quotes', () => {
  const line = (over: Partial<QuoteLine> = {}): QuoteLine => ({
    kind: 'other',
    description: 'Line',
    quantity: 1,
    unitAmountMinor: 0,
    amountMinor: 0,
    isTaxable: true,
    ...over,
  })

  it('separates the hire from the extras', () => {
    const quote = quoteFromLines(
      [
        baseRentalLine(3, 5000),
        line({ kind: 'child_seat', amountMinor: 3000 }),
        line({ kind: 'delivery', amountMinor: 2000 }),
      ],
      'EUR',
      0,
    )

    expect(quote.subtotalMinor).toBe(15000)
    expect(quote.extrasMinor).toBe(5000)
    expect(quote.totalMinor).toBe(20000)
  })

  it('treats a discount as a negative line and reports it positively', () => {
    const quote = quoteFromLines(
      [baseRentalLine(2, 5000), line({ kind: 'discount', amountMinor: -1500 })],
      'EUR',
      0,
    )

    expect(quote.discountMinor).toBe(1500)
    expect(quote.totalMinor).toBe(8500)
  })

  it('taxes the charges net of a taxable discount', () => {
    const quote = quoteFromLines(
      [
        baseRentalLine(3, 5000),
        line({ kind: 'child_seat', amountMinor: 3000 }),
        line({ kind: 'discount', amountMinor: -1800 }),
      ],
      'EUR',
      2000,
    )

    // 20% of (15000 + 3000 - 1800)
    expect(quote.taxMinor).toBe(3240)
    expect(quote.totalMinor).toBe(15000 + 3000 - 1800 + 3240)
  })

  it('leaves an exempt line out of the tax base', () => {
    const quote = quoteFromLines(
      [baseRentalLine(2, 5000), line({ kind: 'other', amountMinor: 5000, isTaxable: false })],
      'EUR',
      2000,
    )

    expect(quote.taxableMinor).toBe(10000)
    expect(quote.taxMinor).toBe(2000)
    expect(quote.totalMinor).toBe(17000)
  })

  it('rounds tax half-up on the minor unit', () => {
    // 7% of 7.15 is 0.5005 — half a cent up, matching Postgres round().
    const quote = quoteFromLines([baseRentalLine(1, 715)], 'EUR', 700)
    expect(quote.taxMinor).toBe(50)
  })

  it('names the days in the line it writes', () => {
    expect(baseRentalLine(1, 5000).description).toBe('1 day of hire')
    expect(baseRentalLine(4, 5000).description).toBe('4 days of hire')
    expect(baseRentalLine(4, 5000).amountMinor).toBe(20000)
  })

  it('has nothing to charge for an empty contract', () => {
    const quote = quoteFromLines([], 'EUR', 2000)
    expect(quote.totalMinor).toBe(0)
    expect(quote.taxMinor).toBe(0)
  })

  it('calculates assigned driver daily charge across billable days', () => {
    const lineItem = driverChargeLine(3, 50000, 'Rajesh Kumar')
    expect(lineItem.kind).toBe('driver_charge')
    expect(lineItem.quantity).toBe(3)
    expect(lineItem.unitAmountMinor).toBe(50000)
    expect(lineItem.amountMinor).toBe(150000)

    const quote = quoteFromLines([baseRentalLine(3, 200000), lineItem], 'INR', 0)
    expect(quote.subtotalMinor).toBe(600000)
    expect(quote.extrasMinor).toBe(150000)
    expect(quote.totalMinor).toBe(750000)
  })
})

describe('tax rates', () => {
  it('reads a rate a person typed', () => {
    expect(parseTaxRatePercent('20')).toBe(2000)
    expect(parseTaxRatePercent('20%')).toBe(2000)
    expect(parseTaxRatePercent('7,5')).toBe(750)
    expect(parseTaxRatePercent('')).toBe(0)
  })

  it('refuses a rate that cannot be one', () => {
    expect(parseTaxRatePercent('abc')).toBeNull()
    expect(parseTaxRatePercent('-5')).toBeNull()
  })

  it('writes a rate back the way it was typed', () => {
    expect(formatTaxRate(2000)).toBe('20%')
    expect(formatTaxRate(750)).toBe('7.50%')
    expect(formatTaxRate(0)).toBe('0%')
  })
})

describe('the lifecycle', () => {
  const rental = (over: Partial<RentalSnapshot> = {}): RentalSnapshot => ({
    status: 'draft',
    hasPrimaryDriver: true,
    returnedAt: null,
    depositHeldMinor: 0,
    balanceDueMinor: 0,
    ...over,
  })

  it('matches the transitions the database allows', () => {
    expect(canTransition('draft', 'reserved')).toBe(true)
    expect(canTransition('draft', 'cancelled')).toBe(true)
    expect(canTransition('reserved', 'active')).toBe(true)
    expect(canTransition('reserved', 'cancelled')).toBe(true)
    expect(canTransition('active', 'completed')).toBe(true)
  })

  it('refuses the transitions the database refuses', () => {
    expect(canTransition('draft', 'active')).toBe(false)
    expect(canTransition('draft', 'completed')).toBe(false)
    expect(canTransition('reserved', 'completed')).toBe(false)
    expect(canTransition('active', 'cancelled')).toBe(false)
    expect(canTransition('active', 'reserved')).toBe(false)
    expect(canTransition('completed', 'active')).toBe(false)
    expect(canTransition('cancelled', 'reserved')).toBe(false)
  })

  it('knows which states are the end of the line', () => {
    expect(isTerminal('completed')).toBe(true)
    expect(isTerminal('cancelled')).toBe(true)
    expect(isTerminal('active')).toBe(false)
  })

  it('will not offer to confirm a draft with no driver named', () => {
    const state = actionState('confirm', rental({ hasPrimaryDriver: false }))
    expect(state.available).toBe(false)
    expect(state.reason).toMatch(/primary driver/i)
  })

  it('will not offer to cancel a rental that is out with a customer', () => {
    const state = actionState('cancel', rental({ status: 'active' }))
    expect(state.available).toBe(false)
    expect(state.reason).toMatch(/record the return/i)
  })

  it('will not offer to complete before the return is recorded', () => {
    expect(actionState('complete', rental({ status: 'active' })).available).toBe(false)
    expect(
      actionState('complete', rental({ status: 'active', returnedAt: '2028-06-02T10:00:00Z' }))
        .available,
    ).toBe(true)
  })

  it('will not offer to complete while a deposit is held', () => {
    const state = actionState(
      'complete',
      rental({ status: 'active', returnedAt: '2028-06-02T10:00:00Z', depositHeldMinor: 20000 }),
    )
    expect(state.available).toBe(false)
    expect(state.reason).toMatch(/deposit/i)
  })

  it('will not offer to change the vehicle once it has been collected', () => {
    expect(actionState('substitute-vehicle', rental({ status: 'reserved' })).available).toBe(true)
    expect(actionState('substitute-vehicle', rental({ status: 'active' })).available).toBe(false)
  })

  it('only offers a deposit refund when one is held', () => {
    expect(actionState('refund-deposit', rental()).available).toBe(false)
    expect(actionState('refund-deposit', rental({ depositHeldMinor: 1 })).available).toBe(true)
  })

  it('suggests the next thing the desk would do', () => {
    expect(primaryAction(rental())).toBe('confirm')
    expect(primaryAction(rental({ status: 'reserved' }))).toBe('check-out')
    expect(primaryAction(rental({ status: 'active' }))).toBe('check-in')
    expect(primaryAction(rental({ status: 'active', returnedAt: '2028-06-02T10:00:00Z' }))).toBe(
      'complete',
    )
    expect(primaryAction(rental({ status: 'completed' }))).toBeNull()
  })
})

describe('the rental form', () => {
  const schema = buildRentalSchema('EUR')

  const values = {
    vehicleId: 'v1',
    customerId: 'c1',
    primaryDriverId: 'c1',
    additionalDriverIds: [] as string[],
    startsAt: '2028-06-01T09:00',
    endsAt: '2028-06-04T09:00',
    pickupLocation: 'Airport',
    returnLocation: '',
    dailyRate: '50',
    deposit: '300',
    taxRateBps: 2000,
    taxLabel: 'VAT',
    notes: '',
  }

  it('accepts a complete booking and converts the money', () => {
    const result = schema.safeParse(values)
    expect(result.success).toBe(true)
    if (result.success) {
      expect(result.data.dailyRate).toBe(5000)
      expect(result.data.deposit).toBe(30000)
      expect(result.data.returnLocation).toBeNull()
    }
  })

  it('refuses a return before the collection', () => {
    const result = schema.safeParse({ ...values, endsAt: '2028-05-30T09:00' })
    expect(result.success).toBe(false)
    if (!result.success) {
      expect(result.error.issues[0]?.message).toMatch(/after the collection/i)
    }
  })

  it('refuses the same person as primary and additional driver', () => {
    const result = schema.safeParse({ ...values, additionalDriverIds: ['c1'] })
    expect(result.success).toBe(false)
  })

  it('refuses a driver listed twice', () => {
    const result = schema.safeParse({ ...values, additionalDriverIds: ['c2', 'c2'] })
    expect(result.success).toBe(false)
  })
})

describe('the handover form', () => {
  it('reads an odometer written with separators', () => {
    const result = handoverSchema.safeParse({
      odometer: '41 250',
      fuelPercent: '80',
      notes: '',
      at: '2028-06-01T09:00',
    })
    expect(result.success).toBe(true)
    if (result.success) expect(result.data.odometer).toBe(41250)
  })

  it('refuses fuel outside a percentage', () => {
    const result = handoverSchema.safeParse({
      odometer: '100',
      fuelPercent: '140',
      notes: '',
      at: '2028-06-01T09:00',
    })
    expect(result.success).toBe(false)
  })

  it('accepts a blank fuel reading', () => {
    const result = handoverSchema.safeParse({
      odometer: '100',
      fuelPercent: '',
      notes: '',
      at: '2028-06-01T09:00',
    })
    expect(result.success).toBe(true)
    if (result.success) expect(result.data.fuelPercent).toBeNull()
  })
})

/**
 * The desk views.
 *
 * Each one is a count on a tile and a list behind that tile, and the two were
 * once written separately: the count bounded the pick-up or return instant
 * inside the agency's day while the list asked for any contract overlapping it,
 * so "Due back today: 1" opened a page of every contract currently out. These
 * assertions pin the predicate itself, because that is the thing both consumers
 * now read.
 */
describe('desk views', () => {
  const day = { start: '2028-06-01T00:00:00.000Z', end: '2028-06-02T00:00:00.000Z' }

  it('counts a collection by when it starts, not by what it overlaps', () => {
    expect(deskViewFilter('collecting', day)).toEqual({
      statuses: ['reserved'],
      startsFrom: day.start,
      startsBefore: day.end,
    })
  })

  it('counts a return by when it ends, not by what it overlaps', () => {
    // The bug this replaces: a contract that started last week and ends next
    // week overlaps today and was listed under "due back today".
    expect(deskViewFilter('returning', day)).toEqual({
      statuses: ['active'],
      endsFrom: day.start,
      endsBefore: day.end,
    })
  })

  it('leaves overdue to the database, adding no status of its own', () => {
    expect(deskViewFilter('overdue', day)).toEqual({ overdueOnly: true })
  })

  it('owes money only where the money is owed on a real commitment', () => {
    // Drafts and cancellations can carry a balance and were being listed under
    // a count that had excluded them.
    expect(deskViewFilter('outstanding', day)).toEqual({
      statuses: ['reserved', 'active', 'completed'],
      outstandingOnly: true,
    })
    expect(deskViewFilter('outstanding', day).statuses).not.toContain('draft')
    expect(deskViewFilter('outstanding', day).statuses).not.toContain('cancelled')
  })

  it('names every view it claims to have', () => {
    expect(RENTAL_DESK_VIEWS.every(isRentalDeskView)).toBe(true)
    expect(isRentalDeskView('everything')).toBe(false)
    // A view with no definition would return undefined and filter nothing,
    // which is the one failure that would silently show the whole board.
    for (const view of RENTAL_DESK_VIEWS) {
      expect(Object.keys(deskViewFilter(view, day)).length).toBeGreaterThan(0)
    }
  })
})

describe('rental rate plan, allowed KM & excess mileage', () => {
  it('computes 200 KM/day for daily and weekly rentals and pro-rated 4000/30 for monthly', () => {
    expect(calculateDefaultAllowedKm('daily', 1)).toBe(200)
    expect(calculateDefaultAllowedKm('daily', 3)).toBe(600)
    expect(calculateDefaultAllowedKm('weekly', 7)).toBe(1400)
    expect(calculateDefaultAllowedKm('weekly', 10)).toBe(2000)
    expect(calculateDefaultAllowedKm('monthly', 30)).toBe(4000)
    expect(calculateDefaultAllowedKm('monthly', 40)).toBe(5333)
    expect(suggestDefaultRatePlan(1)).toBe('daily')
    expect(suggestDefaultRatePlan(7)).toBe('weekly')
    expect(suggestDefaultRatePlan(30)).toBe('monthly')
  })

  it('computes excess KM and OMR 0.050/km charge cleanly', () => {
    expect(calculateExcessMileage(1200, 1400, 50)).toEqual({
      drivenKm: 1200,
      allowedKm: 1400,
      excessKm: 0,
      chargeMinor: 0,
    })
    expect(calculateExcessMileage(1650, 1400, 50)).toEqual({
      drivenKm: 1650,
      allowedKm: 1400,
      excessKm: 250,
      chargeMinor: 12500, // 12.500 OMR
    })
  })

  it('only offers swap-vehicle while active and not yet returned', () => {
    const base: RentalSnapshot = {
      status: 'reserved',
      hasPrimaryDriver: true,
      returnedAt: null,
      depositHeldMinor: 0,
      balanceDueMinor: 0,
    }
    expect(actionState('swap-vehicle', base).available).toBe(false)
    expect(actionState('swap-vehicle', { ...base, status: 'active' }).available).toBe(true)
    expect(
      actionState('swap-vehicle', {
        ...base,
        status: 'active',
        returnedAt: '2028-06-02T10:00:00Z',
      }).available,
    ).toBe(false)
  })

  it('recalculates per-day and per-month commissions when rental days change while preserving flat commissions', () => {
    expect(computeUpdatedCommissionForDays('per_day', 1000, 2000, 4)).toBe(4000)
    expect(computeUpdatedCommissionForDays('per_month', 10000, 10000, 30, 30)).toBe(10000)
    expect(computeUpdatedCommissionForDays('per_month', 10000, 10000, 45, 30)).toBe(15000)
    expect(computeUpdatedCommissionForDays('flat', 2500, 2500, 4)).toBe(2500)
    expect(computeUpdatedCommissionForDays(null, 0, 0, 4)).toBe(0)

    const monthlyBreakdown = computeCommissionBreakdown(
      { ...emptyCommissionDraft('per_month'), amountInput: '10' },
      30,
      'OMR',
      140_000,
      30,
    )
    expect(monthlyBreakdown.rateMinor).toBe(10_000)
    expect(monthlyBreakdown.totalCommissionMinor).toBe(10_000)
    expect(monthlyBreakdown.netAgencyMinor).toBe(130_000)
  })

  it('prices monthly rentals cleanly from monthly rate without daily rounding error', () => {
    // 140.000 OMR/month for 30 days = exact 140.000 OMR (never 4.6665 * 30).
    expect(calculateMonthlyHireMinor(30, 140_000, 30)).toBe(140_000)
    expect(calculateMonthlyHireMinor(45, 140_000, 30)).toBe(210_000)

    const line = monthlyRentalLine(30, 140_000, 30)
    expect(line).toMatchObject({
      kind: 'base_rental',
      description: '1 month of hire',
      quantity: 1,
      unitAmountMinor: 140_000,
      amountMinor: 140_000,
    })
  })

  it('allows reopening only completed agreements and derives open/closed/cancelled statuses', () => {
    const snap = (status: RentalSnapshot['status']): RentalSnapshot => ({
      status,
      hasPrimaryDriver: true,
      returnedAt: status === 'completed' ? '2028-06-02T10:00:00Z' : null,
      depositHeldMinor: 0,
      balanceDueMinor: 0,
    })

    expect(actionState('reopen', snap('completed')).available).toBe(true)
    expect(actionState('reopen', snap('active')).available).toBe(false)
    expect(actionState('reopen', snap('reserved')).available).toBe(false)
    expect(actionState('reopen', snap('cancelled')).available).toBe(false)

    expect(deriveAgreementStatus('signed', 'active')).toBe('open')
    expect(deriveAgreementStatus('issued', 'reserved')).toBe('open')
    expect(deriveAgreementStatus('issued', 'draft')).toBe('open')
    expect(deriveAgreementStatus('signed', 'completed')).toBe('closed')
    expect(deriveAgreementStatus('issued', 'completed')).toBe('closed')
    expect(deriveAgreementStatus('signed', 'cancelled')).toBe('cancelled')
    expect(deriveAgreementStatus('voided', 'active')).toBe('cancelled')
    expect(deriveAgreementStatus('voided', 'completed')).toBe('cancelled')
  })
})
