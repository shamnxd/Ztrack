import { useSearchParams } from 'react-router-dom'

import { PageHeader } from '@/components/ui'
import {
  AccountingReportsSection,
  type CaReportView,
} from '@/features/platform/components/AccountingReportsSection'
import { usePlatformFinanceMeta } from '@/features/platform/usePlatformFinanceMeta'

const VALID_VIEWS: ReadonlySet<CaReportView> = new Set([
  'pnl_bs',
  'cash_flow_tax',
  'trial_balance',
  'ledger',
  'journals',
])

/** Focused CA & double-entry accounting reports workspace. */
export function AdminFinanceReportsPage() {
  const [searchParams] = useSearchParams()
  const { accountList, partnerList, availableCurrencies, invalidateAll } = usePlatformFinanceMeta({
    includeInactiveAccounts: true,
  })

  const requestedView = searchParams.get('view') as CaReportView | null
  const initialView: CaReportView =
    requestedView && VALID_VIEWS.has(requestedView) ? requestedView : 'pnl_bs'
  const initialAccountId = searchParams.get('accountId') ?? ''

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Accounting reports"
        description="Profit & Loss, Balance Sheet, Cash Flow, Tax Summary, Trial Balance, Account Ledger statements, Journals, and Period Lock."
      />

      <AccountingReportsSection
        key={`${initialView}-${initialAccountId}`}
        accounts={accountList}
        partners={partnerList}
        currencies={availableCurrencies}
        initialView={initialView}
        initialLedgerAccountId={initialAccountId}
        onChanged={invalidateAll}
      />
    </div>
  )
}
