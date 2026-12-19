import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronRight,
  FileSpreadsheet,
  Landmark,
  ReceiptText,
  Shield,
  TrendingUp,
  Wallet,
} from 'lucide-react'
import { useMemo } from 'react'
import { Link } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { Skeleton } from '@/components/ui'
import { useExpenseSummary } from '@/features/expenses/queries'
import { arDaysPastDue, sumByCurrency } from '@/features/finance/domain'
import { useApBills, useDepositLedger, useInvoices } from '@/features/finance/queries'
import { useReceiptsPage } from '@/features/finance/receipts'
import { useDueObligations } from '@/features/financing/queries'
import { resolvePeriod } from '@/features/overview/period'
import {
  useOrganization,
  usePermission,
  usePlanFeature,
} from '@/features/workspace/workspace-context'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatMoney } from '@/lib/money/money'
import { cn } from '@/lib/utils/cn'
import type { RentalBoardEntry } from '@/types/database'

export interface MobileMoneyHubProps {
  rows: readonly RentalBoardEntry[]
  overpayments: readonly RentalBoardEntry[]
  isLoading: boolean
  canCollect: boolean
  locale: string
  now: Date
}

export function MobileMoneyHub({ rows, isLoading, locale, now }: MobileMoneyHubProps) {
  const { t } = useAppTranslation()
  const organization = useOrganization()

  const canViewPayments = usePermission('payments.view')
  const canViewInvoices = usePermission('invoices.view')
  const canViewExpenses = usePermission('expenses.view')
  const canViewPayables = usePermission('payables.view')
  const canViewFinancing = usePermission('financing.view')
  const canViewReports = usePermission('reports.view')
  const hasInvoices = usePlanFeature('invoices')
  const hasExpenses = usePlanFeature('expenses')
  const hasPayables = usePlanFeature('accounts_payable')
  const hasFinancing = usePlanFeature('financing')
  const hasReceipts = usePlanFeature('finance_receipts')

  const showPayables = hasPayables && canViewPayables
  const showExpenses = hasExpenses && canViewExpenses
  const showInvoices = hasInvoices && canViewInvoices
  const showReceived = hasReceipts && canViewPayments
  const showDeposits = canViewPayments
  const showFinancing = hasFinancing && canViewFinancing

  const monthPeriod = useMemo(
    () => resolvePeriod('this-month', organization.time_zone),
    [organization.time_zone],
  )

  const depositsQuery = useDepositLedger(showDeposits)
  const receiptsQuery = useReceiptsPage({ page: 1, pageSize: 30 }, showReceived)
  const invoicesQuery = useInvoices(showInvoices)
  const expensesSummaryQuery = useExpenseSummary(
    monthPeriod.from.toISOString(),
    monthPeriod.to.toISOString(),
    showExpenses,
  )
  const payablesQuery = useApBills(showPayables)
  const financingDueQuery = useDueObligations(30, showFinancing)

  const defaultCurrency = organization.default_currency
  const money = (minor: number, currency = defaultCurrency) =>
    formatMoney(minor, currency, { locale })

  const formatCurrencyMap = (map: ReadonlyMap<string, number>) => {
    if (map.size === 0) return money(0)
    return Array.from(map.entries())
      .map(([curr, amt]) => formatMoney(amt, curr, { locale }))
      .join(' · ')
  }

  const receivableSummary = useMemo(() => {
    let totalPrimary = 0
    let overdueCount = 0
    for (const r of rows) {
      if (r.currency === defaultCurrency) totalPrimary += r.balance_due_minor
      if (arDaysPastDue(r, now) > 0) overdueCount += 1
    }
    return { totalPrimary, overdueCount }
  }, [rows, defaultCurrency, now])

  const openPayables = useMemo(
    () =>
      (payablesQuery.data ?? []).filter(
        (b) => b.voided_at === null && b.balance_due_minor > 0 && b.status !== 'voided',
      ),
    [payablesQuery.data],
  )
  const unpaidPayablesMap = useMemo(
    () => sumByCurrency(openPayables, (b) => b.balance_due_minor),
    [openPayables],
  )

  const expensesThisMonthMap = useMemo(() => {
    const map = new Map<string, number>()
    for (const row of expensesSummaryQuery.data ?? []) {
      map.set(row.currency, (map.get(row.currency) ?? 0) + row.total_minor)
    }
    return map
  }, [expensesSummaryQuery.data])

  const receiptsRows = useMemo(() => receiptsQuery.data?.rows ?? [], [receiptsQuery.data?.rows])
  const receiptsTotalCount = receiptsQuery.data?.total ?? receiptsRows.length
  const receiptsTotals = useMemo(
    () => sumByCurrency(receiptsRows, (rc) => rc.amount_minor),
    [receiptsRows],
  )

  const depositsRows = useMemo(() => depositsQuery.data ?? [], [depositsQuery.data])
  const depositsTotals = useMemo(
    () => sumByCurrency(depositsRows, (d) => d.deposit_held_minor),
    [depositsRows],
  )

  const invoicesList = useMemo(() => invoicesQuery.data ?? [], [invoicesQuery.data])
  const unpaidInvoicesCount = useMemo(
    () =>
      invoicesList.filter(
        (inv) => inv.status !== 'paid' && inv.status !== 'voided' && !inv.voided_at,
      ).length,
    [invoicesList],
  )

  const financingDueCount = (financingDueQuery.data ?? []).length

  const overviewRows: ReadonlyArray<{
    key: string
    label: string
    subtitle: string
    amount: string
    amountTone?: string
    icon: typeof ArrowDownLeft
    iconCls: string
    to: string
    loading?: boolean
  }> = [
    {
      key: 'receivables',
      label: t('nav.items.receivables'),
      subtitle:
        receivableSummary.overdueCount > 0
          ? `${receivableSummary.overdueCount} overdue · ${rows.length} open`
          : `${rows.length} contract${rows.length === 1 ? '' : 's'} due`,
      amount: money(receivableSummary.totalPrimary),
      amountTone: receivableSummary.overdueCount > 0 ? 'text-critical-600' : 'text-ink',
      icon: ArrowDownLeft,
      iconCls: 'bg-positive-50 text-positive-700',
      to: `${paths.receivables}?view=receivables`,
      loading: isLoading,
    },
    ...(showPayables
      ? [
          {
            key: 'payables',
            label: t('nav.items.payables'),
            subtitle:
              openPayables.length > 0
                ? `${openPayables.length} open bill${openPayables.length === 1 ? '' : 's'}`
                : 'All vendor bills settled',
            amount: formatCurrencyMap(unpaidPayablesMap),
            amountTone: openPayables.length > 0 ? 'text-caution-700' : 'text-ink',
            icon: ArrowUpRight,
            iconCls: 'bg-caution-50 text-caution-700',
            to: paths.payables,
            loading: payablesQuery.isPending,
          },
        ]
      : []),
    ...(showExpenses
      ? [
          {
            key: 'expenses',
            label: t('nav.items.expenses'),
            subtitle: 'This month',
            amount: formatCurrencyMap(expensesThisMonthMap),
            icon: Wallet,
            iconCls: 'bg-surface-inset text-ink-muted',
            to: paths.expenses,
            loading: expensesSummaryQuery.isPending,
          },
        ]
      : []),
    ...(showReceived
      ? [
          {
            key: 'received',
            label: t('nav.items.receipts'),
            subtitle: `${receiptsTotalCount} recent receipt${receiptsTotalCount === 1 ? '' : 's'}`,
            amount: formatCurrencyMap(receiptsTotals),
            amountTone: 'text-positive-700',
            icon: ReceiptText,
            iconCls: 'bg-positive-50 text-positive-700',
            to: paths.receipts,
            loading: receiptsQuery.isPending,
          },
        ]
      : []),
    ...(showDeposits
      ? [
          {
            key: 'deposits',
            label: t('nav.items.deposits'),
            subtitle:
              depositsRows.length > 0
                ? `${depositsRows.length} held in escrow`
                : 'No held deposits',
            amount: formatCurrencyMap(depositsTotals),
            icon: Shield,
            iconCls: 'bg-brand-50 text-brand-800',
            to: paths.deposits,
            loading: depositsQuery.isPending,
          },
        ]
      : []),
    ...(showFinancing
      ? [
          {
            key: 'financing',
            label: t('nav.items.financing'),
            subtitle:
              financingDueCount > 0
                ? `${financingDueCount} installment${financingDueCount === 1 ? '' : 's'} due soon`
                : 'Loans & lease obligations',
            amount: financingDueCount > 0 ? `${financingDueCount} due` : 'Active',
            icon: Landmark,
            iconCls: 'bg-surface-inset text-ink-muted',
            to: paths.financing,
            loading: financingDueQuery.isPending,
          },
        ]
      : []),
    ...(showInvoices
      ? [
          {
            key: 'invoices',
            label: t('nav.items.invoices'),
            subtitle:
              unpaidInvoicesCount > 0
                ? `${invoicesList.length} issued · ${unpaidInvoicesCount} unpaid`
                : `${invoicesList.length} issued`,
            amount: unpaidInvoicesCount > 0 ? `${unpaidInvoicesCount} unpaid` : 'All paid',
            icon: FileSpreadsheet,
            iconCls: 'bg-surface-inset text-ink-muted',
            to: paths.invoices,
            loading: invoicesQuery.isPending,
          },
        ]
      : []),
  ]

  return (
    <div className="space-y-4 pb-6">
      {/* Header row with Reports button */}
      <div className="flex items-center justify-between gap-2 px-1">
        <h1 className="text-ink text-[24px] leading-tight font-bold tracking-[-0.02em]">
          {t('nav.groups.finance')}
        </h1>
        {canViewReports ? (
          <Link
            to={paths.reports}
            className="bg-surface border-line/60 text-ink inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-[13px] font-semibold shadow-sm"
          >
            <TrendingUp className="size-4" aria-hidden="true" />
            <span>{t('nav.items.reports')}</span>
          </Link>
        ) : null}
      </div>

      {/* Finance Overview Summary List */}
      <div className="mobile-v2-card divide-line divide-y overflow-hidden rounded-[16px]">
        {overviewRows.map((item) => {
          const Icon = item.icon
          return (
            <Link
              key={item.key}
              to={item.to}
              className="active:bg-surface-muted flex min-h-[58px] items-center gap-3 px-3.5 py-2.5"
            >
              <div
                className={cn(
                  'flex size-9 shrink-0 items-center justify-center rounded-[10px]',
                  item.iconCls,
                )}
              >
                <Icon className="size-[18px]" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-ink truncate text-[13.5px] font-semibold">{item.label}</p>
                <p className="text-ink-muted truncate text-[12px]">{item.subtitle}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {item.loading ? (
                  <Skeleton className="h-4 w-16" />
                ) : (
                  <span
                    data-numeric=""
                    className={cn('text-[13.5px] font-semibold', item.amountTone ?? 'text-ink')}
                  >
                    {item.amount}
                  </span>
                )}
                <ChevronRight className="text-ink-subtle size-4 shrink-0 rtl:rotate-180" />
              </div>
            </Link>
          )
        })}
      </div>
    </div>
  )
}
