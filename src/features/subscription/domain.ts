import type { BadgeTone } from '@/components/ui'
import { formatCompactMoney, formatMoney } from '@/lib/money/money'
import type {
  BillingInterval,
  PlatformPaymentStatus,
  SubscriptionProvider,
  SubscriptionStatus,
} from '@/types/database'

/** "per month", "every 3 months". */
export function intervalPhrase(interval: BillingInterval, count = 1): string {
  if (count <= 1) return `per ${interval}`
  return `every ${count} ${interval}s`
}

export type BillingCycle = 'monthly' | 'yearly'

export function formatCompactPlanMoney(
  amountMinor: number,
  currency: string,
  locale = 'en',
): string {
  return formatCompactMoney(amountMinor, currency, locale)
}

export function priceLabel(
  amountMinor: number | null,
  currency: string | null,
  interval: BillingInterval | null,
  intervalCount = 1,
  locale = 'en',
): string {
  if (amountMinor === null || currency === null || interval === null) return '—'
  if (amountMinor === 0) return 'Free'
  return `${formatMoney(amountMinor, currency, { locale })} ${intervalPhrase(interval, intervalCount)}`
}

export const STATUS_LABEL: Record<SubscriptionStatus, string> = {
  active: 'Active',
  trialing: 'Trial',
  past_due: 'Payment failed',
  unpaid: 'Unpaid',
  canceled: 'Canceled',
  paused: 'Paused',
  incomplete: 'Awaiting payment',
  incomplete_expired: 'Expired',
}

export function statusTone(status: SubscriptionStatus | null): BadgeTone {
  switch (status) {
    case 'active':
      return 'positive'
    case 'trialing':
      return 'info'
    case 'past_due':
    case 'incomplete':
      return 'caution'
    case 'unpaid':
      return 'critical'
    case 'canceled':
    case 'paused':
    case 'incomplete_expired':
    case null:
      return 'neutral'
  }
}

/** Statuses the admin may set by hand on a plan they assign. */
export const ASSIGNABLE_STATUSES: readonly SubscriptionStatus[] = [
  'active',
  'trialing',
  'past_due',
  'canceled',
]

export const PROVIDER_LABEL: Record<SubscriptionProvider, string> = {
  free: 'Free',
  razorpay: 'Razorpay',
  manual: 'Assigned by admin',
}

export const PAYMENT_STATUS_LABEL: Record<PlatformPaymentStatus, string> = {
  created: 'Started',
  authorized: 'Authorized',
  captured: 'Paid',
  failed: 'Failed',
  refunded: 'Refunded',
}

export function paymentTone(status: PlatformPaymentStatus): BadgeTone {
  switch (status) {
    case 'captured':
      return 'positive'
    case 'failed':
      return 'critical'
    case 'refunded':
      return 'neutral'
    case 'created':
    case 'authorized':
      return 'caution'
  }
}

/** A number column from Postgres, which may arrive as a string for bigint. */
export function asNumber(value: number | string | null | undefined): number {
  const amount = typeof value === 'number' ? value : Number(value ?? 0)
  return Number.isFinite(amount) ? amount : 0
}
