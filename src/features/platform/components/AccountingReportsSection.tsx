import { Download, Lock, Plus, Trash2, Unlock } from 'lucide-react'
import { useState } from 'react'

import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  Select,
  SkeletonTable,
  useToast,
} from '@/components/ui'
import {
  ACCOUNT_TYPE_LABELS,
  VOUCHER_TYPE_BADGE,
  exportAccountLedgerCsv,
  exportCashFlowCsv,
  exportJournalsCsv,
  exportStatementsCsv,
  exportTrialBalanceCsv,
  formatAccountLabel,
  summarizeFinancialStatements,
  summarizeTrialBalance,
} from '@/features/platform/accounting-utils'
import { deletePlatformFinanceJournal, setPlatformFinanceLockDate } from '@/features/platform/api'
import {
  usePlatformAccountLedger,
  usePlatformCashFlow,
  usePlatformFinanceJournals,
  usePlatformFinanceLockDate,
  usePlatformStatements,
  usePlatformTaxSummary,
  usePlatformTrialBalance,
} from '@/features/platform/queries'
import { formatDate } from '@/lib/datetime/format'
import { formatMoney } from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import type {
  PlatformFinanceAccountRow,
  PlatformFinanceJournalRow,
  PlatformFinancePartnerRow,
} from '@/types/database'

import { ManualJournalDialog } from './PlatformFinanceDialogs'

export type CaReportView = 'pnl_bs' | 'cash_flow_tax' | 'trial_balance' | 'ledger' | 'journals'

export function AccountingReportsSection({
  accounts,
  partners,
  currencies,
  initialView = 'pnl_bs',
  initialLedgerAccountId = '',
  onChanged,
}: {
  readonly accounts: readonly PlatformFinanceAccountRow[]
  readonly partners: readonly PlatformFinancePartnerRow[]
  readonly currencies: readonly string[]
  readonly initialView?: CaReportView
  readonly initialLedgerAccountId?: string
  readonly onChanged: () => Promise<void> | void
}) {
  const toast = useToast()
  const currencyPool = currencies.length > 0 ? currencies : ['INR']

  const [view, setView] = useState<CaReportView>(initialView)
  const [selectedCurrency, setSelectedCurrency] = useState(currencyPool[0]!)
  const [fromDate, setFromDate] = useState('')
  const [asOfDate, setAsOfDate] = useState('')
  const [ledgerAccountId, setLedgerAccountId] = useState(
    () =>
      initialLedgerAccountId ||
      accounts.find((a) => a.sub_type === 'bank')?.id ||
      accounts[0]?.id ||
      '',
  )
  const [jvModalOpen, setJvModalOpen] = useState(false)
  const [deletingJournal, setDeletingJournal] = useState<PlatformFinanceJournalRow | null>(null)
  const [busyDeleteJv, setBusyDeleteJv] = useState(false)

  const activeCurrency = currencyPool.includes(selectedCurrency)
    ? selectedCurrency
    : currencyPool[0]!
  const resolvedLedgerAcctId = ledgerAccountId || accounts[0]?.id || ''

  const statementsQuery = usePlatformStatements(
    {
      fromDate: fromDate || null,
      asOfDate: asOfDate || null,
      currency: activeCurrency,
    },
    view === 'pnl_bs',
  )

  const trialQuery = usePlatformTrialBalance(
    {
      fromDate: fromDate || null,
      asOfDate: asOfDate || null,
      currency: activeCurrency,
    },
    view === 'trial_balance',
  )

  const ledgerQuery = usePlatformAccountLedger(
    {
      accountId: resolvedLedgerAcctId,
      fromDate: fromDate || null,
      toDate: asOfDate || null,
      currency: activeCurrency,
    },
    view === 'ledger' && Boolean(resolvedLedgerAcctId),
  )

  const journalsQuery = usePlatformFinanceJournals(
    {
      fromDate: fromDate || null,
      toDate: asOfDate || null,
      currency: activeCurrency,
      limit: 250,
    },
    view === 'journals',
  )

  const cashFlowQuery = usePlatformCashFlow(
    {
      fromDate: fromDate || null,
      toDate: asOfDate || null,
      currency: activeCurrency,
    },
    view === 'cash_flow_tax',
  )

  const taxQuery = usePlatformTaxSummary(
    {
      fromDate: fromDate || null,
      toDate: asOfDate || null,
      currency: activeCurrency,
    },
    view === 'cash_flow_tax',
  )

  const lockDateQuery = usePlatformFinanceLockDate(view === 'cash_flow_tax')
  const [lockInput, setLockInput] = useState('')
  const [savingLock, setSavingLock] = useState(false)

  const selectedAccount = accounts.find((a) => a.id === resolvedLedgerAcctId)
  const statementRows = statementsQuery.data ?? []
  const { pnl, balanceSheet } = summarizeFinancialStatements(statementRows, activeCurrency)
  const trialTotals = summarizeTrialBalance(trialQuery.data ?? [], activeCurrency)
  const ledgerRows = ledgerQuery.data ?? []
  const journalRows = journalsQuery.data ?? []
  const cashFlowRow = (cashFlowQuery.data ?? []).find((r) => r.currency === activeCurrency)
  const taxRow = (taxQuery.data ?? []).find((r) => r.currency === activeCurrency)
  const currentLockDate = lockDateQuery.data ?? null

  const saveLock = async (nextDate: string | null) => {
    setSavingLock(true)
    try {
      await setPlatformFinanceLockDate(nextDate)
      await onChanged()
      toast.success(nextDate ? `Books locked through ${nextDate}` : 'Books lock cleared')
      if (!nextDate) setLockInput('')
    } catch (err) {
      toast.error('Could not update lock date', toErrorMessage(err))
    } finally {
      setSavingLock(false)
    }
  }

  const handleDeleteJournal = async () => {
    if (!deletingJournal) return
    setBusyDeleteJv(true)
    try {
      await deletePlatformFinanceJournal(deletingJournal.id)
      await onChanged()
      toast.success('Journal voucher deleted')
      setDeletingJournal(null)
    } catch (err) {
      toast.error('Could not delete journal', toErrorMessage(err))
    } finally {
      setBusyDeleteJv(false)
    }
  }

  return (
    <div className="space-y-4">
      {/* Sub-navigation & Filters */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['pnl_bs', 'Profit & Loss / Balance Sheet'],
              ['cash_flow_tax', 'Cash Flow & Tax'],
              ['trial_balance', 'Trial Balance'],
              ['ledger', 'Account Ledger / Passbook'],
              ['journals', 'Journal Register (Daybook)'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setView(id)}
              className={`rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors ${
                view === id
                  ? 'border-brand-600 bg-brand-600 text-white'
                  : 'border-line bg-surface text-ink-muted hover:text-ink'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <div className="w-28">
            <Field label="Currency">
              <Select
                value={activeCurrency}
                options={currencyPool.map((code) => ({ value: code, label: code }))}
                onChange={(e) => setSelectedCurrency(e.target.value)}
              />
            </Field>
          </div>
          <div className="w-36">
            <Field label="From">
              <Input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
            </Field>
          </div>
          <div className="w-36">
            <Field label="To / As of">
              <Input type="date" value={asOfDate} onChange={(e) => setAsOfDate(e.target.value)} />
            </Field>
          </div>
          <Button
            size="sm"
            variant="secondary"
            leadingIcon={<Plus className="size-3.5" aria-hidden="true" />}
            onClick={() => setJvModalOpen(true)}
          >
            Journal (JV)
          </Button>
        </div>
      </div>

      {/* View 1: P&L and Balance Sheet */}
      {view === 'pnl_bs' ? (
        statementsQuery.isLoading ? (
          <SkeletonTable rows={6} columns={3} />
        ) : statementsQuery.isError ? (
          <ErrorState
            error={statementsQuery.error}
            onRetry={() => void statementsQuery.refetch()}
          />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Badge tone={balanceSheet.isBalanced ? 'positive' : 'critical'}>
                  {balanceSheet.isBalanced
                    ? 'Accounting equation balanced (Assets = Liabilities + Equity)'
                    : 'Check equation imbalance'}
                </Badge>
              </div>
              <Button
                size="sm"
                variant="secondary"
                leadingIcon={<Download className="size-3.5" aria-hidden="true" />}
                onClick={() =>
                  exportStatementsCsv(statementRows, activeCurrency, fromDate, asOfDate)
                }
              >
                Export P&amp;L &amp; Balance Sheet CSV
              </Button>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              {/* Profit & Loss */}
              <Card>
                <CardHeader
                  title={`Profit & Loss Statement (${activeCurrency})`}
                  description={
                    fromDate || asOfDate
                      ? `Period ${fromDate || 'start'} to ${asOfDate || 'today'}`
                      : 'All recorded periods'
                  }
                />
                <CardBody className="space-y-4 text-[0.8125rem]">
                  <div>
                    <p className="text-ink-subtle mb-1.5 text-[0.75rem] font-semibold uppercase">
                      Income &amp; Revenue
                    </p>
                    {pnl.incomeRows.length === 0 && pnl.refundRows.length === 0 ? (
                      <p className="text-ink-subtle text-xs">No income recorded in this range.</p>
                    ) : (
                      <div className="space-y-1">
                        {pnl.incomeRows.map((row) => (
                          <div key={row.code} className="flex justify-between gap-2">
                            <span>
                              <span className="text-ink-subtle me-1.5 font-mono text-xs">
                                {row.code}
                              </span>
                              {row.name}
                            </span>
                            <span className="font-medium tabular-nums" data-numeric="">
                              {formatMoney(row.amount_minor, activeCurrency, { locale: 'en' })}
                            </span>
                          </div>
                        ))}
                        {pnl.refundRows.map((row) => (
                          <div
                            key={row.code}
                            className="flex justify-between gap-2 text-rose-700 dark:text-rose-400"
                          >
                            <span>
                              <span className="me-1.5 font-mono text-xs">{row.code}</span>
                              Less: {row.name}
                            </span>
                            <span className="font-medium tabular-nums" data-numeric="">
                              (
                              {formatMoney(Math.abs(row.amount_minor), activeCurrency, {
                                locale: 'en',
                              })}
                              )
                            </span>
                          </div>
                        ))}
                        <div className="border-line mt-1 flex justify-between border-t pt-1 font-semibold">
                          <span>Net Revenue</span>
                          <span className="tabular-nums" data-numeric="">
                            {formatMoney(pnl.netRevenueMinor, activeCurrency, { locale: 'en' })}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  <div>
                    <p className="text-ink-subtle mb-1.5 text-[0.75rem] font-semibold uppercase">
                      Operating Expenses
                    </p>
                    {pnl.expenseRows.length === 0 ? (
                      <p className="text-ink-subtle text-xs">No expenses recorded in this range.</p>
                    ) : (
                      <div className="space-y-1">
                        {pnl.expenseRows.map((row) => (
                          <div key={row.code} className="flex justify-between gap-2">
                            <span>
                              <span className="text-ink-subtle me-1.5 font-mono text-xs">
                                {row.code}
                              </span>
                              {row.name}
                            </span>
                            <span className="font-medium tabular-nums" data-numeric="">
                              {formatMoney(row.amount_minor, activeCurrency, { locale: 'en' })}
                            </span>
                          </div>
                        ))}
                        <div className="border-line mt-1 flex justify-between border-t pt-1 font-semibold">
                          <span>Total Expenses</span>
                          <span className="tabular-nums" data-numeric="">
                            {formatMoney(pnl.totalExpensesMinor, activeCurrency, { locale: 'en' })}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="border-line bg-surface-muted flex items-baseline justify-between rounded-lg border px-3 py-2.5">
                    <span className="font-semibold">Net Profit / (Loss)</span>
                    <span
                      data-numeric=""
                      className={`text-base font-bold tabular-nums ${
                        pnl.netProfitMinor < 0
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {formatMoney(pnl.netProfitMinor, activeCurrency, { locale: 'en' })}
                    </span>
                  </div>
                </CardBody>
              </Card>

              {/* Balance Sheet */}
              <Card>
                <CardHeader
                  title={`Balance Sheet (${activeCurrency})`}
                  description={
                    asOfDate
                      ? `Cumulative position as of ${asOfDate}`
                      : 'Cumulative position to date'
                  }
                />
                <CardBody className="space-y-4 text-[0.8125rem]">
                  <div>
                    <p className="text-ink-subtle mb-1.5 text-[0.75rem] font-semibold uppercase">
                      Assets (Cash, Bank, Wallets &amp; Tax Input)
                    </p>
                    {balanceSheet.assetRows.length === 0 ? (
                      <p className="text-ink-subtle text-xs">No asset balances recorded.</p>
                    ) : (
                      <div className="space-y-1">
                        {balanceSheet.assetRows.map((row) => (
                          <div key={row.code} className="flex justify-between gap-2">
                            <span>
                              <span className="text-ink-subtle me-1.5 font-mono text-xs">
                                {row.code}
                              </span>
                              {row.name}
                            </span>
                            <span className="font-medium tabular-nums" data-numeric="">
                              {formatMoney(row.amount_minor, activeCurrency, { locale: 'en' })}
                            </span>
                          </div>
                        ))}
                        <div className="border-line mt-1 flex justify-between border-t pt-1 font-semibold">
                          <span>Total Assets</span>
                          <span className="tabular-nums" data-numeric="">
                            {formatMoney(balanceSheet.totalAssetsMinor, activeCurrency, {
                              locale: 'en',
                            })}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  <div>
                    <p className="text-ink-subtle mb-1.5 text-[0.75rem] font-semibold uppercase">
                      Liabilities
                    </p>
                    {balanceSheet.liabilityRows.length === 0 ? (
                      <p className="text-ink-subtle text-xs">No liabilities.</p>
                    ) : (
                      <div className="space-y-1">
                        {balanceSheet.liabilityRows.map((row) => (
                          <div key={row.code} className="flex justify-between gap-2">
                            <span>
                              <span className="text-ink-subtle me-1.5 font-mono text-xs">
                                {row.code}
                              </span>
                              {row.name}
                            </span>
                            <span className="font-medium tabular-nums" data-numeric="">
                              {formatMoney(row.amount_minor, activeCurrency, { locale: 'en' })}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <p className="text-ink-subtle mb-1.5 text-[0.75rem] font-semibold uppercase">
                      Partners&apos; Equity &amp; Retained Earnings
                    </p>
                    {balanceSheet.equityRows.length === 0 ? (
                      <p className="text-ink-subtle text-xs">No equity entries yet.</p>
                    ) : (
                      <div className="space-y-1">
                        {balanceSheet.equityRows.map((row) => (
                          <div key={row.code} className="flex justify-between gap-2">
                            <span>
                              <span className="text-ink-subtle me-1.5 font-mono text-xs">
                                {row.code}
                              </span>
                              {row.name}
                            </span>
                            <span className="font-medium tabular-nums" data-numeric="">
                              {formatMoney(row.amount_minor, activeCurrency, { locale: 'en' })}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="border-line bg-surface-muted flex items-baseline justify-between rounded-lg border px-3 py-2.5">
                    <span className="font-semibold">Total Liabilities + Equity</span>
                    <span className="text-ink text-base font-bold tabular-nums" data-numeric="">
                      {formatMoney(balanceSheet.liabilitiesPlusEquityMinor, activeCurrency, {
                        locale: 'en',
                      })}
                    </span>
                  </div>
                </CardBody>
              </Card>
            </div>
          </div>
        )
      ) : null}

      {/* View 2: Cash Flow Statement, GST/VAT Tax Summary & Books Lock */}
      {view === 'cash_flow_tax' ? (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Cash Flow Statement */}
            <Card>
              <CardHeader
                title={`Cash Flow Statement (${activeCurrency})`}
                description="Tracks real cash & bank movement across Operating, Investing (Fixed Assets), and Financing activities."
                actions={
                  cashFlowRow ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      leadingIcon={<Download className="size-3.5" aria-hidden="true" />}
                      onClick={() => exportCashFlowCsv(cashFlowRow, fromDate, asOfDate)}
                    >
                      Export CSV
                    </Button>
                  ) : null
                }
              />
              {cashFlowQuery.isLoading ? (
                <SkeletonTable rows={5} columns={2} />
              ) : cashFlowQuery.isError ? (
                <CardBody>
                  <ErrorState
                    error={cashFlowQuery.error}
                    onRetry={() => void cashFlowQuery.refetch()}
                  />
                </CardBody>
              ) : !cashFlowRow ? (
                <CardBody>
                  <EmptyState
                    size="sm"
                    title="No cash movements"
                    description="No liquid cash or bank transactions found for this currency and date range."
                  />
                </CardBody>
              ) : (
                <CardBody className="space-y-3 text-[0.8125rem]">
                  {fromDate ? (
                    <div className="border-line bg-surface-muted flex justify-between rounded-md border px-3 py-2 font-medium">
                      <span>Opening Cash, Bank &amp; Wallets</span>
                      <span className="tabular-nums" data-numeric="">
                        {formatMoney(cashFlowRow.opening_cash_minor, activeCurrency, {
                          locale: 'en',
                        })}
                      </span>
                    </div>
                  ) : null}

                  <div className="space-y-1">
                    <p className="text-ink-subtle text-xs font-semibold uppercase">
                      Operating Activities
                    </p>
                    <div className="flex justify-between">
                      <span>Cash received (subscriptions, AR, other income)</span>
                      <span className="tabular-nums" data-numeric="">
                        {formatMoney(cashFlowRow.operating_inflow_minor, activeCurrency, {
                          locale: 'en',
                        })}
                      </span>
                    </div>
                    <div className="flex justify-between text-rose-700 dark:text-rose-400">
                      <span>Cash paid (expenses, AP bills, refunds)</span>
                      <span className="tabular-nums" data-numeric="">
                        (
                        {formatMoney(cashFlowRow.operating_outflow_minor, activeCurrency, {
                          locale: 'en',
                        })}
                        )
                      </span>
                    </div>
                    <div className="border-line flex justify-between border-t pt-1 font-semibold">
                      <span>Net Operating Cash Flow</span>
                      <span className="tabular-nums" data-numeric="">
                        {formatMoney(cashFlowRow.operating_net_minor, activeCurrency, {
                          locale: 'en',
                        })}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <p className="text-ink-subtle text-xs font-semibold uppercase">
                      Investing Activities
                    </p>
                    <div className="flex justify-between">
                      <span>Fixed asset purchases / equipment</span>
                      <span className="tabular-nums" data-numeric="">
                        {formatMoney(cashFlowRow.investing_net_minor, activeCurrency, {
                          locale: 'en',
                        })}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <p className="text-ink-subtle text-xs font-semibold uppercase">
                      Financing Activities
                    </p>
                    <div className="flex justify-between">
                      <span>Partner capital introduced</span>
                      <span className="tabular-nums" data-numeric="">
                        {formatMoney(cashFlowRow.financing_inflow_minor, activeCurrency, {
                          locale: 'en',
                        })}
                      </span>
                    </div>
                    <div className="flex justify-between text-rose-700 dark:text-rose-400">
                      <span>Partner drawings / withdrawals</span>
                      <span className="tabular-nums" data-numeric="">
                        (
                        {formatMoney(cashFlowRow.financing_outflow_minor, activeCurrency, {
                          locale: 'en',
                        })}
                        )
                      </span>
                    </div>
                    <div className="border-line flex justify-between border-t pt-1 font-semibold">
                      <span>Net Financing Cash Flow</span>
                      <span className="tabular-nums" data-numeric="">
                        {formatMoney(cashFlowRow.financing_net_minor, activeCurrency, {
                          locale: 'en',
                        })}
                      </span>
                    </div>
                  </div>

                  <div className="border-line bg-surface-muted flex items-baseline justify-between rounded-lg border px-3 py-2.5">
                    <span className="font-semibold">Closing Cash, Bank &amp; Wallets</span>
                    <span className="text-ink text-base font-bold tabular-nums" data-numeric="">
                      {formatMoney(cashFlowRow.closing_cash_minor, activeCurrency, {
                        locale: 'en',
                      })}
                    </span>
                  </div>
                </CardBody>
              )}
            </Card>

            {/* GST / VAT Tax Summary + Period Lock */}
            <div className="space-y-4">
              <Card>
                <CardHeader
                  title={`GST / VAT Tax Summary (${activeCurrency})`}
                  description="Net tax obligation from Output Tax Payable (2110) minus Input Tax Credit (1210)."
                />
                {taxQuery.isLoading ? (
                  <SkeletonTable rows={3} columns={2} />
                ) : (
                  <CardBody className="space-y-2.5 text-[0.8125rem]">
                    <div className="flex justify-between">
                      <span>Output tax collected (2110)</span>
                      <span className="font-medium tabular-nums" data-numeric="">
                        {formatMoney(taxRow?.output_tax_minor ?? 0, activeCurrency, {
                          locale: 'en',
                        })}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Less: Input tax credit (1210)</span>
                      <span className="font-medium tabular-nums" data-numeric="">
                        {formatMoney(taxRow?.input_tax_minor ?? 0, activeCurrency, {
                          locale: 'en',
                        })}
                      </span>
                    </div>
                    <div className="border-line bg-surface-muted flex items-baseline justify-between rounded-lg border px-3 py-2.5">
                      <span className="font-semibold">
                        {(taxRow?.net_tax_payable_minor ?? 0) >= 0
                          ? 'Net tax payable'
                          : 'Excess input tax credit'}
                      </span>
                      <span className="text-ink text-base font-bold tabular-nums" data-numeric="">
                        {formatMoney(Math.abs(taxRow?.net_tax_payable_minor ?? 0), activeCurrency, {
                          locale: 'en',
                        })}
                      </span>
                    </div>
                  </CardBody>
                )}
              </Card>

              <Card>
                <CardHeader
                  title="Accounting Period Lock (CA Close)"
                  description="Prevent accidental posting, editing, or deletion of transactions on or before a closed financial date."
                />
                <CardBody className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-ink-muted">Current lock status:</span>
                    {currentLockDate ? (
                      <Badge tone="caution">
                        Locked through{' '}
                        {formatDate(new Date(`${currentLockDate}T00:00:00Z`), {
                          locale: 'en',
                          timeZone: 'UTC',
                        })}
                      </Badge>
                    ) : (
                      <Badge tone="positive">Unlocked (all dates open)</Badge>
                    )}
                  </div>
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="w-44">
                      <Field label="Lock books through date">
                        <Input
                          type="date"
                          value={lockInput || currentLockDate || ''}
                          onChange={(e) => setLockInput(e.target.value)}
                        />
                      </Field>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      isLoading={savingLock}
                      disabled={!(lockInput || currentLockDate)}
                      leadingIcon={<Lock className="size-3.5" aria-hidden="true" />}
                      onClick={() => void saveLock(lockInput || currentLockDate || null)}
                    >
                      Set lock date
                    </Button>
                    {currentLockDate ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        isLoading={savingLock}
                        leadingIcon={<Unlock className="size-3.5" aria-hidden="true" />}
                        onClick={() => void saveLock(null)}
                      >
                        Unlock
                      </Button>
                    ) : null}
                  </div>
                </CardBody>
              </Card>
            </div>
          </div>
        </div>
      ) : null}

      {/* View 3: Trial Balance */}
      {view === 'trial_balance' ? (
        <Card>
          <CardHeader
            title={`Trial Balance (${activeCurrency})`}
            description="Every active ledger account with total debits, credits, and closing balance for CA audit."
            actions={
              <div className="flex items-center gap-2">
                {trialTotals.rows.length > 0 ? (
                  <Badge tone={trialTotals.isBalanced ? 'positive' : 'critical'}>
                    {trialTotals.isBalanced ? 'Balanced (DR = CR)' : 'Out of balance'}
                  </Badge>
                ) : null}
                <Button
                  size="sm"
                  variant="secondary"
                  leadingIcon={<Download className="size-3.5" aria-hidden="true" />}
                  onClick={() =>
                    exportTrialBalanceCsv(trialTotals, activeCurrency, fromDate, asOfDate)
                  }
                >
                  Export CSV
                </Button>
              </div>
            }
          />
          {trialQuery.isLoading ? (
            <SkeletonTable rows={6} columns={6} />
          ) : trialQuery.isError ? (
            <CardBody>
              <ErrorState error={trialQuery.error} onRetry={() => void trialQuery.refetch()} />
            </CardBody>
          ) : trialTotals.rows.length === 0 ? (
            <CardBody>
              <EmptyState
                size="sm"
                title="No ledger activity"
                description="No journal entries found for the selected currency and date range."
              />
            </CardBody>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[56rem] text-start text-[0.8125rem]">
                <thead className="text-ink-subtle text-[0.75rem]">
                  <tr>
                    <th className="px-4 py-3 font-medium">Code</th>
                    <th className="px-4 py-3 font-medium">Account</th>
                    <th className="px-4 py-3 font-medium">Type</th>
                    <th className="px-4 py-3 text-end font-medium">Period Debit</th>
                    <th className="px-4 py-3 text-end font-medium">Period Credit</th>
                    <th className="px-4 py-3 text-end font-medium">Closing Debit</th>
                    <th className="px-4 py-3 text-end font-medium">Closing Credit</th>
                  </tr>
                </thead>
                <tbody>
                  {trialTotals.rows.map((row) => (
                    <tr key={row.account_id} className="border-line border-t">
                      <td className="px-4 py-2.5 font-mono text-xs">{row.code}</td>
                      <td className="px-4 py-2.5 font-medium">
                        <button
                          type="button"
                          className="text-brand-700 dark:text-brand-400 hover:underline"
                          onClick={() => {
                            setLedgerAccountId(row.account_id)
                            setView('ledger')
                          }}
                        >
                          {row.name}
                        </button>
                      </td>
                      <td className="text-ink-subtle px-4 py-2.5 text-xs">
                        {ACCOUNT_TYPE_LABELS[row.account_type]}
                      </td>
                      <td className="px-4 py-2.5 text-end tabular-nums" data-numeric="">
                        {row.period_debit_minor > 0
                          ? formatMoney(row.period_debit_minor, activeCurrency, { locale: 'en' })
                          : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-end tabular-nums" data-numeric="">
                        {row.period_credit_minor > 0
                          ? formatMoney(row.period_credit_minor, activeCurrency, { locale: 'en' })
                          : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-end font-medium tabular-nums" data-numeric="">
                        {row.closing_debit_minor > 0
                          ? formatMoney(row.closing_debit_minor, activeCurrency, { locale: 'en' })
                          : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-end font-medium tabular-nums" data-numeric="">
                        {row.closing_credit_minor > 0
                          ? formatMoney(row.closing_credit_minor, activeCurrency, { locale: 'en' })
                          : '—'}
                      </td>
                    </tr>
                  ))}
                  <tr className="border-line bg-surface-muted border-t-2 font-semibold">
                    <td className="px-4 py-3" colSpan={3}>
                      Total
                    </td>
                    <td className="px-4 py-3 text-end tabular-nums" data-numeric="">
                      {formatMoney(trialTotals.periodDebitMinor, activeCurrency, { locale: 'en' })}
                    </td>
                    <td className="px-4 py-3 text-end tabular-nums" data-numeric="">
                      {formatMoney(trialTotals.periodCreditMinor, activeCurrency, { locale: 'en' })}
                    </td>
                    <td className="px-4 py-3 text-end tabular-nums" data-numeric="">
                      {formatMoney(trialTotals.closingDebitMinor, activeCurrency, { locale: 'en' })}
                    </td>
                    <td className="px-4 py-3 text-end tabular-nums" data-numeric="">
                      {formatMoney(trialTotals.closingCreditMinor, activeCurrency, {
                        locale: 'en',
                      })}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : null}

      {/* View 3: Account Passbook / General Ledger */}
      {view === 'ledger' ? (
        <Card>
          <CardHeader
            title="Account Statement & General Ledger"
            description="Chronological passbook view with Debit, Credit, and running balance."
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <div className="w-64">
                  <Select
                    aria-label="Choose account for ledger"
                    value={resolvedLedgerAcctId}
                    options={accounts.map((a) => ({
                      value: a.id,
                      label: formatAccountLabel(a),
                    }))}
                    onChange={(e) => setLedgerAccountId(e.target.value)}
                  />
                </div>
                {selectedAccount && ledgerRows.length > 0 ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    leadingIcon={<Download className="size-3.5" aria-hidden="true" />}
                    onClick={() =>
                      exportAccountLedgerCsv(
                        selectedAccount,
                        ledgerRows,
                        activeCurrency,
                        fromDate,
                        asOfDate,
                      )
                    }
                  >
                    Export Statement CSV
                  </Button>
                ) : null}
              </div>
            }
          />
          {ledgerQuery.isLoading ? (
            <SkeletonTable rows={5} columns={6} />
          ) : ledgerQuery.isError ? (
            <CardBody>
              <ErrorState error={ledgerQuery.error} onRetry={() => void ledgerQuery.refetch()} />
            </CardBody>
          ) : ledgerRows.length === 0 ? (
            <CardBody>
              <EmptyState
                size="sm"
                title="No movements for this account"
                description="Choose another account, currency, or clear the date range."
              />
            </CardBody>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[60rem] text-start text-[0.8125rem]">
                <thead className="text-ink-subtle text-[0.75rem]">
                  <tr>
                    <th className="px-4 py-3 font-medium">Date</th>
                    <th className="px-4 py-3 font-medium">Voucher #</th>
                    <th className="px-4 py-3 font-medium">Particulars &amp; Counterparty</th>
                    <th className="px-4 py-3 text-end font-medium">Debit</th>
                    <th className="px-4 py-3 text-end font-medium">Credit</th>
                    <th className="px-4 py-3 text-end font-medium">Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {fromDate && ledgerRows[0] ? (
                    <tr className="border-line bg-surface-muted border-t text-xs font-medium">
                      <td className="px-4 py-2.5" colSpan={5}>
                        Opening balance brought forward (
                        {formatDate(new Date(`${fromDate}T00:00:00Z`), {
                          locale: 'en',
                          timeZone: 'UTC',
                        })}
                        )
                      </td>
                      <td className="px-4 py-2.5 text-end tabular-nums" data-numeric="">
                        {formatMoney(ledgerRows[0].opening_balance_minor, activeCurrency, {
                          locale: 'en',
                        })}
                      </td>
                    </tr>
                  ) : null}
                  {ledgerRows.map((row) => (
                    <tr key={row.line_id} className="border-line border-t align-top">
                      <td className="text-ink-muted px-4 py-2.5 whitespace-nowrap">
                        {formatDate(new Date(`${row.entry_date}T00:00:00Z`), {
                          locale: 'en',
                          timeZone: 'UTC',
                        })}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs">{row.voucher_no}</td>
                      <td className="px-4 py-2.5">
                        <span className="text-ink font-medium">{row.narration}</span>
                        <p className="text-ink-subtle mt-0.5 text-[0.75rem]">
                          {[
                            row.counterparty_accounts ? `Via ${row.counterparty_accounts}` : null,
                            row.partner_name ? `Partner: ${row.partner_name}` : null,
                            row.reference ? `Ref: ${row.reference}` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      </td>
                      <td className="px-4 py-2.5 text-end tabular-nums" data-numeric="">
                        {row.debit_minor > 0
                          ? formatMoney(row.debit_minor, row.currency, { locale: 'en' })
                          : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-end tabular-nums" data-numeric="">
                        {row.credit_minor > 0
                          ? formatMoney(row.credit_minor, row.currency, { locale: 'en' })
                          : '—'}
                      </td>
                      <td
                        className="px-4 py-2.5 text-end font-semibold tabular-nums"
                        data-numeric=""
                      >
                        {formatMoney(row.running_balance_minor, row.currency, { locale: 'en' })}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : null}

      {/* View 4: Journal Register (Daybook) */}
      {view === 'journals' ? (
        <Card>
          <CardHeader
            title={`Journal Register / Daybook (${activeCurrency})`}
            description="Complete double-entry audit trail showing Debit & Credit legs for every voucher."
            actions={
              <div className="flex flex-wrap gap-2">
                {journalRows.length > 0 ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    leadingIcon={<Download className="size-3.5" aria-hidden="true" />}
                    onClick={() =>
                      exportJournalsCsv(journalRows, activeCurrency, fromDate, asOfDate)
                    }
                  >
                    Export Daybook CSV
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  leadingIcon={<Plus className="size-3.5" aria-hidden="true" />}
                  onClick={() => setJvModalOpen(true)}
                >
                  New Journal (JV)
                </Button>
              </div>
            }
          />
          {journalsQuery.isLoading ? (
            <SkeletonTable rows={5} columns={5} />
          ) : journalsQuery.isError ? (
            <CardBody>
              <ErrorState
                error={journalsQuery.error}
                onRetry={() => void journalsQuery.refetch()}
              />
            </CardBody>
          ) : journalRows.length === 0 ? (
            <CardBody>
              <EmptyState
                size="sm"
                title="No journal vouchers"
                description="All expenses, transfers, capital entries, subscription payments, and manual JVs appear here."
              />
            </CardBody>
          ) : (
            <div className="divide-line divide-y">
              {journalRows.map((jv) => {
                const badge = VOUCHER_TYPE_BADGE[jv.voucher_type]
                const canDelete = !jv.source_payment_id
                return (
                  <div key={jv.id} className="space-y-2 p-4 text-[0.8125rem]">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-semibold">{jv.voucher_no}</span>
                          <Badge tone={badge.tone}>{badge.label}</Badge>
                          <span className="text-ink-subtle text-xs">
                            {formatDate(new Date(`${jv.entry_date}T00:00:00Z`), {
                              locale: 'en',
                              timeZone: 'UTC',
                            })}
                          </span>
                          {jv.reference ? (
                            <span className="text-ink-subtle font-mono text-xs">
                              Ref: {jv.reference}
                            </span>
                          ) : null}
                        </div>
                        <p className="text-ink font-medium">{jv.narration}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold tabular-nums" data-numeric="">
                          {formatMoney(jv.total_minor, jv.currency, { locale: 'en' })}
                        </span>
                        {canDelete ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Delete voucher ${jv.voucher_no}`}
                            onClick={() => setDeletingJournal(jv)}
                          >
                            <Trash2 className="size-3.5 text-rose-600" aria-hidden="true" />
                          </Button>
                        ) : null}
                      </div>
                    </div>

                    <div className="border-line bg-surface-muted overflow-x-auto rounded border">
                      <table className="w-full text-start text-xs">
                        <tbody>
                          {jv.lines.map((line) => (
                            <tr key={line.id} className="border-line border-t first:border-t-0">
                              <td className="px-3 py-1.5 font-mono">{line.account_code}</td>
                              <td className="px-3 py-1.5 font-medium">
                                {line.account_name}
                                {line.partner_name ? (
                                  <span className="text-ink-subtle ms-1.5 font-normal">
                                    ({line.partner_name})
                                  </span>
                                ) : null}
                              </td>
                              <td className="text-ink-subtle px-3 py-1.5">
                                {line.line_memo ?? ''}
                              </td>
                              <td className="px-3 py-1.5 text-end tabular-nums" data-numeric="">
                                {line.debit_minor > 0
                                  ? `DR ${formatMoney(line.debit_minor, jv.currency, { locale: 'en' })}`
                                  : ''}
                              </td>
                              <td className="px-3 py-1.5 text-end tabular-nums" data-numeric="">
                                {line.credit_minor > 0
                                  ? `CR ${formatMoney(line.credit_minor, jv.currency, { locale: 'en' })}`
                                  : ''}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </Card>
      ) : null}

      <ManualJournalDialog
        open={jvModalOpen}
        accounts={accounts}
        partners={partners}
        defaultCurrency={activeCurrency}
        onOpenChange={setJvModalOpen}
        onSaved={onChanged}
      />

      <ConfirmDialog
        open={Boolean(deletingJournal)}
        onOpenChange={(open) => (open ? undefined : setDeletingJournal(null))}
        title="Delete journal voucher"
        description={
          deletingJournal
            ? `Delete ${deletingJournal.voucher_no} ("${deletingJournal.narration}")? Both Debit and Credit legs will be removed and account balances recalculated.`
            : ''
        }
        confirmLabel="Delete voucher"
        tone="danger"
        isPending={busyDeleteJv}
        onConfirm={() => void handleDeleteJournal()}
      />
    </div>
  )
}
