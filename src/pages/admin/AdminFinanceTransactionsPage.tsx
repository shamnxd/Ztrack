import { ArrowLeftRight, Building2, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Badge,
  Button,
  Card,
  CardBody,
  ConfirmDialog,
  EmptyState,
  PageHeader,
  Select,
  SkeletonTable,
  useToast,
} from '@/components/ui'
import {
  PLATFORM_EXPENSE_CATEGORY_LABELS,
  deletePlatformFinanceEntry,
} from '@/features/platform/api'
import { FinanceEntryDialog } from '@/features/platform/components/PlatformFinanceDialogs'
import { usePlatformFinanceEntries } from '@/features/platform/queries'
import { usePlatformFinanceMeta } from '@/features/platform/usePlatformFinanceMeta'
import { formatDate } from '@/lib/datetime/format'
import { formatMoney } from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { PlatformFinanceEntryRow, PlatformFinanceEntryType } from '@/types/database'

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

/** Focused transaction & inter-account transfer log for the platform. */
export function AdminFinanceTransactionsPage() {
  const toast = useToast()
  const { accountList, partnerList, primaryCurrency, invalidateAll } = usePlatformFinanceMeta({
    includeInactiveAccounts: true,
  })

  const [entryFilterType, setEntryFilterType] = useState<'' | PlatformFinanceEntryType>('')
  const [entryFilterAccount, setEntryFilterAccount] = useState('')
  const [entryFilterPartner, setEntryFilterPartner] = useState('')

  const entries = usePlatformFinanceEntries({
    entryType: entryFilterType === '' ? null : entryFilterType,
    accountId: entryFilterAccount === '' ? null : entryFilterAccount,
    partnerId: entryFilterPartner === '' ? null : entryFilterPartner,
    limit: 250,
  })
  const entryList = entries.data ?? []

  const [entryModalState, setEntryModalState] = useState<{
    open: boolean
    type: PlatformFinanceEntryType
  }>({ open: false, type: 'expense' })
  const [deletingEntry, setDeletingEntry] = useState<PlatformFinanceEntryRow | null>(null)
  const [busyDeleteEntry, setBusyDeleteEntry] = useState(false)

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
        title="Transactions"
        description="Record expenses, fixed asset purchases, inter-account transfers, other income, capital deposits, and partner draws."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              leadingIcon={<Building2 className="size-3.5" aria-hidden="true" />}
              onClick={() => setEntryModalState({ open: true, type: 'income' })}
            >
              Other income
            </Button>
            <Button
              size="sm"
              variant="secondary"
              leadingIcon={<ArrowLeftRight className="size-3.5" aria-hidden="true" />}
              onClick={() => setEntryModalState({ open: true, type: 'transfer' })}
            >
              Transfer
            </Button>
            <Button
              size="sm"
              leadingIcon={<Plus className="size-3.5" aria-hidden="true" />}
              onClick={() => setEntryModalState({ open: true, type: 'expense' })}
            >
              Record expense
            </Button>
          </div>
        }
      />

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
            onChange={(e) => setEntryFilterType(e.target.value as '' | PlatformFinanceEntryType)}
          />
        </div>
        <div className="w-56">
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
                      <td className="px-4 py-3 text-end font-semibold tabular-nums" data-numeric="">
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

      <FinanceEntryDialog
        open={entryModalState.open}
        accounts={accountList}
        partners={partnerList}
        initialType={entryModalState.type}
        defaultCurrency={primaryCurrency}
        onOpenChange={(open) => setEntryModalState((prev) => ({ ...prev, open }))}
        onSaved={invalidateAll}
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
