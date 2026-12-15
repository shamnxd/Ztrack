import { parseMoneyToMinor } from '@/lib/money/money'
import type { CommissionMode } from '@/types/database'

import { DEFAULT_MILEAGE_ALLOWANCE } from './pricing'

export interface CommissionDraftState {
  mode: CommissionMode
  amountInput: string
  payeeMode: 'custom' | 'vendor' | 'driver'
  vendorId: string
  driverId: string
  payeeName: string
}

export function emptyCommissionDraft(mode: CommissionMode = 'per_day'): CommissionDraftState {
  return {
    mode,
    amountInput: '',
    payeeMode: 'custom',
    vendorId: '',
    driverId: '',
    payeeName: '',
  }
}

export function computeCommissionBreakdown(
  draft: CommissionDraftState,
  days: number,
  currency: string,
  customerTotalMinor: number,
  monthlyDays = DEFAULT_MILEAGE_ALLOWANCE.monthlyDays,
) {
  const rateOrFlatMinor = parseMoneyToMinor(draft.amountInput.trim() || '0', currency)
  const validAmount = rateOrFlatMinor !== null && rateOrFlatMinor >= 0
  const normalizedMinor = validAmount ? rateOrFlatMinor : 0
  const effectiveDays = Math.max(days, 1)
  const safeMonthlyDays = Math.max(monthlyDays, 1)
  const totalCommissionMinor =
    draft.mode === 'per_day'
      ? normalizedMinor * effectiveDays
      : draft.mode === 'per_month'
        ? Math.round((normalizedMinor * effectiveDays) / safeMonthlyDays)
        : normalizedMinor

  return {
    isValid: validAmount,
    rateMinor: normalizedMinor,
    totalCommissionMinor,
    netAgencyMinor: Math.max(0, customerTotalMinor - totalCommissionMinor),
  }
}

export function computeUpdatedCommissionForDays(
  commissionMode: CommissionMode | null | undefined,
  commissionRateMinor: number,
  currentAmountMinor: number,
  newTotalDays: number,
  monthlyDays = DEFAULT_MILEAGE_ALLOWANCE.monthlyDays,
): number {
  const effectiveDays = Math.max(newTotalDays, 1)
  if (commissionMode === 'per_day' && commissionRateMinor > 0) {
    return commissionRateMinor * effectiveDays
  }
  if (commissionMode === 'per_month' && commissionRateMinor > 0) {
    return Math.round((commissionRateMinor * effectiveDays) / Math.max(monthlyDays, 1))
  }
  return currentAmountMinor
}

export interface AgreementMetaDraft {
  kmsAllowed: string
  excessKmRate: string
  cdwChoice: 'unset' | 'agreed' | 'declined'
  paiChoice: 'unset' | 'agreed' | 'declined'
  documentsDeposited: string
  documentsDepositedExpiry: string
  deliveredBy: string
  collectedBy: string
}

export function emptyAgreementMetaDraft(): AgreementMetaDraft {
  return {
    kmsAllowed: '',
    excessKmRate: '',
    cdwChoice: 'unset',
    paiChoice: 'unset',
    documentsDeposited: '',
    documentsDepositedExpiry: '',
    deliveredBy: '',
    collectedBy: '',
  }
}
