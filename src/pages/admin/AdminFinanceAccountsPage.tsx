import { useState } from 'react'
import { useNavigate } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import { PageHeader, SkeletonTable } from '@/components/ui'
import { ChartOfAccountsSection } from '@/features/platform/components/ChartOfAccountsSection'
import { AccountUpsertDialog } from '@/features/platform/components/PlatformFinanceDialogs'
import { usePlatformFinanceMeta } from '@/features/platform/usePlatformFinanceMeta'
import type { PlatformFinanceAccountRow } from '@/types/database'

/** Focused Chart of Accounts directory for the platform. */
export function AdminFinanceAccountsPage() {
  const navigate = useNavigate()
  const { accountsQuery, accountList, primaryCurrency, invalidateAll } = usePlatformFinanceMeta({
    includeInactiveAccounts: true,
  })

  const [accountModalOpen, setAccountModalOpen] = useState(false)
  const [editingAccount, setEditingAccount] = useState<PlatformFinanceAccountRow | null>(null)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Chart of accounts"
        description="Manage Asset, Liability, Equity, Income, and Expense ledger accounts for double-entry accounting."
      />

      {accountsQuery.isLoading ? (
        <SkeletonTable rows={6} columns={5} />
      ) : accountsQuery.isError ? (
        <ErrorState error={accountsQuery.error} onRetry={() => void accountsQuery.refetch()} />
      ) : (
        <ChartOfAccountsSection
          accounts={accountList}
          onAddAccount={() => {
            setEditingAccount(null)
            setAccountModalOpen(true)
          }}
          onEditAccount={(acct) => {
            setEditingAccount(acct)
            setAccountModalOpen(true)
          }}
          onOpenLedger={(accountId) =>
            void navigate(
              `${paths.adminFinanceReports}?view=ledger&accountId=${encodeURIComponent(accountId)}`,
            )
          }
        />
      )}

      <AccountUpsertDialog
        open={accountModalOpen}
        account={editingAccount}
        defaultCurrency={primaryCurrency}
        onOpenChange={setAccountModalOpen}
        onSaved={invalidateAll}
      />
    </div>
  )
}
