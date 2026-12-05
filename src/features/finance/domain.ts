import type { BadgeTone } from '@/components/ui'
import { DEFAULT_COMPLIANCE_LEAD_DAYS, evaluateCompliance } from '@/lib/compliance/expiry'
import type { ApBill, ApBillStatus, RentalBoardEntry } from '@/types/database'

// =============================================================================
// Accounts Receivable (AR) aging helpers
// =============================================================================

export type ArAgingBucket = 'current' | '1_30' | '31_60' | '61_plus'

export const AR_BUCKET_LABELS: Readonly<Record<ArAgingBucket, string>> = {
  current: 'Current',
  '1_30': '1–30d overdue',
  '31_60': '31–60d overdue',
  '61_plus': '60+d overdue',
}

export const AR_BUCKET_TONES: Readonly<Record<ArAgingBucket, BadgeTone>> = {
  current: 'info',
  '1_30': 'caution',
  '31_60': 'caution',
  '61_plus': 'critical',
}

/** Whole calendar days elapsed since the contract's scheduled end date (or 0 if not past due). */
export function arDaysPastDue(
  rental: Pick<RentalBoardEntry, 'ends_at' | 'status'>,
  now: Date = new Date(),
): number {
  const dueMs = new Date(rental.ends_at).getTime()
  const diffMs = now.getTime() - dueMs
  if (Number.isNaN(diffMs) || diffMs <= 0) return 0
  return Math.floor(diffMs / 86_400_000)
}

export function arAgingBucket(
  rental: Pick<RentalBoardEntry, 'ends_at' | 'status'>,
  now: Date = new Date(),
): ArAgingBucket {
  const days = arDaysPastDue(rental, now)
  if (days <= 0) return 'current'
  if (days <= 30) return '1_30'
  if (days <= 60) return '31_60'
  return '61_plus'
}

// =============================================================================
// Security Deposits (Escrow) helpers
// =============================================================================

export type DepositEscrowState = 'needs_refund' | 'awaiting_collection' | 'held' | 'settled'

export const DEPOSIT_ESCROW_LABELS: Readonly<Record<DepositEscrowState, string>> = {
  needs_refund: 'Pending refund',
  awaiting_collection: 'Deposit due',
  held: 'Held in escrow',
  settled: 'Settled',
}

export const DEPOSIT_ESCROW_TONES: Readonly<Record<DepositEscrowState, BadgeTone>> = {
  needs_refund: 'caution',
  awaiting_collection: 'info',
  held: 'positive',
  settled: 'neutral',
}

export function depositEscrowState(
  rental: Pick<RentalBoardEntry, 'status' | 'deposit_minor' | 'deposit_held_minor'>,
): DepositEscrowState {
  const isClosed = rental.status === 'completed' || rental.status === 'cancelled'
  if (isClosed) {
    return rental.deposit_held_minor > 0 ? 'needs_refund' : 'settled'
  }
  if (rental.deposit_held_minor < rental.deposit_minor) {
    return 'awaiting_collection'
  }
  if (rental.deposit_held_minor > 0) {
    return 'held'
  }
  return 'settled'
}

// =============================================================================
// Accounts Payable (AP) helpers
// =============================================================================

export const AP_STATUS_LABELS: Readonly<Record<ApBillStatus, string>> = {
  unpaid: 'Unpaid',
  partially_paid: 'Partial',
  paid: 'Paid',
  voided: 'Voided',
}

export const AP_STATUS_TONES: Readonly<Record<ApBillStatus, BadgeTone>> = {
  unpaid: 'caution',
  partially_paid: 'info',
  paid: 'positive',
  voided: 'neutral',
}

export interface ApDueTiming {
  readonly isOverdue: boolean
  readonly isDueSoon: boolean
  readonly daysRemaining: number | null
  readonly label: string
  readonly tone: BadgeTone
}

export function apBillDueTiming(
  bill: Pick<ApBill, 'due_on' | 'status'>,
  timeZone: string,
  now?: Date,
): ApDueTiming {
  if (bill.status === 'paid' || bill.status === 'voided') {
    return {
      isOverdue: false,
      isDueSoon: false,
      daysRemaining: null,
      label: bill.status === 'paid' ? 'Settled' : 'Voided',
      tone: bill.status === 'paid' ? 'positive' : 'neutral',
    }
  }

  const compliance = evaluateCompliance(bill.due_on, {
    timeZone,
    leadDays: 7,
    now,
  })

  if (compliance.state === 'expired') {
    const overdueDays = Math.abs(compliance.daysRemaining ?? 1)
    return {
      isOverdue: true,
      isDueSoon: false,
      daysRemaining: compliance.daysRemaining,
      label: `${overdueDays}d overdue`,
      tone: 'critical',
    }
  }

  if (compliance.state === 'due-soon') {
    return {
      isOverdue: false,
      isDueSoon: true,
      daysRemaining: compliance.daysRemaining,
      label: compliance.daysRemaining === 0 ? 'Due today' : `Due in ${compliance.daysRemaining}d`,
      tone: 'caution',
    }
  }

  const days = compliance.daysRemaining ?? DEFAULT_COMPLIANCE_LEAD_DAYS
  return {
    isOverdue: false,
    isDueSoon: false,
    daysRemaining: days,
    label: `Due in ${days}d`,
    tone: 'neutral',
  }
}

/** Sums `minor` values grouped by ISO currency code. */
export function sumByCurrency<T extends { currency: string }>(
  rows: readonly T[],
  getAmount: (row: T) => number,
): ReadonlyMap<string, number> {
  const totals = new Map<string, number>()
  for (const row of rows) {
    const amount = getAmount(row)
    if (!amount) continue
    totals.set(row.currency, (totals.get(row.currency) ?? 0) + amount)
  }
  return totals
}
