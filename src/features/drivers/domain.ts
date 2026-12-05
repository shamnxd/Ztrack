import type { BadgeTone } from '@/components/ui'
import { DEFAULT_COMPLIANCE_LEAD_DAYS, evaluateCompliance } from '@/lib/compliance/expiry'
import type { Driver, DriverStatus, DriverType } from '@/types/database'

export const DRIVER_TYPE_OPTIONS: readonly { value: DriverType; label: string }[] = [
  { value: 'chauffeur', label: 'Company chauffeur' },
  { value: 'freelance', label: 'Freelance / contract' },
  { value: 'commercial', label: 'Commercial / fleet' },
]

export const DRIVER_TYPE_LABELS: Readonly<Record<DriverType, string>> = {
  chauffeur: 'Chauffeur',
  freelance: 'Freelance',
  commercial: 'Commercial',
}

export const DRIVER_STATUS_OPTIONS: readonly { value: DriverStatus; label: string }[] = [
  { value: 'active', label: 'Available' },
  { value: 'on_trip', label: 'On trip' },
  { value: 'off_duty', label: 'Off duty' },
  { value: 'suspended', label: 'Suspended' },
]

export const DRIVER_STATUS_LABELS: Readonly<Record<DriverStatus, string>> = {
  active: 'Available',
  on_trip: 'On trip',
  off_duty: 'Off duty',
  suspended: 'Suspended',
}

export const DRIVER_STATUS_TONES: Readonly<Record<DriverStatus, BadgeTone>> = {
  active: 'positive',
  on_trip: 'brand',
  off_duty: 'neutral',
  suspended: 'critical',
}

export type DriverComplianceKind = 'valid' | 'due-soon' | 'expired' | 'unrecorded'

export interface DriverExpiryBadge {
  readonly state: DriverComplianceKind
  readonly label: string
  readonly tone: BadgeTone
  readonly daysRemaining: number | null
}

/** Evaluates driving licence expiry in the agency's timezone. */
export function driverLicenseBadge(
  driver: Pick<Driver, 'license_expires_on'>,
  timeZone: string,
  now?: Date,
): DriverExpiryBadge {
  const result = evaluateCompliance(driver.license_expires_on, {
    timeZone,
    leadDays: DEFAULT_COMPLIANCE_LEAD_DAYS,
    now,
  })

  switch (result.state) {
    case 'expired':
      return {
        state: 'expired',
        tone: 'critical',
        daysRemaining: result.daysRemaining,
        label:
          result.daysRemaining === -1
            ? 'Expired yesterday'
            : `Expired ${Math.abs(result.daysRemaining ?? 0)}d ago`,
      }
    case 'due-soon':
      return {
        state: 'due-soon',
        tone: 'caution',
        daysRemaining: result.daysRemaining,
        label: result.daysRemaining === 0 ? 'Expires today' : `Expires in ${result.daysRemaining}d`,
      }
    case 'valid':
      return {
        state: 'valid',
        tone: 'positive',
        daysRemaining: result.daysRemaining,
        label: 'Valid',
      }
    case 'unrecorded':
      return {
        state: 'unrecorded',
        tone: 'neutral',
        daysRemaining: null,
        label: 'No expiry recorded',
      }
  }
}
