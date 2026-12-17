import { useQuery } from '@tanstack/react-query'

import { useAuth } from '@/features/auth/auth-context'
import type {
  DemoRequestStatus,
  PlatformBillStatus,
  PlatformFinanceEntryType,
  PlatformPaymentStatus,
} from '@/types/database'

import {
  type AgencyFeatureOverridesMap,
  fetchAgencyContractTemplate,
  fetchAgencyFeatureOverrides,
  fetchPlatformAccountLedger,
  fetchPlatformAdmins,
  fetchPlatformAgency,
  fetchPlatformCashFlow,
  fetchPlatformDashboard,
  fetchPlatformDemoAccounts,
  fetchPlatformDemoRequests,
  fetchPlatformDirectory,
  fetchPlatformFinanceAccounts,
  fetchPlatformFinanceBills,
  fetchPlatformFinanceEntries,
  fetchPlatformFinanceJournals,
  fetchPlatformFinanceLockDate,
  fetchPlatformFinancePartners,
  fetchPlatformFinancePayments,
  fetchPlatformFinanceReceivables,
  fetchPlatformFinanceSummary,
  fetchPlatformPayments,
  fetchPlatformPlans,
  fetchPlatformRevenue,
  fetchPlatformSettings,
  fetchPlatformStatements,
  fetchPlatformTaxSummary,
  fetchPlatformTrialBalance,
  fetchRazorpayStatus,
  resolvePlatformOperator,
  setAgencyContractTemplate,
  setAgencyFeatureOverrides,
} from './api'

/**
 * Operator status is not an agency's data, so the key is the person, not an
 * organization. The workspace switcher clears `['organization']` and must not
 * clear this.
 */
export function usePlatformOperator() {
  const { user } = useAuth()

  return useQuery({
    queryKey: ['platform', 'operator', user?.id ?? null],
    queryFn: resolvePlatformOperator,
    enabled: Boolean(user),
    staleTime: Infinity,
    retry: false,
  })
}

/*
 * Every query below runs inside RequirePlatformAdmin, and the database refuses
 * anyone else. All of them live under ['platform', ...] so one invalidation
 * refreshes the admin area after a change.
 */

export function usePlatformDashboard() {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['platform', 'dashboard', user?.id ?? null],
    queryFn: fetchPlatformDashboard,
    enabled: Boolean(user),
  })
}

export function usePlatformDirectory(enabled = true) {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['platform', 'agencies', user?.id ?? null],
    queryFn: fetchPlatformDirectory,
    enabled: enabled && Boolean(user),
  })
}

export function usePlatformAgency(organizationId: string) {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['platform', 'agency', organizationId, user?.id ?? null],
    queryFn: () => fetchPlatformAgency(organizationId),
    enabled: Boolean(user) && organizationId.length > 0,
    retry: false,
  })
}

export function usePlatformPayments(filter: {
  status?: PlatformPaymentStatus | null
  organizationId?: string | null
  limit?: number
}) {
  const { user } = useAuth()
  return useQuery({
    queryKey: [
      'platform',
      'payments',
      filter.status ?? null,
      filter.organizationId ?? null,
      filter.limit ?? 100,
      user?.id ?? null,
    ],
    queryFn: () => fetchPlatformPayments(filter),
    enabled: Boolean(user),
    refetchInterval: 30_000,
  })
}

export function usePlatformPlans(enabled = true) {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['platform', 'plans', user?.id ?? null],
    queryFn: fetchPlatformPlans,
    enabled: enabled && Boolean(user),
    staleTime: 5 * 60_000,
  })
}

export function usePlatformAdmins(enabled = true) {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['platform', 'admins', user?.id ?? null],
    queryFn: fetchPlatformAdmins,
    enabled: enabled && Boolean(user),
  })
}

export function usePlatformRevenue(enabled = true) {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['platform', 'revenue', user?.id ?? null],
    queryFn: fetchPlatformRevenue,
    enabled: enabled && Boolean(user),
  })
}

export function usePlatformSettings() {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['platform', 'settings', user?.id ?? null],
    queryFn: fetchPlatformSettings,
    enabled: Boolean(user),
    staleTime: 5 * 60_000,
  })
}

export function useRazorpayStatus() {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['platform', 'razorpay-status', user?.id ?? null],
    queryFn: fetchRazorpayStatus,
    enabled: Boolean(user),
    retry: false,
  })
}

export function useAgencyFeatureOverrides(organizationId: string) {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['platform', 'agency-features', organizationId, user?.id ?? null],
    queryFn: () => fetchAgencyFeatureOverrides(organizationId),
    enabled: Boolean(user) && organizationId.length > 0,
  })
}

export function useAgencyContractTemplate(organizationId: string) {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['platform', 'agency-contract-template', organizationId, user?.id ?? null],
    queryFn: () => fetchAgencyContractTemplate(organizationId),
    enabled: Boolean(user) && organizationId.length > 0,
  })
}

export { type AgencyFeatureOverridesMap, setAgencyContractTemplate, setAgencyFeatureOverrides }

export function usePlatformDemoAccounts() {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['platform', 'demo-accounts', user?.id ?? null],
    queryFn: fetchPlatformDemoAccounts,
    enabled: Boolean(user),
    refetchInterval: 30_000,
    retry: false,
  })
}

export function usePlatformDemoRequests(filter: {
  status?: DemoRequestStatus | null
  limit?: number
}) {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['platform', 'demos', filter.status ?? null, filter.limit ?? 200, user?.id ?? null],
    queryFn: () => fetchPlatformDemoRequests(filter),
    enabled: Boolean(user),
    refetchInterval: 30_000,
  })
}

export function usePlatformFinanceSummary(enabled = true) {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['platform', 'finance', 'summary', user?.id ?? null],
    queryFn: fetchPlatformFinanceSummary,
    enabled: enabled && Boolean(user),
  })
}

export function usePlatformFinanceAccounts(includeInactive = true, enabled = true) {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['platform', 'finance', 'accounts', includeInactive, user?.id ?? null],
    queryFn: () => fetchPlatformFinanceAccounts(includeInactive),
    enabled: enabled && Boolean(user),
  })
}

export function usePlatformFinancePartners(enabled = true) {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['platform', 'finance', 'partners', user?.id ?? null],
    queryFn: fetchPlatformFinancePartners,
    enabled: enabled && Boolean(user),
  })
}

export function usePlatformFinanceEntries(
  filter?: {
    entryType?: PlatformFinanceEntryType | null
    partnerId?: string | null
    accountId?: string | null
    currency?: string | null
    limit?: number
  },
  enabled = true,
) {
  const { user } = useAuth()
  return useQuery({
    queryKey: [
      'platform',
      'finance',
      'entries',
      filter?.entryType ?? null,
      filter?.partnerId ?? null,
      filter?.accountId ?? null,
      filter?.currency ?? null,
      filter?.limit ?? 200,
      user?.id ?? null,
    ],
    queryFn: () => fetchPlatformFinanceEntries(filter),
    enabled: enabled && Boolean(user),
  })
}

export function usePlatformFinanceJournals(
  filter?: {
    fromDate?: string | null
    toDate?: string | null
    voucherType?: string | null
    accountId?: string | null
    currency?: string | null
    limit?: number
  },
  enabled = true,
) {
  const { user } = useAuth()
  return useQuery({
    queryKey: [
      'platform',
      'finance',
      'journals',
      filter?.fromDate ?? null,
      filter?.toDate ?? null,
      filter?.voucherType ?? null,
      filter?.accountId ?? null,
      filter?.currency ?? null,
      filter?.limit ?? 200,
      user?.id ?? null,
    ],
    queryFn: () => fetchPlatformFinanceJournals(filter),
    enabled: enabled && Boolean(user),
  })
}

export function usePlatformAccountLedger(
  filter: {
    accountId: string
    fromDate?: string | null
    toDate?: string | null
    currency?: string | null
  },
  enabled = true,
) {
  const { user } = useAuth()
  return useQuery({
    queryKey: [
      'platform',
      'finance',
      'ledger',
      filter.accountId,
      filter.fromDate ?? null,
      filter.toDate ?? null,
      filter.currency ?? null,
      user?.id ?? null,
    ],
    queryFn: () => fetchPlatformAccountLedger(filter),
    enabled: enabled && Boolean(user) && Boolean(filter.accountId),
  })
}

export function usePlatformTrialBalance(
  filter?: {
    fromDate?: string | null
    asOfDate?: string | null
    currency?: string | null
  },
  enabled = true,
) {
  const { user } = useAuth()
  return useQuery({
    queryKey: [
      'platform',
      'finance',
      'trial-balance',
      filter?.fromDate ?? null,
      filter?.asOfDate ?? null,
      filter?.currency ?? null,
      user?.id ?? null,
    ],
    queryFn: () => fetchPlatformTrialBalance(filter),
    enabled: enabled && Boolean(user),
  })
}

export function usePlatformStatements(
  filter?: {
    fromDate?: string | null
    asOfDate?: string | null
    currency?: string | null
  },
  enabled = true,
) {
  const { user } = useAuth()
  return useQuery({
    queryKey: [
      'platform',
      'finance',
      'statements',
      filter?.fromDate ?? null,
      filter?.asOfDate ?? null,
      filter?.currency ?? null,
      user?.id ?? null,
    ],
    queryFn: () => fetchPlatformStatements(filter),
    enabled: enabled && Boolean(user),
  })
}

export function usePlatformCashFlow(
  filter?: {
    fromDate?: string | null
    toDate?: string | null
    currency?: string | null
  },
  enabled = true,
) {
  const { user } = useAuth()
  return useQuery({
    queryKey: [
      'platform',
      'finance',
      'cash-flow',
      filter?.fromDate ?? null,
      filter?.toDate ?? null,
      filter?.currency ?? null,
      user?.id ?? null,
    ],
    queryFn: () => fetchPlatformCashFlow(filter),
    enabled: enabled && Boolean(user),
  })
}

export function usePlatformTaxSummary(
  filter?: {
    fromDate?: string | null
    toDate?: string | null
    currency?: string | null
  },
  enabled = true,
) {
  const { user } = useAuth()
  return useQuery({
    queryKey: [
      'platform',
      'finance',
      'tax-summary',
      filter?.fromDate ?? null,
      filter?.toDate ?? null,
      filter?.currency ?? null,
      user?.id ?? null,
    ],
    queryFn: () => fetchPlatformTaxSummary(filter),
    enabled: enabled && Boolean(user),
  })
}

export function usePlatformFinanceLockDate(enabled = true) {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['platform', 'finance', 'lock-date', user?.id ?? null],
    queryFn: fetchPlatformFinanceLockDate,
    enabled: enabled && Boolean(user),
  })
}

export function usePlatformFinanceBills(
  filter?: {
    status?: PlatformBillStatus | null
    limit?: number
  },
  enabled = true,
) {
  const { user } = useAuth()
  return useQuery({
    queryKey: [
      'platform',
      'finance',
      'bills',
      filter?.status ?? null,
      filter?.limit ?? 200,
      user?.id ?? null,
    ],
    queryFn: () => fetchPlatformFinanceBills(filter),
    enabled: enabled && Boolean(user),
  })
}

export function usePlatformFinanceReceivables(
  filter?: {
    status?: PlatformBillStatus | null
    limit?: number
  },
  enabled = true,
) {
  const { user } = useAuth()
  return useQuery({
    queryKey: [
      'platform',
      'finance',
      'receivables',
      filter?.status ?? null,
      filter?.limit ?? 200,
      user?.id ?? null,
    ],
    queryFn: () => fetchPlatformFinanceReceivables(filter),
    enabled: enabled && Boolean(user),
  })
}

export function usePlatformFinancePayments(
  filter?: {
    status?: PlatformPaymentStatus | null
    organizationId?: string | null
    limit?: number
  },
  enabled = true,
) {
  const { user } = useAuth()
  return useQuery({
    queryKey: [
      'platform',
      'finance',
      'payments',
      filter?.status ?? null,
      filter?.organizationId ?? null,
      filter?.limit ?? 200,
      user?.id ?? null,
    ],
    queryFn: () => fetchPlatformFinancePayments(filter),
    enabled: enabled && Boolean(user),
    refetchInterval: 30_000,
  })
}
