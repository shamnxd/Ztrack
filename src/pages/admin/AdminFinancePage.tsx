import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeftRight, Pencil, Plus, Receipt, Trash2, UserPlus, Wallet } from 'lucide-react'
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
  PageHeader,
  Select,
  Skeleton,
  SkeletonTable,
  useToast,
} from '@/components/ui'
import {
  PLATFORM_EXPENSE_CATEGORY_LABELS,
  deletePlatformFinanceEntry,
  deletePlatformFinancePartner,
} from '@/features/platform/api'
import {
  FinanceEntryDialog,
  PartnerUpsertDialog,
} from '@/features/platform/components/PlatformFinanceDialogs'
import { SubscriptionPaymentsSection } from '@/features/platform/components/SubscriptionPaymentsSection'
import {
  usePlatformFinanceEntries,
  usePlatformFinancePartners,
  usePlatformFinanceSummary,
} from '@/features/platform/queries'
import { formatDate } from '@/lib/datetime/format'
import { formatMoney } from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import type {
  PlatformFinanceEntryRow,
  PlatformFinanceEntryType,
  PlatformFinancePartnerRow,
} from '@/types/database'

import { StatTile } from './StatTile'

type FinanceTab = 'partners' | 'entries' | 'subscriptions'

const ENTRY_TYPE_BADGE: Record<
  PlatformFinanceEntryType,
  { readonly label: string; readonly tone: 'critical' | 'positive' | 'info' | 'caution' }
> = {
  expense: { label: 'Expense', tone: 'critical' },
  deposit: { label: 'Funds added', tone: 'positive' },
  transfer: { label: 'Transfer', tone: 'info' },
  withdrawal: { label: 'Withdrawal', tone: 'caution' },
}

export function AdminFinancePage() {
  const client = useQueryClient()
  const toast = useToast()

  const summary = usePlatformFinanceSummary()
  const partners = usePlatformFinancePartners()

  const [tab, setTab] = useState<FinanceTab>('partners')
  const [entryFilterType, setEntryFilterType] = useState<'' | PlatformFinanceEntryType>('')
  const [entryFilterPartner, setEntryFilterPartner] = useState('')

  const entries = usePlatformFinanceEntries({
    entryType: entryFilterType === '' ? null : entryFilterType,
    partnerId: entryFilterPartner === '' ? null : entryFilterPartner,
    limit: 250,
  })

  const [partnerModalOpen, setPartnerModalOpen] = useState(false)
  const [editingPartner, setEditingPartner] = useState<PlatformFinancePartnerRow | null>(null)
  const [deletingPartner, setDeletingPartner] = useState<PlatformFinancePartnerRow | null>(null)
  const [busyDeletePartner, setBusyDeletePartner] = useState(false)

  const [entryModalState, setEntryModalState] = useState<{
    open: boolean
    type: PlatformFinanceEntryType
    partnerId: string
  }>({ open: false, type: 'expense', partnerId: '' })
  const [deletingEntry, setDeletingEntry] = useState<PlatformFinanceEntryRow | null>(null)
  const [busyDeleteEntry, setBusyDeleteEntry] = useState(false)

  const invalidateAll = () => client.invalidateQueries({ queryKey: ['platform'] })

  const summaryRows = summary.data ?? []
  const partnerList = partners.data ?? []
  const entryList = entries.data ?? []
  const primaryCurrency = summaryRows[0]?.currency ?? partnerList[0]?.balances[0]?.currency ?? 'INR'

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
      toast.success('Finance entry deleted')
      setDeletingEntry(null)
    } catch (err) {
      toast.error('Could not delete entry', toErrorMessage(err))
    } finally {
      setBusyDeleteEntry(false)
    }
  }

  const openEntryDialog = (type: PlatformFinanceEntryType, partnerId = '') => {
    if (partnerList.length === 0) {
      toast.toast({
        title: 'Add a partner first',
        description: 'Create partner accounts before recording expenses or funds.',
        tone: 'info',
      })
      setEditingPartner(null)
      setPartnerModalOpen(true)
      return
    }
    setEntryModalState({ open: true, type, partnerId })
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Finance"
        description="Manage partner accounts, shared expenses, capital additions, and subscription refunds."
        actions={
          <div className="flex flex-wrap items-center gap-2">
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
              leadingIcon={<Wallet className="size-4" aria-hidden="true" />}
              onClick={() => openEntryDialog('deposit')}
            >
              Add funds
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

      {/* Business overview KPIs per currency */}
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
              <p className="text-ink text-[0.875rem] font-medium">No financial activity yet</p>
              <p className="text-ink-subtle text-[0.8125rem]">
                Add your partners first, then record funds added, expenses paid, or subscription
                payments.
              </p>
            </div>
            <Button
              size="sm"
              leadingIcon={<UserPlus className="size-4" aria-hidden="true" />}
              onClick={() => {
                setEditingPartner(null)
                setPartnerModalOpen(true)
              }}
            >
              Add first partner
            </Button>
          </CardBody>
        </Card>
      ) : (
        <div className="space-y-4">
          {summaryRows.map((row) => (
            <div key={row.currency} className="space-y-2">
              {summaryRows.length > 1 ? (
                <p className="text-ink-subtle text-[0.75rem] font-semibold tracking-wider uppercase">
                  {row.currency} Summary
                </p>
              ) : null}
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <StatTile
                  label={`Net subscription revenue (${row.currency})`}
                  value={formatMoney(row.net_revenue_minor, row.currency, { locale: 'en' })}
                  hint={
                    row.refunded_total_minor > 0
                      ? `Collected ${formatMoney(row.collected_total_minor, row.currency, { locale: 'en' })} · Refunded ${formatMoney(row.refunded_total_minor, row.currency, { locale: 'en' })}`
                      : `Collected ${formatMoney(row.collected_total_minor, row.currency, { locale: 'en' })}`
                  }
                />
                <StatTile
                  label={`Total spent (${row.currency})`}
                  value={formatMoney(row.total_expenses_minor, row.currency, { locale: 'en' })}
                  hint={`Capital added ${formatMoney(row.total_deposits_minor, row.currency, { locale: 'en' })}`}
                />
                <StatTile
                  label={`Net profit / loss (${row.currency})`}
                  tone={row.net_profit_minor < 0 ? 'caution' : 'neutral'}
                  value={formatMoney(row.net_profit_minor, row.currency, { locale: 'en' })}
                  hint="Net subscription revenue minus expenses"
                />
                <StatTile
                  label={`Partner accounts balance (${row.currency})`}
                  tone={row.combined_partner_balance_minor < 0 ? 'caution' : 'neutral'}
                  value={formatMoney(row.combined_partner_balance_minor, row.currency, {
                    locale: 'en',
                  })}
                  hint={
                    row.total_withdrawals_minor > 0
                      ? `Withdrawals ${formatMoney(row.total_withdrawals_minor, row.currency, { locale: 'en' })}`
                      : 'Combined cash across partner accounts'
                  }
                />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Navigation tabs */}
      <div
        className="border-line flex flex-wrap gap-1 border-b"
        role="tablist"
        aria-label="Platform finance sections"
      >
        {(
          [
            ['partners', `Partners & accounts (${partnerList.length})`],
            ['entries', `Expenses & ledger (${entryList.length})`],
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

      {/* Tab 1: Partners & Accounts */}
      {tab === 'partners' ? (
        partners.isLoading ? (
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
                description="Add both partners so every expense, deposit, transfer, and refund is tied to the right person's account."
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
                              Account balance ({bal.currency})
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
                              <span className="text-ink font-semibold tabular-nums" data-numeric="">
                                {formatMoney(bal.spent_minor, bal.currency, { locale: 'en' })}
                              </span>
                            </div>
                            <div>
                              <span className="text-ink-subtle block">Funds added</span>
                              <span className="text-ink font-semibold tabular-nums" data-numeric="">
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
                              <span className="text-ink font-semibold tabular-nums" data-numeric="">
                                {formatMoney(bal.refunded_by_partner_minor, bal.currency, {
                                  locale: 'en',
                                })}
                              </span>
                            </div>
                            <div>
                              <span className="text-ink-subtle block">Sent / drawn</span>
                              <span className="text-ink font-semibold tabular-nums" data-numeric="">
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
                      onClick={() => openEntryDialog('expense', partner.id)}
                    >
                      Spend
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      leadingIcon={<Wallet className="size-3.5" aria-hidden="true" />}
                      onClick={() => openEntryDialog('deposit', partner.id)}
                    >
                      Add funds
                    </Button>
                    {partnerList.length > 1 ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        leadingIcon={<ArrowLeftRight className="size-3.5" aria-hidden="true" />}
                        onClick={() => openEntryDialog('transfer', partner.id)}
                      >
                        Transfer
                      </Button>
                    ) : null}
                  </div>
                </CardBody>
              </Card>
            ))}
          </div>
        )
      ) : null}

      {/* Tab 2: Expenses & Ledger */}
      {tab === 'entries' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="w-44">
                <Select
                  aria-label="Filter by entry type"
                  value={entryFilterType}
                  options={[
                    { value: '', label: 'All types' },
                    { value: 'expense', label: 'Expenses only' },
                    { value: 'deposit', label: 'Funds added' },
                    { value: 'transfer', label: 'Transfers' },
                    { value: 'withdrawal', label: 'Withdrawals' },
                  ]}
                  onChange={(e) =>
                    setEntryFilterType(e.target.value as '' | PlatformFinanceEntryType)
                  }
                />
              </div>
              <div className="w-48">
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
              {partnerList.length > 1 ? (
                <Button
                  size="sm"
                  variant="secondary"
                  leadingIcon={<ArrowLeftRight className="size-3.5" aria-hidden="true" />}
                  onClick={() => openEntryDialog('transfer')}
                >
                  Transfer
                </Button>
              ) : null}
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
                  title="No finance entries"
                  description="Record partner expenses, fund additions, withdrawals, or transfers to track every rupee/riyal."
                />
              </CardBody>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[56rem] text-start text-[0.8125rem]">
                  <thead className="text-ink-subtle text-[0.75rem]">
                    <tr>
                      <th className="px-4 py-3 font-medium">Date</th>
                      <th className="px-4 py-3 font-medium">Type</th>
                      <th className="px-4 py-3 font-medium">Partner</th>
                      <th className="px-4 py-3 font-medium">Category & description</th>
                      <th className="px-4 py-3 text-end font-medium">Amount</th>
                      <th className="px-4 py-3 text-end font-medium"> </th>
                    </tr>
                  </thead>
                  <tbody>
                    {entryList.map((entry) => {
                      const badge = ENTRY_TYPE_BADGE[entry.entry_type]
                      const categoryLabel = entry.category
                        ? (PLATFORM_EXPENSE_CATEGORY_LABELS[entry.category] ?? entry.category)
                        : null
                      return (
                        <tr key={entry.id} className="border-line border-t align-top">
                          <td className="text-ink-muted px-4 py-3 whitespace-nowrap">
                            {formatDate(new Date(`${entry.entry_date}T00:00:00Z`), {
                              locale: 'en',
                              timeZone: 'UTC',
                            })}
                          </td>
                          <td className="px-4 py-3">
                            <Badge tone={badge.tone}>{badge.label}</Badge>
                          </td>
                          <td className="px-4 py-3 font-medium">
                            {entry.entry_type === 'transfer' && entry.to_partner_name
                              ? `${entry.partner_name} -> ${entry.to_partner_name}`
                              : entry.partner_name}
                          </td>
                          <td className="px-4 py-3">
                            {categoryLabel ? (
                              <span className="text-ink-subtle me-1.5 text-[0.75rem] font-medium">
                                [{categoryLabel}]
                              </span>
                            ) : null}
                            <span>{entry.description}</span>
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

      {/* Tab 3: Subscriptions & Refunds */}
      {tab === 'subscriptions' ? <SubscriptionPaymentsSection onChanged={invalidateAll} /> : null}

      <PartnerUpsertDialog
        open={partnerModalOpen}
        partner={editingPartner}
        onOpenChange={setPartnerModalOpen}
        onSaved={invalidateAll}
      />

      <FinanceEntryDialog
        open={entryModalState.open}
        partners={partnerList}
        initialType={entryModalState.type}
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
            ? `Remove ${deletingPartner.name}? Partners with existing expenses or payments cannot be deleted — mark them inactive instead.`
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
        title="Delete finance entry"
        description={
          deletingEntry
            ? `Delete "${deletingEntry.description}" (${formatMoney(deletingEntry.amount_minor, deletingEntry.currency, { locale: 'en' })})? Partner balances will recalculate automatically.`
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
