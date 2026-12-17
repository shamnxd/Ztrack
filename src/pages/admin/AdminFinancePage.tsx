import { useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeftRight,
  BookOpen,
  Building2,
  Landmark,
  Pencil,
  Plus,
  Receipt,
  Trash2,
  UserPlus,
  Wallet,
} from 'lucide-react'
import { useMemo, useState } from 'react'

import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  EmptyState,
  PageHeader,
  Select,
  Skeleton,
  SkeletonTable,
  useToast,
} from '@/components/ui'
import { ACCOUNT_SUB_TYPE_LABELS } from '@/features/platform/accounting-utils'
import {
  PLATFORM_EXPENSE_CATEGORY_LABELS,
  deletePlatformFinanceEntry,
  deletePlatformFinancePartner,
} from '@/features/platform/api'
import {
  AccountingReportsSection,
  type CaReportView,
} from '@/features/platform/components/AccountingReportsSection'
import { ChartOfAccountsSection } from '@/features/platform/components/ChartOfAccountsSection'
import { PayablesReceivablesSection } from '@/features/platform/components/PayablesReceivablesSection'
import {
  AccountUpsertDialog,
  FinanceEntryDialog,
  PartnerUpsertDialog,
} from '@/features/platform/components/PlatformFinanceDialogs'
import { SubscriptionPaymentsSection } from '@/features/platform/components/SubscriptionPaymentsSection'
import {
  usePlatformFinanceAccounts,
  usePlatformFinanceEntries,
  usePlatformFinancePartners,
  usePlatformFinanceSummary,
} from '@/features/platform/queries'
import { formatDate } from '@/lib/datetime/format'
import { formatMoney } from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import type {
  PlatformFinanceAccountRow,
  PlatformFinanceEntryRow,
  PlatformFinanceEntryType,
  PlatformFinancePartnerRow,
} from '@/types/database'

import { StatTile } from './StatTile'

type FinanceTab =
  'treasury' | 'payables_receivables' | 'entries' | 'reports' | 'accounts' | 'subscriptions'

const ENTRY_TYPE_BADGE: Record<
  PlatformFinanceEntryType,
  { readonly label: string; readonly tone: 'critical' | 'positive' | 'info' | 'caution' }
> = {
  expense: { label: 'Expense', tone: 'critical' },
  asset_purchase: { label: 'Fixed asset', tone: 'info' },
  income: { label: 'Other income', tone: 'positive' },
  deposit: { label: 'Capital in', tone: 'positive' },
  transfer: { label: 'Transfer', tone: 'info' },
  withdrawal: { label: 'Partner draw', tone: 'caution' },
}

export function AdminFinancePage() {
  const client = useQueryClient()
  const toast = useToast()

  const summary = usePlatformFinanceSummary()
  const accountsQuery = usePlatformFinanceAccounts(true)
  const partners = usePlatformFinancePartners()

  const [tab, setTab] = useState<FinanceTab>('treasury')
  const [reportFocus, setReportFocus] = useState<{
    view: CaReportView
    accountId: string
    nonce: number
  }>({ view: 'pnl_bs', accountId: '', nonce: 0 })

  const [entryFilterType, setEntryFilterType] = useState<'' | PlatformFinanceEntryType>('')
  const [entryFilterAccount, setEntryFilterAccount] = useState('')
  const [entryFilterPartner, setEntryFilterPartner] = useState('')

  const entries = usePlatformFinanceEntries({
    entryType: entryFilterType === '' ? null : entryFilterType,
    accountId: entryFilterAccount === '' ? null : entryFilterAccount,
    partnerId: entryFilterPartner === '' ? null : entryFilterPartner,
    limit: 250,
  })

  const [accountModalOpen, setAccountModalOpen] = useState(false)
  const [editingAccount, setEditingAccount] = useState<PlatformFinanceAccountRow | null>(null)

  const [partnerModalOpen, setPartnerModalOpen] = useState(false)
  const [editingPartner, setEditingPartner] = useState<PlatformFinancePartnerRow | null>(null)
  const [deletingPartner, setDeletingPartner] = useState<PlatformFinancePartnerRow | null>(null)
  const [busyDeletePartner, setBusyDeletePartner] = useState(false)

  const [entryModalState, setEntryModalState] = useState<{
    open: boolean
    type: PlatformFinanceEntryType
    accountId: string
    partnerId: string
  }>({ open: false, type: 'expense', accountId: '', partnerId: '' })
  const [deletingEntry, setDeletingEntry] = useState<PlatformFinanceEntryRow | null>(null)
  const [busyDeleteEntry, setBusyDeleteEntry] = useState(false)

  const invalidateAll = () => client.invalidateQueries({ queryKey: ['platform'] })

  const summaryRows = useMemo(() => summary.data ?? [], [summary.data])
  const accountList = useMemo(() => accountsQuery.data ?? [], [accountsQuery.data])
  const partnerList = partners.data ?? []
  const entryList = entries.data ?? []

  const companyTreasuryAccounts = useMemo(
    () =>
      accountList.filter(
        (a) => a.sub_type === 'cash' || a.sub_type === 'bank' || a.sub_type === 'gateway',
      ),
    [accountList],
  )

  const availableCurrencies = useMemo(() => {
    const set = new Set<string>()
    for (const row of summaryRows) set.add(row.currency)
    for (const acct of accountList) {
      if (acct.default_currency) set.add(acct.default_currency)
      for (const b of acct.balances) set.add(b.currency)
    }
    return set.size > 0 ? Array.from(set) : ['INR']
  }, [summaryRows, accountList])

  const primaryCurrency =
    summaryRows[0]?.currency ??
    partnerList[0]?.balances[0]?.currency ??
    availableCurrencies[0] ??
    'INR'

  const openAccountLedger = (accountId: string) => {
    setReportFocus((prev) => ({ view: 'ledger', accountId, nonce: prev.nonce + 1 }))
    setTab('reports')
  }

  const openEntryDialog = (
    type: PlatformFinanceEntryType,
    opts?: { accountId?: string; partnerId?: string },
  ) => {
    setEntryModalState({
      open: true,
      type,
      accountId: opts?.accountId ?? '',
      partnerId: opts?.partnerId ?? '',
    })
  }

  const handleDeletePartner = async () => {
    if (!deletingPartner) return
    setBusyDeletePartner(true)
    try {
      await deletePlatformFinancePartner(deletingPartner.id)
      await invalidateAll()
      toast.success('Partner removed')
      setDeletingPartner(null)
    } catch (err) {
      toast.error('Could not remove partner', toErrorMessage(err))
    } finally {
      setBusyDeletePartner(false)
    }
  }

  const handleDeleteEntry = async () => {
    if (!deletingEntry) return
    setBusyDeleteEntry(true)
    try {
      await deletePlatformFinanceEntry(deletingEntry.id)
      await invalidateAll()
      toast.success('Entry deleted')
      setDeletingEntry(null)
    } catch (err) {
      toast.error('Could not delete entry', toErrorMessage(err))
    } finally {
      setBusyDeleteEntry(false)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Finance & Accounting"
        description="Cash, company bank accounts, partner wallets, inter-account transfers, P&L, Balance Sheet, Trial Balance, and CA exports."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              leadingIcon={<Landmark className="size-4" aria-hidden="true" />}
              onClick={() => {
                setEditingAccount(null)
                setAccountModalOpen(true)
              }}
            >
              Add bank / cash
            </Button>
            <Button
              size="sm"
              variant="secondary"
              leadingIcon={<UserPlus className="size-4" aria-hidden="true" />}
              onClick={() => {
                setEditingPartner(null)
                setPartnerModalOpen(true)
              }}
            >
              Add partner
            </Button>
            <Button
              size="sm"
              variant="secondary"
              leadingIcon={<ArrowLeftRight className="size-4" aria-hidden="true" />}
              onClick={() => openEntryDialog('transfer')}
            >
              Transfer
            </Button>
            <Button
              size="sm"
              leadingIcon={<Plus className="size-4" aria-hidden="true" />}
              onClick={() => openEntryDialog('expense')}
            >
              Record expense
            </Button>
          </div>
        }
      />

      {/* Executive KPI overview per currency */}
      {summary.isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((idx) => (
            <Skeleton key={idx} className="h-24 w-full" />
          ))}
        </div>
      ) : summary.isError ? (
        <ErrorState error={summary.error} onRetry={() => void summary.refetch()} />
      ) : summaryRows.length === 0 ? (
        <Card>
          <CardBody className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-ink text-[0.875rem] font-medium">Ready for accounting</p>
              <p className="text-ink-subtle text-[0.8125rem]">
                Cash in Hand, Company Bank, Gateway, and standard CA ledgers are pre-configured. Add
                partners or record your first capital deposit, transfer, or expense.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                leadingIcon={<Wallet className="size-4" aria-hidden="true" />}
                onClick={() => openEntryDialog('deposit')}
              >
                Add capital
              </Button>
              <Button
                size="sm"
                leadingIcon={<Plus className="size-4" aria-hidden="true" />}
                onClick={() => openEntryDialog('expense')}
              >
                Record expense
              </Button>
            </div>
          </CardBody>
        </Card>
      ) : (
        <div className="space-y-4">
          {summaryRows.map((row) => (
            <div key={row.currency} className="space-y-2">
              {summaryRows.length > 1 ? (
                <p className="text-ink-subtle text-[0.75rem] font-semibold tracking-wider uppercase">
                  {row.currency} Overview
                </p>
              ) : null}
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <StatTile
                  label={`Cash, bank & wallets (${row.currency})`}
                  tone={row.cash_and_bank_balance_minor < 0 ? 'caution' : 'neutral'}
                  value={formatMoney(row.cash_and_bank_balance_minor, row.currency, {
                    locale: 'en',
                  })}
                  hint={
                    row.fixed_assets_minor > 0
                      ? `Partners ${formatMoney(row.combined_partner_balance_minor, row.currency, { locale: 'en' })} · Assets ${formatMoney(row.fixed_assets_minor, row.currency, { locale: 'en' })}`
                      : `Partner wallets: ${formatMoney(row.combined_partner_balance_minor, row.currency, { locale: 'en' })}`
                  }
                />
                <StatTile
                  label={`Net revenue (${row.currency})`}
                  value={formatMoney(row.net_revenue_minor, row.currency, { locale: 'en' })}
                  hint={
                    row.accounts_receivable_minor > 0
                      ? `AR due: ${formatMoney(row.accounts_receivable_minor, row.currency, { locale: 'en' })}`
                      : row.other_income_minor > 0
                        ? `Subs ${formatMoney(row.collected_total_minor - row.refunded_total_minor, row.currency, { locale: 'en' })} · Other ${formatMoney(row.other_income_minor, row.currency, { locale: 'en' })}`
                        : row.refunded_total_minor > 0
                          ? `Gross ${formatMoney(row.collected_total_minor, row.currency, { locale: 'en' })} · Refunded ${formatMoney(row.refunded_total_minor, row.currency, { locale: 'en' })}`
                          : `Collected ${formatMoney(row.collected_total_minor, row.currency, { locale: 'en' })}`
                  }
                />
                <StatTile
                  label={`Operating expenses (${row.currency})`}
                  value={formatMoney(row.total_expenses_minor, row.currency, { locale: 'en' })}
                  hint={
                    row.accounts_payable_minor > 0
                      ? `AP unpaid bills: ${formatMoney(row.accounts_payable_minor, row.currency, { locale: 'en' })}`
                      : `Capital in ${formatMoney(row.total_deposits_minor, row.currency, { locale: 'en' })}`
                  }
                />
                <StatTile
                  label={`Net profit / (loss) (${row.currency})`}
                  tone={row.net_profit_minor < 0 ? 'caution' : 'neutral'}
                  value={formatMoney(row.net_profit_minor, row.currency, { locale: 'en' })}
                  hint={
                    row.net_tax_payable_minor !== 0
                      ? `Net tax ${formatMoney(row.net_tax_payable_minor, row.currency, { locale: 'en' })}`
                      : row.total_withdrawals_minor > 0
                        ? `Partner draws: ${formatMoney(row.total_withdrawals_minor, row.currency, { locale: 'en' })}`
                        : 'Net revenue minus operating expenses'
                  }
                />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Navigation Tabs */}
      <div
        className="border-line flex flex-wrap gap-1 border-b"
        role="tablist"
        aria-label="Platform finance & accounting sections"
      >
        {(
          [
            ['treasury', 'Cash, bank & partners'],
            ['payables_receivables', 'Payables & receivables'],
            ['entries', `Transactions (${entryList.length})`],
            ['reports', 'Accounting & CA reports'],
            ['accounts', `Chart of accounts (${accountList.length})`],
            ['subscriptions', 'Subscriptions & refunds'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`border-b-2 px-4 py-2.5 text-[0.8125rem] font-semibold transition-colors ${
              tab === id
                ? 'border-brand-600 text-ink'
                : 'text-ink-muted hover:text-ink border-transparent'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Tab 1: Cash, Bank & Partners */}
      {tab === 'treasury' ? (
        <div className="space-y-6">
          {/* Company Cash, Bank & Gateway Cards */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-ink text-[0.9375rem] font-semibold">
                  Company Cash, Bank &amp; Gateway Accounts
                </h2>
                <p className="text-ink-subtle text-xs">
                  Real liquid accounts for company money — transfer between Bank, Cash, and Partner
                  wallets anytime.
                </p>
              </div>
              <Button
                size="sm"
                variant="secondary"
                leadingIcon={<Plus className="size-3.5" aria-hidden="true" />}
                onClick={() => {
                  setEditingAccount(null)
                  setAccountModalOpen(true)
                }}
              >
                New bank / cash account
              </Button>
            </div>

            {accountsQuery.isLoading ? (
              <div className="grid gap-4 md:grid-cols-3">
                <Skeleton className="h-36 w-full" />
                <Skeleton className="h-36 w-full" />
                <Skeleton className="h-36 w-full" />
              </div>
            ) : accountsQuery.isError ? (
              <ErrorState
                error={accountsQuery.error}
                onRetry={() => void accountsQuery.refetch()}
              />
            ) : (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {companyTreasuryAccounts.map((acct) => (
                  <Card key={acct.id}>
                    <CardHeader
                      title={acct.name}
                      description={[
                        `${acct.code} · ${ACCOUNT_SUB_TYPE_LABELS[acct.sub_type]}`,
                        acct.bank_name,
                        acct.account_number_last4 ? `•••• ${acct.account_number_last4}` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                      actions={
                        <div className="flex items-center gap-1">
                          <Badge tone={acct.is_active ? 'info' : 'neutral'}>
                            {acct.sub_type === 'cash'
                              ? 'Cash'
                              : acct.sub_type === 'gateway'
                                ? 'Gateway'
                                : 'Bank'}
                          </Badge>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Edit ${acct.name}`}
                            onClick={() => {
                              setEditingAccount(acct)
                              setAccountModalOpen(true)
                            }}
                          >
                            <Pencil className="size-3.5" aria-hidden="true" />
                          </Button>
                        </div>
                      }
                    />
                    <CardBody className="space-y-3">
                      {acct.balances.length === 0 ? (
                        <p className="text-ink-subtle text-[0.8125rem]">
                          {formatMoney(0, acct.default_currency, { locale: 'en' })}
                        </p>
                      ) : (
                        <div className="space-y-1.5">
                          {acct.balances.map((bal) => (
                            <div
                              key={bal.currency}
                              className="border-line bg-surface-muted flex items-baseline justify-between rounded-lg border px-3 py-2"
                            >
                              <span className="text-ink-muted text-xs font-medium">
                                {bal.currency} balance
                              </span>
                              <span
                                data-numeric=""
                                className={`text-base font-semibold tabular-nums ${
                                  bal.balance_minor < 0
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-emerald-700 dark:text-emerald-400'
                                }`}
                              >
                                {formatMoney(bal.balance_minor, bal.currency, { locale: 'en' })}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="flex flex-wrap gap-1.5">
                        <Button
                          size="sm"
                          variant="secondary"
                          leadingIcon={<Receipt className="size-3.5" aria-hidden="true" />}
                          onClick={() => openEntryDialog('expense', { accountId: acct.id })}
                        >
                          Expense
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          leadingIcon={<ArrowLeftRight className="size-3.5" aria-hidden="true" />}
                          onClick={() => openEntryDialog('transfer', { accountId: acct.id })}
                        >
                          Transfer
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          leadingIcon={<BookOpen className="size-3.5" aria-hidden="true" />}
                          onClick={() => openAccountLedger(acct.id)}
                        >
                          Statement
                        </Button>
                      </div>
                    </CardBody>
                  </Card>
                ))}
              </div>
            )}
          </div>

          {/* Partner Wallets & Spend Summary */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-ink text-[0.9375rem] font-semibold">
                  Partner Accounts &amp; Spend Summary
                </h2>
                <p className="text-ink-subtle text-xs">
                  Each partner&apos;s wallet balance, total expenses paid/attributed, capital added,
                  and drawings.
                </p>
              </div>
              <Button
                size="sm"
                variant="secondary"
                leadingIcon={<UserPlus className="size-3.5" aria-hidden="true" />}
                onClick={() => {
                  setEditingPartner(null)
                  setPartnerModalOpen(true)
                }}
              >
                Add partner
              </Button>
            </div>

            {partners.isLoading ? (
              <div className="grid gap-4 md:grid-cols-2">
                <Skeleton className="h-44 w-full" />
                <Skeleton className="h-44 w-full" />
              </div>
            ) : partners.isError ? (
              <ErrorState error={partners.error} onRetry={() => void partners.refetch()} />
            ) : partnerList.length === 0 ? (
              <Card>
                <CardBody>
                  <EmptyState
                    size="sm"
                    title="No partners added yet"
                    description="Add partners to track each person's capital, out-of-pocket expenses, reimbursements, and transfers."
                    action={
                      <Button
                        size="sm"
                        leadingIcon={<UserPlus className="size-4" aria-hidden="true" />}
                        onClick={() => {
                          setEditingPartner(null)
                          setPartnerModalOpen(true)
                        }}
                      >
                        Add partner
                      </Button>
                    }
                  />
                </CardBody>
              </Card>
            ) : (
              <div className="grid gap-4 lg:grid-cols-2">
                {partnerList.map((partner) => (
                  <Card key={partner.id}>
                    <CardHeader
                      title={partner.name}
                      description={
                        [partner.role_title, partner.email, partner.notes]
                          .filter(Boolean)
                          .join(' · ') || 'Partner account'
                      }
                      actions={
                        <div className="flex items-center gap-1.5">
                          <Badge tone={partner.is_active ? 'positive' : 'neutral'}>
                            {partner.is_active ? 'Active' : 'Inactive'}
                          </Badge>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Edit ${partner.name}`}
                            onClick={() => {
                              setEditingPartner(partner)
                              setPartnerModalOpen(true)
                            }}
                          >
                            <Pencil className="size-3.5" aria-hidden="true" />
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Delete ${partner.name}`}
                            onClick={() => setDeletingPartner(partner)}
                          >
                            <Trash2 className="size-3.5 text-rose-600" aria-hidden="true" />
                          </Button>
                        </div>
                      }
                    />
                    <CardBody className="space-y-4">
                      {partner.balances.length === 0 ? (
                        <p className="text-ink-subtle text-[0.8125rem]">
                          No transactions recorded for this partner yet.
                        </p>
                      ) : (
                        <div className="space-y-3">
                          {partner.balances.map((bal) => (
                            <div
                              key={bal.currency}
                              className="border-line bg-surface-muted space-y-2.5 rounded-lg border p-3"
                            >
                              <div className="flex flex-wrap items-baseline justify-between gap-2">
                                <span className="text-ink-muted text-xs font-medium">
                                  Partner wallet balance ({bal.currency})
                                </span>
                                <span
                                  data-numeric=""
                                  className={`text-lg font-semibold tabular-nums ${
                                    bal.balance_minor < 0
                                      ? 'text-rose-600 dark:text-rose-400'
                                      : 'text-emerald-700 dark:text-emerald-400'
                                  }`}
                                >
                                  {formatMoney(bal.balance_minor, bal.currency, { locale: 'en' })}
                                </span>
                              </div>

                              <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                                <div>
                                  <span className="text-ink-subtle block">Spent</span>
                                  <span
                                    className="text-ink font-semibold tabular-nums"
                                    data-numeric=""
                                  >
                                    {formatMoney(bal.spent_minor, bal.currency, { locale: 'en' })}
                                  </span>
                                </div>
                                <div>
                                  <span className="text-ink-subtle block">Capital &amp; in</span>
                                  <span
                                    className="text-ink font-semibold tabular-nums"
                                    data-numeric=""
                                  >
                                    {formatMoney(
                                      bal.deposited_minor +
                                        bal.collections_minor +
                                        bal.transfers_in_minor,
                                      bal.currency,
                                      { locale: 'en' },
                                    )}
                                  </span>
                                </div>
                                <div>
                                  <span className="text-ink-subtle block">Refunds paid</span>
                                  <span
                                    className="text-ink font-semibold tabular-nums"
                                    data-numeric=""
                                  >
                                    {formatMoney(bal.refunded_by_partner_minor, bal.currency, {
                                      locale: 'en',
                                    })}
                                  </span>
                                </div>
                                <div>
                                  <span className="text-ink-subtle block">Sent / drawn</span>
                                  <span
                                    className="text-ink font-semibold tabular-nums"
                                    data-numeric=""
                                  >
                                    {formatMoney(
                                      bal.transfers_out_minor + bal.withdrawn_minor,
                                      bal.currency,
                                      { locale: 'en' },
                                    )}
                                  </span>
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant="secondary"
                          leadingIcon={<Receipt className="size-3.5" aria-hidden="true" />}
                          onClick={() =>
                            openEntryDialog('expense', {
                              accountId: partner.wallet_account_id ?? '',
                              partnerId: partner.id,
                            })
                          }
                        >
                          Spend
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          leadingIcon={<Wallet className="size-3.5" aria-hidden="true" />}
                          onClick={() =>
                            openEntryDialog('deposit', {
                              accountId: partner.wallet_account_id ?? '',
                              partnerId: partner.id,
                            })
                          }
                        >
                          Capital in
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          leadingIcon={<ArrowLeftRight className="size-3.5" aria-hidden="true" />}
                          onClick={() =>
                            openEntryDialog('transfer', {
                              accountId: partner.wallet_account_id ?? '',
                            })
                          }
                        >
                          Transfer
                        </Button>
                        {partner.wallet_account_id ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            leadingIcon={<BookOpen className="size-3.5" aria-hidden="true" />}
                            onClick={() => openAccountLedger(partner.wallet_account_id!)}
                          >
                            Ledger
                          </Button>
                        ) : null}
                      </div>
                    </CardBody>
                  </Card>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}

      {/* Tab 2: Transactions & Transfers */}
      {tab === 'entries' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="w-40">
                <Select
                  aria-label="Filter by entry type"
                  value={entryFilterType}
                  options={[
                    { value: '', label: 'All types' },
                    { value: 'expense', label: 'Expenses' },
                    { value: 'asset_purchase', label: 'Fixed assets' },
                    { value: 'transfer', label: 'Transfers' },
                    { value: 'income', label: 'Other income' },
                    { value: 'deposit', label: 'Capital in' },
                    { value: 'withdrawal', label: 'Partner draws' },
                  ]}
                  onChange={(e) =>
                    setEntryFilterType(e.target.value as '' | PlatformFinanceEntryType)
                  }
                />
              </div>
              <div className="w-52">
                <Select
                  aria-label="Filter by account"
                  value={entryFilterAccount}
                  options={[
                    { value: '', label: 'All cash / bank / ledgers' },
                    ...accountList.map((a) => ({
                      value: a.id,
                      label: `${a.code} · ${a.name}`,
                    })),
                  ]}
                  onChange={(e) => setEntryFilterAccount(e.target.value)}
                />
              </div>
              <div className="w-44">
                <Select
                  aria-label="Filter by partner"
                  value={entryFilterPartner}
                  options={[
                    { value: '', label: 'All partners' },
                    ...partnerList.map((p) => ({ value: p.id, label: p.name })),
                  ]}
                  onChange={(e) => setEntryFilterPartner(e.target.value)}
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                leadingIcon={<Building2 className="size-3.5" aria-hidden="true" />}
                onClick={() => openEntryDialog('income')}
              >
                Other income
              </Button>
              <Button
                size="sm"
                variant="secondary"
                leadingIcon={<ArrowLeftRight className="size-3.5" aria-hidden="true" />}
                onClick={() => openEntryDialog('transfer')}
              >
                Transfer
              </Button>
              <Button
                size="sm"
                leadingIcon={<Plus className="size-3.5" aria-hidden="true" />}
                onClick={() => openEntryDialog('expense')}
              >
                Record expense
              </Button>
            </div>
          </div>

          <Card>
            {entries.isLoading ? (
              <SkeletonTable rows={5} columns={6} />
            ) : entries.isError ? (
              <CardBody>
                <ErrorState error={entries.error} onRetry={() => void entries.refetch()} />
              </CardBody>
            ) : entryList.length === 0 ? (
              <CardBody>
                <EmptyState
                  size="sm"
                  title="No finance transactions"
                  description="Record expenses from Cash or Bank, log Bank ↔ Cash transfers, add other income, or track partner capital."
                />
              </CardBody>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[60rem] text-start text-[0.8125rem]">
                  <thead className="text-ink-subtle text-[0.75rem]">
                    <tr>
                      <th className="px-4 py-3 font-medium">Date &amp; Voucher</th>
                      <th className="px-4 py-3 font-medium">Type</th>
                      <th className="px-4 py-3 font-medium">Account / Transfer</th>
                      <th className="px-4 py-3 font-medium">Ledger &amp; Description</th>
                      <th className="px-4 py-3 text-end font-medium">Amount</th>
                      <th className="px-4 py-3 text-end font-medium"> </th>
                    </tr>
                  </thead>
                  <tbody>
                    {entryList.map((entry) => {
                      const badge = ENTRY_TYPE_BADGE[entry.entry_type]
                      const ledgerLabel =
                        entry.counter_account_name ??
                        (entry.category
                          ? (PLATFORM_EXPENSE_CATEGORY_LABELS[entry.category] ?? entry.category)
                          : null)
                      return (
                        <tr key={entry.id} className="border-line border-t align-top">
                          <td className="text-ink-muted px-4 py-3 whitespace-nowrap">
                            <div>
                              {formatDate(new Date(`${entry.entry_date}T00:00:00Z`), {
                                locale: 'en',
                                timeZone: 'UTC',
                              })}
                            </div>
                            {entry.voucher_no ? (
                              <div className="text-ink-subtle font-mono text-[0.7rem]">
                                {entry.voucher_no}
                              </div>
                            ) : null}
                          </td>
                          <td className="px-4 py-3">
                            <Badge tone={badge.tone}>{badge.label}</Badge>
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-medium">
                              {entry.entry_type === 'transfer'
                                ? `${entry.account_name ?? entry.partner_name ?? '—'} -> ${entry.to_account_name ?? entry.to_partner_name ?? '—'}`
                                : (entry.account_name ?? entry.partner_name ?? '—')}
                            </div>
                            {entry.partner_name &&
                            entry.account_name &&
                            !entry.account_name.includes(entry.partner_name) ? (
                              <div className="text-ink-subtle text-[0.75rem]">
                                Partner: {entry.partner_name}
                              </div>
                            ) : null}
                          </td>
                          <td className="px-4 py-3">
                            {ledgerLabel ? (
                              <span className="text-ink-subtle me-1.5 text-[0.75rem] font-medium">
                                [{ledgerLabel}]
                              </span>
                            ) : null}
                            <span>{entry.description}</span>
                            {entry.tax_minor > 0 ? (
                              <p className="text-ink-subtle mt-0.5 text-[0.75rem]">
                                Includes {entry.tax_label || 'Tax'}:{' '}
                                {formatMoney(entry.tax_minor, entry.currency, { locale: 'en' })}
                              </p>
                            ) : null}
                            {entry.reference ? (
                              <p className="text-ink-subtle mt-0.5 font-mono text-[0.75rem]">
                                Ref: {entry.reference}
                              </p>
                            ) : null}
                          </td>
                          <td
                            className="px-4 py-3 text-end font-semibold tabular-nums"
                            data-numeric=""
                          >
                            {formatMoney(entry.amount_minor, entry.currency, { locale: 'en' })}
                          </td>
                          <td className="px-4 py-3 text-end">
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Delete ${entry.description}`}
                              onClick={() => setDeletingEntry(entry)}
                            >
                              <Trash2 className="size-3.5 text-rose-600" aria-hidden="true" />
                            </Button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      ) : null}

      {/* Tab 3: Accounting & CA Reports */}
      {tab === 'reports' ? (
        <AccountingReportsSection
          key={`${reportFocus.view}-${reportFocus.accountId}-${reportFocus.nonce}`}
          accounts={accountList}
          partners={partnerList}
          currencies={availableCurrencies}
          initialView={reportFocus.view}
          initialLedgerAccountId={reportFocus.accountId}
          onChanged={invalidateAll}
        />
      ) : null}

      {/* Tab 2: Accounts Payable & Accounts Receivable */}
      {tab === 'payables_receivables' ? (
        <PayablesReceivablesSection
          accounts={accountList}
          partners={partnerList}
          defaultCurrency={primaryCurrency}
          onChanged={invalidateAll}
        />
      ) : null}

      {/* Tab 4: Chart of Accounts */}
      {tab === 'accounts' ? (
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
          onOpenLedger={openAccountLedger}
        />
      ) : null}

      {/* Tab 5: Subscriptions & Refunds */}
      {tab === 'subscriptions' ? <SubscriptionPaymentsSection onChanged={invalidateAll} /> : null}

      {/* Dialogs */}
      <AccountUpsertDialog
        open={accountModalOpen}
        account={editingAccount}
        defaultCurrency={primaryCurrency}
        onOpenChange={setAccountModalOpen}
        onSaved={invalidateAll}
      />

      <PartnerUpsertDialog
        open={partnerModalOpen}
        partner={editingPartner}
        onOpenChange={setPartnerModalOpen}
        onSaved={invalidateAll}
      />

      <FinanceEntryDialog
        open={entryModalState.open}
        accounts={accountList}
        partners={partnerList}
        initialType={entryModalState.type}
        initialAccountId={entryModalState.accountId}
        initialPartnerId={entryModalState.partnerId}
        defaultCurrency={primaryCurrency}
        onOpenChange={(open) => setEntryModalState((prev) => ({ ...prev, open }))}
        onSaved={invalidateAll}
      />

      <ConfirmDialog
        open={Boolean(deletingPartner)}
        onOpenChange={(open) => (open ? undefined : setDeletingPartner(null))}
        title="Remove partner"
        description={
          deletingPartner
            ? `Remove ${deletingPartner.name}? Partners with existing transactions cannot be deleted — mark them inactive instead.`
            : ''
        }
        confirmLabel="Remove"
        tone="danger"
        isPending={busyDeletePartner}
        onConfirm={() => void handleDeletePartner()}
      />

      <ConfirmDialog
        open={Boolean(deletingEntry)}
        onOpenChange={(open) => (open ? undefined : setDeletingEntry(null))}
        title="Delete entry"
        description={
          deletingEntry
            ? `Delete "${deletingEntry.description}" (${formatMoney(deletingEntry.amount_minor, deletingEntry.currency, { locale: 'en' })})? Both the entry and its double-entry journal voucher will be removed.`
            : ''
        }
        confirmLabel="Delete entry"
        tone="danger"
        isPending={busyDeleteEntry}
        onConfirm={() => void handleDeleteEntry()}
      />
    </div>
  )
}
