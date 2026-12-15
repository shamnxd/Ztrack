import { Plus, Wallet } from 'lucide-react'
import { Link } from 'react-router-dom'

import { expenseDetailPath, paths } from '@/app/routes/paths'
import { ButtonLink, Card, CardBody, CardHeader, Skeleton } from '@/components/ui'
import { useApBills } from '@/features/finance/queries'
import { usePermission } from '@/features/workspace/workspace-context'
import { formatDate } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatMoney } from '@/lib/money/money'

import { useExpenseList, useRentalExpenseSummary } from '../queries'

export interface RentalCostPanelProps {
  rentalId: string
  locale: string
  canRecord: boolean
  currency?: string
  commissionAmountMinor?: number
  commissionPayeeName?: string | null
  hasPayables?: boolean
}

/**
 * What this hire cost the agency.
 *
 * Deliberately not inside Charges, and deliberately not styled like it. A
 * charge is money the customer owes; a cost is money the agency spent. Putting
 * a valet or a toll into the contract total because it happened during the hire
 * would bill the customer for something nobody agreed to — so this panel adds
 * to nothing on the contract and says as much.
 */
export function RentalCostPanel({
  rentalId,
  locale,
  canRecord,
  currency,
  commissionAmountMinor = 0,
  commissionPayeeName,
  hasPayables = false,
}: RentalCostPanelProps) {
  const { t } = useAppTranslation()
  const canViewPayables = usePermission('payables.view')
  const summaryQuery = useRentalExpenseSummary(rentalId)
  const listQuery = useExpenseList({ rentalId, status: 'recorded', sort: 'date', pageSize: 20 })
  const apBillsQuery = useApBills(
    Boolean(hasPayables && canViewPayables && commissionAmountMinor > 0),
  )

  const summary = summaryQuery.data ?? []
  const expenses = listQuery.data?.rows ?? []
  const commissionBill =
    (apBillsQuery.data ?? []).find((b) => b.rental_id === rentalId && b.status !== 'voided') ?? null
  const recordedCommissionMinor = expenses
    .filter((expense) => expense.category_system_key === 'commission')
    .reduce((sum, expense) => sum + expense.amount_minor, 0)
  const pendingCommissionMinor = commissionBill
    ? Math.max(0, commissionBill.balance_due_minor)
    : apBillsQuery.isLoading
      ? 0
      : Math.max(0, commissionAmountMinor - recordedCommissionMinor)
  const pendingCurrency = commissionBill?.currency ?? currency ?? summary[0]?.currency ?? 'USD'

  return (
    <Card className="border-dashed">
      <CardHeader
        title={t('workspace.extra.expensesDeep.agencyCostsTitle')}
        description={t('workspace.extra.expensesDeep.agencyCostsDesc')}
        actions={
          canRecord ? (
            <ButtonLink
              variant="ghost"
              size="sm"
              leadingIcon={<Plus />}
              to={`${paths.expenseNew}?rental=${rentalId}`}
            >
              {t('workspace.extra.expensesDeep.addCostBtn')}
            </ButtonLink>
          ) : null
        }
      />

      <CardBody>
        {summaryQuery.isPending || listQuery.isPending ? (
          <div className="space-y-2">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        ) : expenses.length === 0 && pendingCommissionMinor === 0 ? (
          <p className="text-ink-subtle flex items-center gap-2 text-[0.8125rem]">
            <Wallet className="size-3.5 shrink-0" aria-hidden="true" />
            {t('workspace.extra.expensesDeep.nothingRecordedAgainstHire')}
          </p>
        ) : (
          <div className="space-y-3">
            {expenses.length > 0 ? (
              <>
                <ul className="divide-line divide-y">
                  {expenses.map((expense) => (
                    <li key={expense.id} className="flex items-center gap-3 py-2">
                      <span className="flex min-w-0 flex-1 flex-col">
                        <Link
                          to={expenseDetailPath(expense.id)}
                          className="text-ink block truncate text-[0.8125rem] hover:underline"
                        >
                          {expense.description ?? t('workspace.extra.expensesDeep.untitledCost')}
                        </Link>
                        <span className="text-ink-subtle block truncate text-[0.6875rem]">
                          {expense.category_name} ·{' '}
                          {formatDate(new Date(`${expense.incurred_on}T00:00:00Z`), {
                            locale,
                            timeZone: 'UTC',
                          })}
                          {expense.vendor_name ? ` · ${expense.vendor_name}` : ''}
                        </span>
                      </span>
                      <span
                        data-numeric=""
                        className="text-ink shrink-0 text-[0.8125rem] whitespace-nowrap"
                      >
                        {formatMoney(expense.amount_minor, expense.currency, { locale })}
                      </span>
                    </li>
                  ))}
                </ul>

                {/* One line per currency: two are never added together. */}
                <dl className="border-line space-y-1 border-t pt-2">
                  {summary.map((row) => (
                    <div key={row.currency} className="flex items-center justify-between gap-3">
                      <dt className="text-ink-muted text-[0.8125rem]">
                        {summary.length > 1
                          ? t('workspace.extra.expensesDeep.costToAgencyCurrencyLabel', {
                              currency: row.currency,
                            })
                          : t('workspace.extra.expensesDeep.costToAgencyLabel')}
                      </dt>
                      <dd data-numeric="" className="text-ink text-[0.8125rem] font-semibold">
                        {formatMoney(row.total_minor, row.currency, { locale })}
                      </dd>
                    </div>
                  ))}
                </dl>
              </>
            ) : null}

            {pendingCommissionMinor > 0 ? (
              <div className="bg-surface-muted border-line flex flex-wrap items-center justify-between gap-3 rounded-md border px-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-ink text-[0.8125rem] font-medium">
                    {t('workspace.extra.expensesDeep.pendingCommissionLabel')}
                    {commissionPayeeName ? ` (${commissionPayeeName})` : ''}
                  </p>
                  <p className="text-ink-subtle text-[0.6875rem]">
                    {t('workspace.extra.expensesDeep.pendingCommissionHint')}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span data-numeric="" className="text-ink text-[0.8125rem] font-semibold">
                    {formatMoney(pendingCommissionMinor, pendingCurrency, { locale })}
                  </span>
                  {hasPayables && canViewPayables ? (
                    <ButtonLink variant="secondary" size="sm" to={paths.payables}>
                      {t('workspace.extra.expensesDeep.viewPayablesBtn')}
                    </ButtonLink>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        )}
      </CardBody>
    </Card>
  )
}
