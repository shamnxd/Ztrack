import { parseMoneyToMinor } from '@/lib/money/money'
import type { CommissionMode } from '@/types/database'

export interface CommissionDraftState {
  mode: CommissionMode
  amountInput: string
  payeeMode: 'custom' | 'vendor' | 'driver'
  vendorId: string
  driverId: string
  payeeName: string
}

export function emptyCommissionDraft(): CommissionDraftState {
  return {
    mode: 'per_day',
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
) {
  const rateOrFlatMinor = parseMoneyToMinor(draft.amountInput.trim() || '0', currency)
  const validAmount = rateOrFlatMinor !== null && rateOrFlatMinor >= 0
  const normalizedMinor = validAmount ? rateOrFlatMinor : 0
  const effectiveDays = Math.max(days, 1)
  const totalCommissionMinor =
    draft.mode === 'per_day' ? normalizedMinor * effectiveDays : normalizedMinor

  return {
    isValid: validAmount,
    rateMinor: normalizedMinor,
    totalCommissionMinor,
    netAgencyMinor: Math.max(0, customerTotalMinor - totalCommissionMinor),
  }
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
