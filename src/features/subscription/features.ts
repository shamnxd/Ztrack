import type { PlanLimits } from '@/types/database'

export type PlanFeatureKey =
  | 'calendar'
  | 'drivers'
  | 'maintenance'
  | 'compliance'
  | 'tolls_and_fines'
  | 'accounts_receivable'
  | 'accounts_payable'
  | 'invoices'
  | 'security_deposits'
  | 'expenses'
  | 'financing'
  | 'gps_tracking'
  | 'reports'
  | 'pdf_contracts'
  | 'csv_exports'
  | 'custom_branding'
  | 'support'
  | 'commission_pricing'
  | 'bilingual_arabic_agreement'
  | 'non_revenue_movements'
  | 'finance_receipts'
  | 'versioned_contracts'
  | 'quotations'

export interface PlanFeatureDefinition {
  readonly key: PlanFeatureKey
  readonly label: string
  readonly category: 'module' | 'capability' | 'addon'
  readonly description: string
  /** Human-readable line used when auto-filling marketing bullet points. */
  readonly bulletText: string
  /** Defaults to true unless an external opt-in add-on sets defaultEnabled = false. */
  readonly defaultEnabled?: boolean
}

export const PLAN_FEATURES: readonly PlanFeatureDefinition[] = [
  {
    key: 'calendar',
    label: 'Availability calendar',
    category: 'module',
    description: 'Fleet timeline view with booking conflict visibility.',
    bulletText: 'Availability calendar & conflict timeline',
  },
  {
    key: 'drivers',
    label: 'Driver management',
    category: 'module',
    description: 'Chauffeur and fleet driver directory, licence expiries, and trip allowances.',
    bulletText: 'Driver management & licence compliance',
  },
  {
    key: 'maintenance',
    label: 'Maintenance & service',
    category: 'module',
    description:
      'Preventive service schedules, repair job cards, workshops, and odometer tracking.',
    bulletText: 'Preventive maintenance & service job cards',
  },
  {
    key: 'compliance',
    label: 'Compliance & renewals',
    category: 'module',
    description: 'Unified expiry tracking for vehicle insurance, permits, and driver licences.',
    bulletText: 'Unified fleet & driver compliance renewals',
  },
  {
    key: 'tolls_and_fines',
    label: 'Tolls & traffic fines',
    category: 'module',
    description:
      'Log toll charges and challans, match to active rentals, and bill back to customers.',
    bulletText: 'Tolls, traffic fines & rental pass-through billing',
  },
  {
    key: 'accounts_receivable',
    label: 'Accounts receivable',
    category: 'module',
    description: 'Customer unpaid balances, overdue aging buckets, and AR collections.',
    bulletText: 'Accounts receivable & aging collections',
  },
  {
    key: 'accounts_payable',
    label: 'Accounts payable',
    category: 'module',
    description: 'Vendor, garage & driver bills with due dates and partial payouts.',
    bulletText: 'Accounts payable & vendor bill tracking',
  },
  {
    key: 'invoices',
    label: 'Invoices & credit notes',
    category: 'module',
    description: 'Formal tax/GST/VAT invoices and credit notes linked to rental contracts.',
    bulletText: 'Tax invoices, corporate statements & credit notes',
  },
  {
    key: 'security_deposits',
    label: 'Security deposits',
    category: 'module',
    description: 'Held escrow deposits, post-return refunds, and uncollected deposits.',
    bulletText: 'Security deposit escrow & refund ledger',
  },
  {
    key: 'expenses',
    label: 'Fleet expenses',
    category: 'module',
    description: 'Maintenance & operating expense ledger with vendor tracking.',
    bulletText: 'Maintenance & operating expense ledger',
  },
  {
    key: 'financing',
    label: 'Vehicle financing',
    category: 'module',
    description: 'Lender agreements, installment schedules & due alerts.',
    bulletText: 'Vehicle financing & installment alerts',
  },
  {
    key: 'gps_tracking',
    label: 'GPS tracking',
    category: 'module',
    description: 'Live vehicle map, Wialon/Traccar/Teltonika adapters & odometer sync.',
    bulletText: 'Live GPS tracking & odometer sync',
  },
  {
    key: 'reports',
    label: 'Reports & analytics',
    category: 'module',
    description: 'Revenue, fleet performance, customer & compliance reports.',
    bulletText: 'Operating, fleet & financial reports',
  },
  {
    key: 'pdf_contracts',
    label: 'PDF contracts',
    category: 'capability',
    description: 'Generate and download signed rental contract PDFs.',
    bulletText: 'Generated PDF rental contracts',
  },
  {
    key: 'csv_exports',
    label: 'CSV data exports',
    category: 'capability',
    description: 'Download report tables as CSV spreadsheets.',
    bulletText: 'CSV financial & fleet exports',
  },
  {
    key: 'custom_branding',
    label: 'Custom branding & terms',
    category: 'capability',
    description: 'Upload custom agency logo and edit contract wording.',
    bulletText: 'Custom agency branding & contract terms',
  },
  {
    key: 'support',
    label: 'Help & support',
    category: 'module',
    description: 'Submit support tickets and reply directly with platform support.',
    bulletText: 'Direct help & support ticket desk',
  },
] as const

/**
 * Per-agency custom add-ons & workspace overrides controlled from Admin -> Agency.
 * `defaultEnabled: false` features stay off for all agencies until explicitly enabled.
 */
export const CUSTOM_AGENCY_FEATURES: readonly PlanFeatureDefinition[] = [
  {
    key: 'commission_pricing',
    label: 'Agent commission pricing split',
    category: 'addon',
    description:
      'Enter an open per-day or flat agent commission inside Rental Pricing, keep customer quotes/contracts showing the full rate, and auto-create an Accounts Payable bill for the agent.',
    bulletText: 'Agent commission pricing & payable ledger split',
    defaultEnabled: false,
  },
  {
    key: 'bilingual_arabic_agreement',
    label: 'Bilingual Arabic & English',
    category: 'addon',
    description:
      'Enable the bilingual Arabic & English car rental agreement format with vehicle inspection diagram, accident excess box, coverage & handover options, and bilingual terms.',
    bulletText: 'Bilingual Arabic & English rental agreement',
    defaultEnabled: false,
  },
  {
    key: 'non_revenue_movements',
    label: 'Non-revenue vehicle movements',
    category: 'module',
    description:
      'Log internal staff, personal, workshop, or delivery vehicle trips for usage history and toll/fine matching without blocking bookings.',
    bulletText: 'Non-revenue vehicle usage tracking',
    defaultEnabled: true,
  },
  {
    key: 'finance_receipts',
    label: 'Finance payment receipts & vouchers',
    category: 'module',
    description:
      'Create payment receipts under Finance and download printable payment receipt voucher PDFs.',
    bulletText: 'Payment receipts & voucher PDFs',
    defaultEnabled: true,
  },
  {
    key: 'versioned_contracts',
    label: 'Versioned rental contracts',
    category: 'addon',
    description:
      'Require manual Issue / Reissue with frozen document versions (Issued, Signed, Superseded, Voided) instead of live auto-generated agreements (Open, Closed, Cancelled).',
    bulletText: 'Versioned contracts with Issued, Signed, Superseded, and Voided tracking',
    defaultEnabled: false,
  },
  {
    key: 'quotations',
    label: 'Sales quotations',
    category: 'addon',
    description:
      'Create, print, and share branded vehicle rental sales quotations and convert them into new rentals.',
    bulletText: 'Sales quotations with shareable PDFs and one-click rental conversion',
    defaultEnabled: false,
  },
] as const

export const ALL_FEATURES: readonly PlanFeatureDefinition[] = [
  ...PLAN_FEATURES,
  ...CUSTOM_AGENCY_FEATURES,
] as const

const FEATURE_BY_KEY: Readonly<Partial<Record<PlanFeatureKey, PlanFeatureDefinition>>> =
  Object.fromEntries(ALL_FEATURES.map((entry) => [entry.key, entry]))

export function defaultFeatureEnabled(feature: PlanFeatureKey): boolean {
  return FEATURE_BY_KEY[feature]?.defaultEnabled ?? true
}

/**
 * Resolves whether a feature or add-on is enabled for the current agency.
 * Standard plan features default to true unless disabled; opt-in custom add-ons
 * default to false unless explicitly enabled for the agency.
 */
export function isPlanFeatureEnabled(
  limits: PlanLimits | null | undefined,
  feature: PlanFeatureKey | undefined,
): boolean {
  if (!feature) return true
  const fallback = defaultFeatureEnabled(feature)
  if (!limits) return fallback
  const value = limits[feature]
  return typeof value === 'boolean' ? value : fallback
}

export function disabledPlanFeatures(
  limits: PlanLimits | null | undefined,
): PlanFeatureDefinition[] {
  if (!limits) return []
  return PLAN_FEATURES.filter((feature) => limits[feature.key] === false)
}

/**
 * Formats display bullets for pricing, onboarding, and billing plan cards,
 * prepending structured fleet/seat/driver quotas when not already covered.
 */
export function normalizePlanCopy(text: string): string {
  return text.replace(/(\d)(vehicles?|seats?|drivers?|members?|cars?)/gi, '$1 $2')
}

export function buildPlanFeatureBullets(
  features: readonly string[],
  limits: PlanLimits | null | undefined,
): string[] {
  const items = features.map(normalizePlanCopy)
  const limitParts: string[] = []
  if (typeof limits?.max_vehicles === 'number') {
    limitParts.push(`Up to ${limits.max_vehicles} vehicles`)
  }
  if (typeof limits?.max_team_members === 'number') {
    limitParts.push(`${limits.max_team_members} team seats`)
  }
  if (typeof limits?.max_drivers === 'number') {
    limitParts.push(`${limits.max_drivers} active drivers`)
  }
  if (
    limitParts.length > 0 &&
    !items.some((f) => /vehicle|team|member|seat|driver|unlimited/i.test(f))
  ) {
    items.unshift(limitParts.join(' · '))
  }
  if (items.length === 0) {
    items.push('Full rental desk, contracts & financial ledger')
  }
  return items
}
