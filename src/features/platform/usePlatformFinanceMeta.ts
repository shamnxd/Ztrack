import { useQueryClient } from '@tanstack/react-query'
import { useMemo } from 'react'

import {
  usePlatformFinanceAccounts,
  usePlatformFinancePartners,
  usePlatformFinanceSummary,
} from './queries'

/**
 * Shared loader and currency resolver for all Platform Finance sub-pages.
 */
export function usePlatformFinanceMeta(options?: {
  readonly includeInactiveAccounts?: boolean
  readonly loadSummary?: boolean
}) {
  const client = useQueryClient()
  const includeInactive = options?.includeInactiveAccounts ?? false
  const loadSummary = options?.loadSummary ?? false

  const summary = usePlatformFinanceSummary()
  const accountsQuery = usePlatformFinanceAccounts(includeInactive)
  const partnersQuery = usePlatformFinancePartners()

  const summaryRows = useMemo(
    () => (loadSummary ? (summary.data ?? []) : []),
    [loadSummary, summary.data],
  )
  const accountList = useMemo(() => accountsQuery.data ?? [], [accountsQuery.data])
  const partnerList = useMemo(() => partnersQuery.data ?? [], [partnersQuery.data])

  const availableCurrencies = useMemo(() => {
    const set = new Set<string>()
    for (const row of summary.data ?? []) set.add(row.currency)
    for (const acct of accountList) {
      if (acct.default_currency) set.add(acct.default_currency)
      for (const b of acct.balances) set.add(b.currency)
    }
    return set.size > 0 ? Array.from(set) : ['INR']
  }, [summary.data, accountList])

  const primaryCurrency =
    summaryRows[0]?.currency ??
    summary.data?.[0]?.currency ??
    partnerList[0]?.balances[0]?.currency ??
    availableCurrencies[0] ??
    'INR'

  const invalidateAll = () => client.invalidateQueries({ queryKey: ['platform'] })

  return {
    summary,
    accountsQuery,
    partnersQuery,
    summaryRows,
    accountList,
    partnerList,
    availableCurrencies,
    primaryCurrency,
    invalidateAll,
  }
}
