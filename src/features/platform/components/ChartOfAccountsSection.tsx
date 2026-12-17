import { BookOpen, Pencil, Plus } from 'lucide-react'
import { useState } from 'react'

import { Badge, Button, Card, CardBody, CardHeader, EmptyState, Select } from '@/components/ui'
import { ACCOUNT_SUB_TYPE_LABELS, ACCOUNT_TYPE_LABELS } from '@/features/platform/accounting-utils'
import { formatMoney } from '@/lib/money/money'
import type { PlatformAccountType, PlatformFinanceAccountRow } from '@/types/database'

const TYPE_TONE: Readonly<
  Record<PlatformAccountType, 'info' | 'caution' | 'neutral' | 'positive' | 'critical'>
> = {
  asset: 'info',
  liability: 'caution',
  equity: 'neutral',
  income: 'positive',
  expense: 'critical',
}

export function ChartOfAccountsSection({
  accounts,
  onAddAccount,
  onEditAccount,
  onOpenLedger,
}: {
  readonly accounts: readonly PlatformFinanceAccountRow[]
  readonly onAddAccount: () => void
  readonly onEditAccount: (account: PlatformFinanceAccountRow) => void
  readonly onOpenLedger: (accountId: string) => void
}) {
  const [typeFilter, setTypeFilter] = useState<'' | PlatformAccountType>('')

  const filtered = accounts.filter((a) => !typeFilter || a.account_type === typeFilter)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="w-52">
          <Select
            aria-label="Filter accounts by type"
            value={typeFilter}
            options={[
              { value: '', label: 'All account types' },
              { value: 'asset', label: 'Assets (Cash, Bank, Wallets)' },
              { value: 'liability', label: 'Liabilities & Tax Payable' },
              { value: 'equity', label: 'Equity (Capital & Drawings)' },
              { value: 'income', label: 'Income & Refunds' },
              { value: 'expense', label: 'Expenses' },
            ]}
            onChange={(e) => setTypeFilter(e.target.value as '' | PlatformAccountType)}
          />
        </div>
        <Button
          size="sm"
          leadingIcon={<Plus className="size-4" aria-hidden="true" />}
          onClick={onAddAccount}
        >
          Add ledger account
        </Button>
      </div>

      <Card>
        <CardHeader
          title="Chart of Accounts"
          description="Complete double-entry account structure covering Cash, Bank Accounts, Payment Gateways, Partner Wallets, Tax, Equity, Income and Expenses."
        />
        {filtered.length === 0 ? (
          <CardBody>
            <EmptyState
              size="sm"
              title="No accounts match this filter"
              description="Clear the filter or create a new ledger account."
            />
          </CardBody>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[54rem] text-start text-[0.8125rem]">
              <thead className="text-ink-subtle text-[0.75rem]">
                <tr>
                  <th className="px-4 py-3 font-medium">Code</th>
                  <th className="px-4 py-3 font-medium">Account name</th>
                  <th className="px-4 py-3 font-medium">Type & classification</th>
                  <th className="px-4 py-3 font-medium">Normal</th>
                  <th className="px-4 py-3 text-end font-medium">Current balance</th>
                  <th className="px-4 py-3 text-end font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((acct) => (
                  <tr key={acct.id} className="border-line border-t align-top">
                    <td className="px-4 py-3 font-mono text-[0.75rem] font-semibold">
                      {acct.code}
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-ink font-medium">{acct.name}</span>
                      {!acct.is_active ? (
                        <Badge className="ms-2" tone="neutral">
                          Inactive
                        </Badge>
                      ) : null}
                      {acct.bank_name || acct.account_number_last4 ? (
                        <p className="text-ink-subtle mt-0.5 text-[0.75rem]">
                          {[
                            acct.bank_name,
                            acct.account_number_last4 ? `•••• ${acct.account_number_last4}` : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      ) : acct.notes ? (
                        <p className="text-ink-subtle mt-0.5 max-w-md text-[0.75rem]">
                          {acct.notes}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone={TYPE_TONE[acct.account_type]}>
                          {ACCOUNT_TYPE_LABELS[acct.account_type]}
                        </Badge>
                        <span className="text-ink-subtle text-[0.75rem]">
                          {ACCOUNT_SUB_TYPE_LABELS[acct.sub_type]}
                        </span>
                      </div>
                    </td>
                    <td className="text-ink-subtle px-4 py-3 text-[0.75rem] uppercase">
                      {acct.normal_balance === 'debit' ? 'DR' : 'CR'}
                    </td>
                    <td className="px-4 py-3 text-end tabular-nums" data-numeric="">
                      {acct.balances.length === 0 ? (
                        <span className="text-ink-subtle">—</span>
                      ) : (
                        <div className="space-y-0.5">
                          {acct.balances.map((b) => (
                            <div
                              key={b.currency}
                              className={`font-semibold ${
                                b.balance_minor < 0
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-ink'
                              }`}
                            >
                              {formatMoney(b.balance_minor, b.currency, { locale: 'en' })}
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-end whitespace-nowrap">
                      <Button
                        size="sm"
                        variant="ghost"
                        leadingIcon={<BookOpen className="size-3.5" aria-hidden="true" />}
                        onClick={() => onOpenLedger(acct.id)}
                      >
                        Ledger
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label={`Edit ${acct.name}`}
                        onClick={() => onEditAccount(acct)}
                      >
                        <Pencil className="size-3.5" aria-hidden="true" />
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}
