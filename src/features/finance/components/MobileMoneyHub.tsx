import {
  ChevronRight,
  CreditCard,
  FileSpreadsheet,
  Plus,
  ReceiptText,
  Search,
  Shield,
  Wallet,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import { paths, rentalDetailPath } from '@/app/routes/paths'
import { useMobileShellActions } from '@/components/layout/mobile-shell-context'
import { Skeleton } from '@/components/ui'
import { arDaysPastDue, sumByCurrency } from '@/features/finance/domain'
import { useDepositLedger } from '@/features/finance/queries'
import { useReceiptsPage } from '@/features/finance/receipts'
import { MobileRecordPaymentSheet } from '@/features/finance/components/MobileRecordPaymentSheet'
import {
  useOrganization,
  usePermission,
  usePlanFeature,
} from '@/features/workspace/workspace-context'
import { formatDate } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatMoney } from '@/lib/money/money'
import { cn } from '@/lib/utils/cn'
import type { RentalBoardEntry } from '@/types/database'

type MoneyTab = 'collect' | 'received' | 'deposits'

export interface MobileMoneyHubProps {
  rows: readonly RentalBoardEntry[]
  isLoading: boolean
  canCollect: boolean
  locale: string
  now: Date
}

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'C'
  if (parts.length === 1) return (parts[0]?.slice(0, 2) ?? 'C').toUpperCase()
  return `${parts[0]?.[0] ?? ''}${parts[parts.length - 1]?.[0] ?? ''}`.toUpperCase()
}

export function MobileMoneyHub({ rows, isLoading, canCollect, locale, now }: MobileMoneyHubProps) {
  const { t } = useAppTranslation()
  const organization = useOrganization()
  const { openSearchSheet } = useMobileShellActions()
  const canViewInvoices = usePermission('invoices.view')
  const canViewExpenses = usePermission('expenses.view')
  const canViewPayables = usePermission('payables.view')
  const hasInvoices = usePlanFeature('invoices')
  const hasExpenses = usePlanFeature('expenses')
  const hasPayables = usePlanFeature('accounts_payable')

  const [tab, setTab] = useState<MoneyTab>('collect')
  const [collectTarget, setCollectTarget] = useState<RentalBoardEntry | null>(null)

  const depositsQuery = useDepositLedger()
  const receiptsQuery = useReceiptsPage({ page: 1, pageSize: 20 })

  const defaultCurrency = organization.default_currency
  const money = (minor: number, currency = defaultCurrency) =>
    formatMoney(minor, currency, { locale })

  // Hero breakdown in agency's primary currency, plus secondary currencies note
  const breakdown = useMemo(() => {
    const primaryRows = rows.filter((r) => r.currency === defaultCurrency)
    const secondaryMap = sumByCurrency(
      rows.filter((r) => r.currency !== defaultCurrency),
      (r) => r.balance_due_minor,
    )

    let overdueMinor = 0
    let dueNowMinor = 0
    let laterMinor = 0
    for (const r of primaryRows) {
      const daysPast = arDaysPastDue(r, now)
      if (daysPast > 0) overdueMinor += r.balance_due_minor
      else if (new Date(r.ends_at).getTime() - now.getTime() <= 2 * 86_400_000) {
        dueNowMinor += r.balance_due_minor
      } else {
        laterMinor += r.balance_due_minor
      }
    }
    const totalPrimary = overdueMinor + dueNowMinor + laterMinor

    const sortedCollectNext = [...rows].sort(
      (a, b) =>
        arDaysPastDue(b, now) - arDaysPastDue(a, now) || b.balance_due_minor - a.balance_due_minor,
    )

    return {
      totalPrimary,
      overdueMinor,
      dueNowMinor,
      laterMinor,
      secondaryMap,
      sortedCollectNext,
    }
  }, [rows, defaultCurrency, now])

  const depositsRows = useMemo(() => depositsQuery.data ?? [], [depositsQuery.data])
  const depositsTotals = useMemo(
    () => sumByCurrency(depositsRows, (d) => d.deposit_held_minor),
    [depositsRows],
  )
  const receiptsRows = receiptsQuery.data?.rows ?? []

  const totalDenominator = Math.max(breakdown.totalPrimary, 1)
  const overduePct = (breakdown.overdueMinor / totalDenominator) * 100
  const dueNowPct = (breakdown.dueNowMinor / totalDenominator) * 100
  const laterPct = Math.max(100 - overduePct - dueNowPct, 0)

  return (
    <div className="space-y-4 pb-6">
      {/* Top right circular action icons */}
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={openSearchSheet}
          aria-label={t('common.search', { defaultValue: 'Search' })}
          className="bg-surface border-line/60 text-ink flex size-10 items-center justify-center rounded-full border shadow-sm"
        >
          <Search className="size-[19px]" aria-hidden="true" />
        </button>
        {canCollect ? (
          <Link
            to={paths.receiptNew}
            aria-label="New receipt"
            className="bg-surface border-line/60 text-ink flex size-10 items-center justify-center rounded-full border shadow-sm"
          >
            <Plus className="size-[19px]" aria-hidden="true" />
          </Link>
        ) : null}
      </div>

      {/* Large Title */}
      <div className="px-1">
        <h1 className="text-ink text-[32px] leading-[1.15] font-bold tracking-[-0.025em]">Money</h1>
      </div>

      {/* 3-tab segmented control */}
      <div className="bg-surface-inset grid grid-cols-3 gap-0.5 rounded-[11px] p-0.5">
        <button
          type="button"
          onClick={() => setTab('collect')}
          className={cn(
            'rounded-[9px] px-2 py-[7px] text-center text-[14px] transition-all',
            tab === 'collect'
              ? 'bg-surface text-ink font-semibold shadow-sm'
              : 'text-ink-muted font-medium',
          )}
        >
          To collect
        </button>
        <button
          type="button"
          onClick={() => setTab('received')}
          className={cn(
            'rounded-[9px] px-2 py-[7px] text-center text-[14px] transition-all',
            tab === 'received'
              ? 'bg-surface text-ink font-semibold shadow-sm'
              : 'text-ink-muted font-medium',
          )}
        >
          Received
        </button>
        <button
          type="button"
          onClick={() => setTab('deposits')}
          className={cn(
            'rounded-[9px] px-2 py-[7px] text-center text-[14px] transition-all',
            tab === 'deposits'
              ? 'bg-surface text-ink font-semibold shadow-sm'
              : 'text-ink-muted font-medium',
          )}
        >
          Deposits
        </button>
      </div>

      {/* TAB 1 · TO COLLECT */}
      {tab === 'collect' ? (
        <div className="space-y-4">
          {/* Hero Balance Card */}
          <div className="mobile-v2-card space-y-3 rounded-[20px] p-4.5">
            <p className="text-ink-subtle text-[14px] font-medium">Outstanding from customers</p>
            {isLoading ? (
              <Skeleton className="h-10 w-44" />
            ) : (
              <p
                data-numeric=""
                className="text-ink text-[34px] leading-none font-bold tracking-[-0.025em]"
              >
                {money(breakdown.totalPrimary)}
              </p>
            )}

            {/* Aging bar */}
            <div className="bg-surface-inset flex h-2 w-full gap-0.5 overflow-hidden rounded-full">
              {breakdown.overdueMinor > 0 ? (
                <div className="h-full bg-[#c3352b]" style={{ width: `${overduePct}%` }} />
              ) : null}
              {breakdown.dueNowMinor > 0 ? (
                <div className="h-full bg-[#a9620a]" style={{ width: `${dueNowPct}%` }} />
              ) : null}
              {breakdown.laterMinor > 0 ? (
                <div className="h-full bg-[#2a5bd7] opacity-45" style={{ width: `${laterPct}%` }} />
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[13px]">
              <span className="text-ink-muted inline-flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-[#c3352b]" />
                Overdue {money(breakdown.overdueMinor)}
              </span>
              <span className="text-ink-muted inline-flex items-center gap-1.5">
                <span className="size-2 rounded-full bg-[#a9620a]" />
                Due now {money(breakdown.dueNowMinor)}
              </span>
              {breakdown.laterMinor > 0 ? (
                <span className="text-ink-muted inline-flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-[#2a5bd7]/45" />
                  Later {money(breakdown.laterMinor)}
                </span>
              ) : null}
            </div>

            {breakdown.secondaryMap.size > 0 ? (
              <p className="border-line text-ink-subtle border-t pt-2.5 text-[13px]">
                +{' '}
                {Array.from(breakdown.secondaryMap.entries())
                  .map(([curr, amt]) => formatMoney(amt, curr, { locale }))
                  .join(' · ')}{' '}
                in other currencies
              </p>
            ) : null}
          </div>

          {/* Collect next grouped list */}
          <section className="space-y-2">
            <p className="text-ink-subtle px-1 text-[13px] font-semibold tracking-[0.52px] uppercase">
              Collect next
            </p>
            <div className="mobile-v2-card divide-line divide-y overflow-hidden rounded-[18px]">
              {isLoading ? (
                <div className="space-y-3 p-4">
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                </div>
              ) : breakdown.sortedCollectNext.length === 0 ? (
                <div className="px-4 py-6 text-center">
                  <p className="text-ink text-[15px] font-semibold">All settled</p>
                  <p className="text-ink-muted mt-0.5 text-[13.5px]">
                    No customers currently owe a balance.
                  </p>
                </div>
              ) : (
                breakdown.sortedCollectNext.map((row) => {
                  const daysPast = arDaysPastDue(row, now)
                  const isLate = daysPast > 0
                  return (
                    <div key={row.id} className="flex min-h-[64px] items-center gap-3 px-4 py-3">
                      <div
                        className={cn(
                          'flex size-[42px] shrink-0 items-center justify-center rounded-full text-[15px] font-semibold',
                          isLate
                            ? 'bg-[#fbeaea] text-[#a83a32] dark:bg-critical-500/20 dark:text-critical-200'
                            : 'bg-[#e9f4ef] text-[#17704f] dark:bg-success-500/20 dark:text-success-200',
                        )}
                      >
                        {getInitials(row.customer_name)}
                      </div>

                      <Link to={rentalDetailPath(row.id)} className="min-w-0 flex-1">
                        <p className="text-ink truncate text-[16px] font-semibold">
                          {row.customer_name}
                        </p>
                        <p className="truncate text-[13.5px]">
                          {isLate ? (
                            <span className="text-critical-600 dark:text-critical-400">
                              {daysPast} {daysPast === 1 ? 'day' : 'days'} overdue
                            </span>
                          ) : (
                            <span className="text-ink-muted">
                              Due{' '}
                              {formatDate(new Date(row.ends_at), {
                                locale,
                                timeZone: organization.time_zone,
                              })}
                            </span>
                          )}
                          <span className="text-ink-muted"> · {row.vehicle_model}</span>
                        </p>
                      </Link>

                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <span data-numeric="" className="text-ink text-[15.5px] font-semibold">
                          {money(row.balance_due_minor, row.currency)}
                        </span>
                        {canCollect ? (
                          <button
                            type="button"
                            onClick={() => setCollectTarget(row)}
                            className="inline-flex h-[22px] items-center rounded-full bg-[#ebf0fc] px-2.5 text-[12.5px] font-semibold text-[#1e46b0] dark:bg-brand-500/20 dark:text-brand-200"
                          >
                            Collect
                          </button>
                        ) : null}
                      </div>
                    </div>
                  )
                })
              )}
            </div>
          </section>
        </div>
      ) : null}

      {/* TAB 2 · RECEIVED */}
      {tab === 'received' ? (
        <div className="space-y-3">
          <div className="mobile-v2-card divide-line divide-y overflow-hidden rounded-[18px]">
            {receiptsQuery.isPending ? (
              <div className="space-y-3 p-4">
                <Skeleton className="h-11 w-full" />
                <Skeleton className="h-11 w-full" />
              </div>
            ) : receiptsRows.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <p className="text-ink text-[15px] font-semibold">No recent receipts</p>
                <p className="text-ink-muted mt-1 text-[13.5px]">
                  Recorded customer payments appear here.
                </p>
              </div>
            ) : (
              receiptsRows.map((rcpt) => (
                <Link
                  key={rcpt.id}
                  to={rcpt.rental_id ? rentalDetailPath(rcpt.rental_id) : paths.receipts}
                  className="active:bg-surface-muted flex min-h-[60px] items-center gap-3 px-4 py-3"
                >
                  <div className="bg-[#e9f4ef] text-[#127a55] dark:bg-success-500/20 dark:text-success-200 flex size-10 shrink-0 items-center justify-center rounded-full">
                    <ReceiptText className="size-[18px]" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-ink truncate text-[15.5px] font-semibold">
                      {rcpt.customer_name}
                    </p>
                    <p className="text-ink-muted truncate text-[13.5px]">
                      {rcpt.rental_reference ?? 'Direct receipt'} · {rcpt.method.replace('_', ' ')}{' '}
                      ·{' '}
                      {formatDate(new Date(rcpt.paid_at), {
                        locale,
                        timeZone: organization.time_zone,
                      })}
                    </p>
                  </div>
                  <span
                    data-numeric=""
                    className="text-success-700 dark:text-success-400 shrink-0 text-[15px] font-semibold"
                  >
                    +{money(rcpt.amount_minor, rcpt.currency)}
                  </span>
                </Link>
              ))
            )}
          </div>
          <Link
            to={paths.receipts}
            className="text-brand-600 block px-1 text-center text-[14px] font-medium"
          >
            Open full receipts register
          </Link>
        </div>
      ) : null}

      {/* TAB 3 · DEPOSITS */}
      {tab === 'deposits' ? (
        <div className="space-y-3">
          <div className="mobile-v2-card rounded-[20px] p-4">
            <p className="text-ink-subtle text-[14px] font-medium">Security deposits held</p>
            <p data-numeric="" className="text-ink mt-1 text-[30px] font-bold tracking-[-0.02em]">
              {depositsTotals.size === 0
                ? money(0)
                : Array.from(depositsTotals.entries())
                    .map(([curr, amt]) => formatMoney(amt, curr, { locale }))
                    .join(' · ')}
            </p>
          </div>

          <div className="mobile-v2-card divide-line divide-y overflow-hidden rounded-[18px]">
            {depositsQuery.isPending ? (
              <div className="space-y-3 p-4">
                <Skeleton className="h-11 w-full" />
                <Skeleton className="h-11 w-full" />
              </div>
            ) : depositsRows.length === 0 ? (
              <div className="px-4 py-8 text-center">
                <p className="text-ink text-[15px] font-semibold">No held deposits</p>
                <p className="text-ink-muted mt-1 text-[13.5px]">
                  Security deposits held on active bookings show here.
                </p>
              </div>
            ) : (
              depositsRows.map((row) => (
                <Link
                  key={row.id}
                  to={rentalDetailPath(row.id)}
                  className="active:bg-surface-muted flex min-h-[60px] items-center gap-3 px-4 py-3"
                >
                  <div className="bg-brand-50 text-brand-600 dark:bg-brand-500/20 dark:text-brand-200 flex size-10 shrink-0 items-center justify-center rounded-full">
                    <Shield className="size-[18px]" aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-ink truncate text-[15.5px] font-semibold">
                      {row.customer_name}
                    </p>
                    <p className="text-ink-muted truncate text-[13.5px]">
                      {row.reference} · {row.vehicle_model}
                    </p>
                  </div>
                  <span data-numeric="" className="text-ink shrink-0 text-[15px] font-semibold">
                    {money(row.deposit_held_minor, row.currency)}
                  </span>
                </Link>
              ))
            )}
          </div>
          <Link
            to={paths.deposits}
            className="text-brand-600 block px-1 text-center text-[14px] font-medium"
          >
            Open full deposits ledger
          </Link>
        </div>
      ) : null}

      {/* RECORDS SHORTCUTS */}
      <section className="space-y-2">
        <p className="text-ink-subtle px-1 text-[13px] font-semibold tracking-[0.52px] uppercase">
          Records
        </p>
        <div className="mobile-v2-card divide-line divide-y overflow-hidden rounded-[18px]">
          {hasInvoices && canViewInvoices ? (
            <Link
              to={paths.invoices}
              className="active:bg-surface-muted flex min-h-[54px] items-center gap-3 px-4 py-3"
            >
              <div className="bg-surface-inset text-ink-muted flex size-9 shrink-0 items-center justify-center rounded-[10px]">
                <FileSpreadsheet className="size-[19px]" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-ink text-[16px] font-semibold">{t('nav.items.invoices')}</p>
                <p className="text-ink-muted text-[13.5px]">Billing and tax invoices</p>
              </div>
              <ChevronRight className="text-ink-subtle size-4 shrink-0 rtl:rotate-180" />
            </Link>
          ) : null}

          {hasExpenses && canViewExpenses ? (
            <Link
              to={paths.expenses}
              className="active:bg-surface-muted flex min-h-[54px] items-center gap-3 px-4 py-3"
            >
              <div className="bg-surface-inset text-ink-muted flex size-9 shrink-0 items-center justify-center rounded-[10px]">
                <Wallet className="size-[19px]" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-ink text-[16px] font-semibold">{t('nav.items.expenses')}</p>
                <p className="text-ink-muted text-[13.5px]">Operating costs & vouchers</p>
              </div>
              <ChevronRight className="text-ink-subtle size-4 shrink-0 rtl:rotate-180" />
            </Link>
          ) : null}

          {hasPayables && canViewPayables ? (
            <Link
              to={paths.payables}
              className="active:bg-surface-muted flex min-h-[54px] items-center gap-3 px-4 py-3"
            >
              <div className="bg-surface-inset text-ink-muted flex size-9 shrink-0 items-center justify-center rounded-[10px]">
                <CreditCard className="size-[19px]" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-ink text-[16px] font-semibold">{t('nav.items.payables')}</p>
                <p className="text-ink-muted text-[13.5px]">Bills, vendors & payouts</p>
              </div>
              <ChevronRight className="text-ink-subtle size-4 shrink-0 rtl:rotate-180" />
            </Link>
          ) : null}
        </div>
      </section>

      {collectTarget ? (
        <MobileRecordPaymentSheet
          rental={collectTarget}
          locale={locale}
          onClose={() => setCollectTarget(null)}
        />
      ) : null}
    </div>
  )
}
