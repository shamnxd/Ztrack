import { PageHeader } from '@/components/ui'
import { PayablesReceivablesSection } from '@/features/platform/components/PayablesReceivablesSection'
import { usePlatformFinanceMeta } from '@/features/platform/usePlatformFinanceMeta'

/** Focused AP bills and AR invoices workspace for the platform. */
export function AdminFinancePayablesPage() {
  const { accountList, partnerList, primaryCurrency, invalidateAll } = usePlatformFinanceMeta({
    includeInactiveAccounts: true,
  })

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Payables & receivables"
        description="Track unpaid vendor bills (AP), agency/client invoices (AR), settlements, and overdue balances."
      />

      <PayablesReceivablesSection
        accounts={accountList}
        partners={partnerList}
        defaultCurrency={primaryCurrency}
        onChanged={invalidateAll}
      />
    </div>
  )
}
