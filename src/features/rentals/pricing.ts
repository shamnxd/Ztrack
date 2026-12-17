import { assertSafeMinor } from '@/lib/money/money'
import type {
  OrganizationSettings,
  RentalChargeKind,
  RentalLineItem,
  RentalRatePlan,
} from '@/types/database'

/**
 * Rental pricing.
 *
 * Everything here mirrors what the database does, so the desk sees the same
 * numbers before saving that the contract will carry afterwards. The database
 * remains the authority: `app.recalculate_rental_totals()` recomputes on every
 * line-item change, and these functions exist so the quote on screen is not a
 * guess.
 */

// -----------------------------------------------------------------------------
// Days
// -----------------------------------------------------------------------------

const MS_PER_DAY = 24 * 60 * 60 * 1000
const MS_PER_MINUTE = 60 * 1000
export const MAX_RETURN_GRACE_MINUTES = 1440

/**
 * Clamp/normalize an optional grace period into [0, 1440] integer minutes.
 */
export function normalizeGraceMinutes(graceMinutes?: number | null): number {
  if (typeof graceMinutes !== 'number' || !Number.isFinite(graceMinutes)) return 0
  return Math.min(MAX_RETURN_GRACE_MINUTES, Math.max(0, Math.round(graceMinutes)))
}

/**
 * Chargeable days for a period.
 *
 * Counted from elapsed time rather than calendar dates. A hire from Friday 18:00
 * to Sunday 10:00 is two days in every country; subtracting local dates would
 * make it two in one time zone and three in another, and would gain or lose a
 * day whenever the clocks changed mid-hire. When a return grace period is set
 * (for example, 4 hours = 240 minutes), time within that grace window does not
 * trigger the next day's rental charge; once exceeded, the next day is charged.
 *
 * This is the TypeScript twin of public.rental_billable_days(); the two are
 * asserted against each other in the test suite.
 */
export function billableDays(startsAt: Date, endsAt: Date, graceMinutes = 0): number {
  const elapsed = endsAt.getTime() - startsAt.getTime()
  if (!Number.isFinite(elapsed)) return 1
  const safeGraceMs = normalizeGraceMinutes(graceMinutes) * MS_PER_MINUTE
  return Math.max(1, Math.ceil(Math.max(0, elapsed - safeGraceMs) / MS_PER_DAY))
}

/**
 * Extra rental days to bill on late check-in after accounting for the grace
 * period. Returns 0 when returned on time or within the grace window; once the
 * grace window is exceeded, each started 24-hour block adds one extra day.
 */
export function lateReturnBillableDays(
  scheduledEnd: Date,
  actualReturn: Date,
  graceMinutes = 0,
): number {
  const lateMs = actualReturn.getTime() - scheduledEnd.getTime()
  const safeGraceMs = normalizeGraceMinutes(graceMinutes) * MS_PER_MINUTE
  if (!Number.isFinite(lateMs) || lateMs <= safeGraceMs) return 0
  return Math.max(1, Math.ceil((lateMs - safeGraceMs) / MS_PER_DAY))
}

/** Human-readable duration label for a grace period in minutes (e.g. "4 hours", "1 hr 30 min"). */
export function formatGracePeriod(graceMinutes: number): string {
  const safe = normalizeGraceMinutes(graceMinutes)
  if (safe === 0) return '0 min'
  const hours = Math.floor(safe / 60)
  const minutes = safe % 60
  if (hours > 0 && minutes === 0) {
    return `${hours} ${hours === 1 ? 'hour' : 'hours'}`
  }
  if (hours === 0) {
    return `${minutes} min`
  }
  return `${hours} hr ${minutes} min`
}

/** How the day count was reached, for the sentence shown under the quote. */
export function describeDayRounding(startsAt: Date, endsAt: Date, graceMinutes = 0): string {
  const hours = (endsAt.getTime() - startsAt.getTime()) / (60 * 60 * 1000)
  const safeGrace = normalizeGraceMinutes(graceMinutes)
  const days = billableDays(startsAt, endsAt, safeGrace)
  const rounded = Math.round(hours * 10) / 10
  const plural = days === 1 ? 'day' : 'days'
  if (safeGrace > 0) {
    return `${rounded} hours counts as ${days} ${plural} (${formatGracePeriod(safeGrace)} grace period applied).`
  }
  return `${rounded} hours counts as ${days} ${plural}. A started day is charged in full.`
}

// -----------------------------------------------------------------------------
// Line items
// -----------------------------------------------------------------------------

export const CHARGE_KIND_LABELS: Readonly<Record<RentalChargeKind, string>> = {
  base_rental: 'Rental',
  additional_driver: 'Additional driver',
  driver_charge: 'Driver charge',
  delivery: 'Delivery',
  collection: 'Collection',
  child_seat: 'Child seat',
  insurance: 'Insurance',
  cleaning: 'Cleaning',
  late_return: 'Late return',
  excess_mileage: 'Excess mileage',
  fuel: 'Fuel',
  damage: 'Damage',
  adjustment: 'Adjustment',
  discount: 'Discount',
  other: 'Other',
}

/** Kinds a person can add by hand. `base_rental` comes from the period and rate. */
export const ADDABLE_CHARGE_KINDS: readonly RentalChargeKind[] = [
  'driver_charge',
  'additional_driver',
  'delivery',
  'collection',
  'child_seat',
  'insurance',
  'cleaning',
  'late_return',
  'excess_mileage',
  'fuel',
  'damage',
  'adjustment',
  'other',
]

export interface QuoteLine {
  readonly kind: RentalChargeKind
  readonly description: string
  readonly quantity: number
  readonly unitAmountMinor: number
  /** Signed: a discount is negative, exactly as the column stores it. */
  readonly amountMinor: number
  readonly isTaxable: boolean
}

export interface Quote {
  readonly currency: string
  readonly lines: readonly QuoteLine[]
  readonly subtotalMinor: number
  readonly extrasMinor: number
  readonly discountMinor: number
  readonly taxableMinor: number
  readonly taxMinor: number
  readonly taxRateBps: number
  readonly totalMinor: number
}

/**
 * Totals for a set of lines.
 *
 * Deliberately the same arithmetic as app.recalculate_rental_totals(): base and
 * extras are separated, discounts are summed as a positive figure, and tax
 * applies to the taxable lines net of any taxable discount. Rounding is
 * half-up on the minor unit, matching Postgres `round()` on the same integers.
 */
export function quoteFromLines(
  lines: readonly QuoteLine[],
  currency: string,
  taxRateBps: number,
): Quote {
  let base = 0
  let extras = 0
  let discount = 0
  let taxable = 0

  for (const line of lines) {
    assertSafeMinor(line.amountMinor)
    if (line.amountMinor < 0) {
      discount -= line.amountMinor
    } else if (line.kind === 'base_rental') {
      base += line.amountMinor
    } else {
      extras += line.amountMinor
    }
    if (line.isTaxable) taxable += line.amountMinor
  }

  const taxMinor = Math.round((Math.max(taxable, 0) * taxRateBps) / 10000)

  return {
    currency,
    lines,
    subtotalMinor: base,
    extrasMinor: extras,
    discountMinor: discount,
    taxableMinor: Math.max(taxable, 0),
    taxMinor,
    taxRateBps,
    totalMinor: base + extras - discount + taxMinor,
  }
}

/** The opening line of a quote: so many days at the vehicle's daily rate. */
export function baseRentalLine(days: number, dailyRateMinor: number, isTaxable = true): QuoteLine {
  const plural = days === 1 ? 'day' : 'days'
  return {
    kind: 'base_rental',
    description: `${days} ${plural} of hire`,
    quantity: days,
    unitAmountMinor: dailyRateMinor,
    amountMinor: days * dailyRateMinor,
    isTaxable,
  }
}

/**
 * Exact monthly base rental calculation without daily-division rounding drift
 * (e.g. OMR 140.000/month for 30 days equals exact OMR 140.000).
 */
export function calculateMonthlyHireMinor(
  days: number,
  monthlyRateMinor: number,
  monthlyDays = DEFAULT_MILEAGE_ALLOWANCE.monthlyDays,
): number {
  const safeDays = Math.max(1, days)
  const baseDays = Math.max(1, monthlyDays)
  return Math.round((monthlyRateMinor * safeDays) / baseDays)
}

/** The opening line of a monthly-rate quote, pro-rated over the configured month length. */
export function monthlyRentalLine(
  days: number,
  monthlyRateMinor: number,
  monthlyDays = DEFAULT_MILEAGE_ALLOWANCE.monthlyDays,
  isTaxable = true,
): QuoteLine {
  const safeDays = Math.max(1, days)
  const baseDays = Math.max(1, monthlyDays)
  const monthsQty = Math.round((safeDays / baseDays) * 100) / 100
  const quantity = monthsQty > 0 ? monthsQty : 0.01
  const amountMinor = calculateMonthlyHireMinor(safeDays, monthlyRateMinor, baseDays)
  const plural = safeDays === 1 ? 'day' : 'days'
  const description =
    safeDays === baseDays ? '1 month of hire' : `${safeDays} ${plural} of hire (monthly rate)`
  return {
    kind: 'base_rental',
    description,
    quantity,
    unitAmountMinor: monthlyRateMinor,
    amountMinor,
    isTaxable,
  }
}

/** Daily driver fee billed when an agency driver is assigned to the contract. */
export function driverChargeLine(
  days: number,
  dailyRateMinor: number,
  driverName: string,
  isTaxable = true,
): QuoteLine {
  const plural = days === 1 ? 'day' : 'days'
  return {
    kind: 'driver_charge',
    description: `Driver · ${driverName} (${days} ${plural})`,
    quantity: days,
    unitAmountMinor: dailyRateMinor,
    amountMinor: days * dailyRateMinor,
    isTaxable,
  }
}

export function quoteFromRows(
  rows: readonly RentalLineItem[],
  currency: string,
  taxRateBps: number,
): Quote {
  return quoteFromLines(
    rows.map((row) => ({
      kind: row.kind,
      description: row.description,
      quantity: Number(row.quantity),
      unitAmountMinor: row.unit_amount_minor,
      amountMinor: row.amount_minor,
      isTaxable: row.is_taxable,
    })),
    currency,
    taxRateBps,
  )
}

/** A tax rate as a percentage string for display: 2000 bps reads as "20%". */
export function formatTaxRate(taxRateBps: number): string {
  const percent = taxRateBps / 100
  return `${Number.isInteger(percent) ? percent : percent.toFixed(2)}%`
}

export function parseTaxRatePercent(input: string): number | null {
  const cleaned = input.replace(/%/g, '').replace(/,/g, '.').trim()
  if (cleaned === '') return 0
  const value = Number(cleaned)
  if (!Number.isFinite(value) || value < 0 || value > 1000) return null
  return Math.round(value * 100)
}

// -----------------------------------------------------------------------------
// Rental rate plans, allowed distance & excess mileage
// -----------------------------------------------------------------------------

export const RENTAL_RATE_PLAN_LABELS: Readonly<Record<RentalRatePlan, string>> = {
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
}

export const RENTAL_RATE_PLAN_OPTIONS: ReadonlyArray<{ value: RentalRatePlan; label: string }> = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
]

export interface MileageAllowanceDefaults {
  readonly dailyKmLimit: number
  readonly monthlyKmLimit: number
  readonly monthlyDays: number
}

export const DEFAULT_MILEAGE_ALLOWANCE: MileageAllowanceDefaults = {
  dailyKmLimit: 200,
  monthlyKmLimit: 4000,
  monthlyDays: 30,
}

export function resolveMileageDefaults(
  settings?: Pick<
    OrganizationSettings,
    'default_daily_km_limit' | 'default_monthly_km_limit' | 'default_monthly_km_days'
  > | null,
): MileageAllowanceDefaults {
  const daily = settings?.default_daily_km_limit
  const monthly = settings?.default_monthly_km_limit
  const monthlyDays = settings?.default_monthly_km_days
  return {
    dailyKmLimit:
      typeof daily === 'number' && Number.isFinite(daily) && daily >= 0
        ? daily
        : DEFAULT_MILEAGE_ALLOWANCE.dailyKmLimit,
    monthlyKmLimit:
      typeof monthly === 'number' && Number.isFinite(monthly) && monthly >= 0
        ? monthly
        : DEFAULT_MILEAGE_ALLOWANCE.monthlyKmLimit,
    monthlyDays:
      typeof monthlyDays === 'number' && Number.isFinite(monthlyDays) && monthlyDays >= 1
        ? monthlyDays
        : DEFAULT_MILEAGE_ALLOWANCE.monthlyDays,
  }
}

export function suggestDefaultRatePlan(days: number): RentalRatePlan {
  if (days >= 28) return 'monthly'
  if (days >= 7) return 'weekly'
  return 'daily'
}

/**
 * Default distance allowance for a booking:
 * - Daily / Weekly: `dailyKmLimit * billableDays` (e.g. 200 km/day -> 7 days = 1,400 km)
 * - Monthly: pro-rated against `monthlyDays` (e.g. 4,000 / 30 * 40 days ≈ 5,333 km)
 */
export function calculateDefaultAllowedKm(
  ratePlan: RentalRatePlan,
  days: number,
  defaults: MileageAllowanceDefaults = DEFAULT_MILEAGE_ALLOWANCE,
): number {
  if (!Number.isFinite(days) || days <= 0) return 0
  if (ratePlan === 'monthly') {
    const baseDays = Math.max(1, defaults.monthlyDays)
    return Math.round((defaults.monthlyKmLimit / baseDays) * days)
  }
  return Math.round(defaults.dailyKmLimit * days)
}

/**
 * Scales an existing distance allowance proportionally when a rental is extended
 * from `currentDays` to `newDays`, matching `app.recalc_allowed_km_on_billable_days()`.
 */
export function calculateExtendedAllowedKm(
  currentAllowedKm: number | null | undefined,
  currentDays: number,
  newDays: number,
  ratePlan: RentalRatePlan = 'daily',
  defaults?: MileageAllowanceDefaults,
): number | null {
  if (currentAllowedKm === null || currentAllowedKm === undefined) return null
  if (!Number.isFinite(currentAllowedKm) || currentAllowedKm <= 0) return currentAllowedKm

  const safeOldDays = Math.max(1, currentDays)
  const safeNewDays = Math.max(1, newDays)
  if (safeOldDays === safeNewDays) return currentAllowedKm

  if (ratePlan === 'monthly' && defaults) {
    const baseDays = Math.max(1, defaults.monthlyDays)
    const expectedOld = Math.round((defaults.monthlyKmLimit / baseDays) * safeOldDays)
    if (currentAllowedKm === expectedOld) {
      return Math.round((defaults.monthlyKmLimit / baseDays) * safeNewDays)
    }
  }

  return Math.round((currentAllowedKm * safeNewDays) / safeOldDays)
}

export interface ExcessMileageSummary {
  readonly drivenKm: number
  readonly allowedKm: number
  readonly excessKm: number
  readonly chargeMinor: number
}

export function calculateExcessMileage(
  drivenKm: number | null,
  allowedKm: number | null | undefined,
  excessRateMinor: number,
): ExcessMileageSummary | null {
  if (drivenKm === null || !Number.isFinite(drivenKm) || drivenKm < 0) return null
  if (
    allowedKm === null ||
    allowedKm === undefined ||
    !Number.isFinite(allowedKm) ||
    allowedKm < 0
  ) {
    return null
  }
  const safeRate = Math.max(0, Math.round(excessRateMinor || 0))
  const excessKm = Math.max(0, Math.round(drivenKm) - Math.round(allowedKm))
  return {
    drivenKm: Math.round(drivenKm),
    allowedKm: Math.round(allowedKm),
    excessKm,
    chargeMinor: excessKm * safeRate,
  }
}
