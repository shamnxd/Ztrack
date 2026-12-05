import { AlertTriangle, ArrowDownLeft, Banknote, Clock, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import { rentalDetailPath } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Badge,
  Button,
  Card,
  CardBody,
  EmptyState,
  Input,
  PageHeader,
  Select,
  SkeletonTable,
} from '@/components/ui'
import { KpiStrip } from '@/features/finance/components/KpiStrip'
import {
  AR_BUCKET_LABELS,
  AR_BUCKET_TONES,
  type ArAgingBucket,
  arAgingBucket,
  arDaysPastDue,
  sumByCurrency,
} from '@/features/finance/domain'
import { useReceivables } from '@/features/finance/queries'
import { PaymentDialog } from '@/features/rentals/components/PaymentDialog'
import { RentalStatusBadge } from '@/features/rentals/components/RentalBadges'
import { useOrganization, usePermission } from '@/features/workspace/workspace-context'
import { formatDate } from '@/lib/datetime/format'
import { formatMoney } from '@/lib/money/money'
import { useNow } from '@/lib/utils/useNow'
import type { RentalBoardEntry, RentalStatus } from '@/types/database'

export function ReceivablesPage() {
  const organization = useOrganization()
  const nowMs = useNow()
  const now = useMemo(() => new Date(nowMs), [nowMs])
  const canCollect = usePermission('payments.create')

  const [search, setSearch] = useState('')
  const [bucketFilter, setBucketFilter] = useState<'' | ArAgingBucket>('')
  const [statusFilter, setStatusFilter] = useState<'' | RentalStatus>('')
  const [collectTarget, setCollectTarget] = useState<RentalBoardEntry | null>(null)

  const receivablesQuery = useReceivables()
  const rows = useMemo(() => receivablesQuery.data ?? [], [receivablesQuery.data])

  const formatMultiCurrency = (map: ReadonlyMap<string, number>) => {
    if (map.size === 0) {
      return formatMoney(0, organization.default_currency, { locale: organization.locale })
    }
    return Array.from(map.entries())
      .map(([currency, amount]) => formatMoney(amount, currency, { locale: organization.locale }))
      .join(' · ')
  }

  const kpis = useMemo(() => {
    const total = sumByCurrency(rows, (r) => r.balance_due_minor)
    const bucket1to30 = sumByCurrency(
      rows.filter((r) => arAgingBucket(r, now) === '1_30'),
      (r) => r.balance_due_minor,
    )
    const bucket31to60 = sumByCurrency(
      rows.filter((r) => arAgingBucket(r, now) === '31_60'),
      (r) => r.balance_due_minor,
    )
    const bucket61Plus = sumByCurrency(
      rows.filter((r) => arAgingBucket(r, now) === '61_plus'),
      (r) => r.balance_due_minor,
    )
    return { total, bucket1to30, bucket31to60, bucket61Plus }
  }, [rows, now])

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase()
    return rows.filter((row) => {
      if (bucketFilter && arAgingBucket(row, now) !== bucketFilter) return false
      if (statusFilter && row.status !== statusFilter) return false
      if (!needle) return true
      return (
        row.reference.toLowerCase().includes(needle) ||
        row.customer_name.toLowerCase().includes(needle) ||
        row.vehicle_plate.toLowerCase().includes(needle)
      )
    })
  }, [rows, search, bucketFilter, statusFilter, now])

  return (
    <div className="space-y-6">
      <PageHeader
        title="Accounts receivable"
        description={`Open customer balances and overdue aging across contracts in ${organization.name}.`}
      />

      <KpiStrip
        isLoading={receivablesQuery.isLoading}
        items={[
          {
            label: 'Total receivable',
            value: formatMultiCurrency(kpis.total),
            hint: `${rows.length} ${rows.length === 1 ? 'contract' : 'contracts'} with balance due`,
            icon: ArrowDownLeft,
          },
          {
            label: '1–30 days overdue',
            value: formatMultiCurrency(kpis.bucket1to30),
            tone: kpis.bucket1to30.size > 0 ? 'caution' : 'default',
            icon: Clock,
          },
          {
            label: '31–60 days overdue',
            value: formatMultiCurrency(kpis.bucket31to60),
            tone: kpis.bucket31to60.size > 0 ? 'caution' : 'default',
            icon: AlertTriangle,
          },
          {
            label: '60+ days overdue',
            value: formatMultiCurrency(kpis.bucket61Plus),
            tone: kpis.bucket61Plus.size > 0 ? 'critical' : 'default',
            icon: AlertTriangle,
          },
        ]}
      />

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <Search
            className="text-ink-subtle pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2"
            aria-hidden="true"
          />
          <Input
            aria-label="Search receivables"
            placeholder="Contract #, customer, or plate…"
            className="ps-8"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="w-44">
          <Select
            aria-label="Filter by aging bucket"
            value={bucketFilter}
            options={[
              { value: '', label: 'All aging buckets' },
              { value: 'current', label: 'Current' },
              { value: '1_30', label: '1–30d overdue' },
              { value: '31_60', label: '31–60d overdue' },
              { value: '61_plus', label: '60+d overdue' },
            ]}
            onChange={(e) => setBucketFilter(e.target.value as '' | ArAgingBucket)}
          />
        </div>
        <div className="w-44">
          <Select
            aria-label="Filter by contract status"
            value={statusFilter}
            options={[
              { value: '', label: 'All open contracts' },
              { value: 'completed', label: 'Completed (unpaid)' },
              { value: 'active', label: 'Active' },
              { value: 'reserved', label: 'Reserved' },
            ]}
            onChange={(e) => setStatusFilter(e.target.value as '' | RentalStatus)}
          />
        </div>
      </div>

      {receivablesQuery.isLoading ? (
        <SkeletonTable rows={5} columns={6} />
      ) : receivablesQuery.isError ? (
        <Card>
          <CardBody>
            <ErrorState
              error={receivablesQuery.error}
              title="Receivables could not be loaded"
              onRetry={() => void receivablesQuery.refetch()}
            />
          </CardBody>
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <CardBody>
            <EmptyState
              icon={Banknote}
              title={
                rows.length === 0 ? 'No open customer balances' : 'No receivables match filters'
              }
              description={
                rows.length === 0
                  ? 'All active, reserved, and completed rental contracts are currently settled.'
                  : 'Try another search or aging filter.'
              }
            />
          </CardBody>
        </Card>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[52rem] text-[0.8125rem]">
              <thead>
                <tr className="border-line text-ink-subtle text-2xs border-b tracking-wide uppercase">
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">
                    Contract
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">
                    Customer & vehicle
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-start font-medium">
                    Aging
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-end font-medium">
                    Total / Paid
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-end font-medium">
                    Balance due
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-end font-medium">
                    <span className="sr-only">Action</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-line divide-y">
                {filtered.map((row) => {
                  const bucket = arAgingBucket(row, now)
                  const daysPast = arDaysPastDue(row, now)

                  return (
                    <tr key={row.id} className="hover:bg-surface-muted/50">
                      <td className="px-4 py-2.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            to={rentalDetailPath(row.id)}
                            className="identifier text-brand-700 font-medium hover:underline"
                          >
                            {row.reference}
                          </Link>
                          <RentalStatusBadge status={row.status} />
                        </div>
                        <p className="text-ink-subtle mt-0.5 text-[0.75rem]">
                          End{' '}
                          {formatDate(new Date(row.ends_at), {
                            locale: organization.locale,
                            timeZone: organization.time_zone,
                          })}
                        </p>
                      </td>
                      <td className="px-4 py-2.5">
                        <p className="text-ink font-medium">{row.customer_name}</p>
                        <p className="text-ink-subtle text-[0.75rem]">
                          <span className="identifier">{row.vehicle_plate}</span> ·{' '}
                          {row.vehicle_make} {row.vehicle_model}
                        </p>
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge tone={AR_BUCKET_TONES[bucket]}>{AR_BUCKET_LABELS[bucket]}</Badge>
                        {daysPast > 0 ? (
                          <p className="text-ink-subtle mt-0.5 text-[0.75rem]">
                            {daysPast} {daysPast === 1 ? 'day' : 'days'} past end date
                          </p>
                        ) : null}
                      </td>
                      <td className="numeric px-4 py-2.5 text-end">
                        <p className="text-ink">
                          {formatMoney(row.total_minor, row.currency, {
                            locale: organization.locale,
                          })}
                        </p>
                        <p className="text-ink-subtle text-[0.75rem]">
                          Paid{' '}
                          {formatMoney(row.amount_paid_minor, row.currency, {
                            locale: organization.locale,
                          })}
                        </p>
                      </td>
                      <td className="numeric px-4 py-2.5 text-end">
                        <p className="text-critical-600 font-semibold">
                          {formatMoney(row.balance_due_minor, row.currency, {
                            locale: organization.locale,
                          })}
                        </p>
                        {row.deposit_held_minor > 0 ? (
                          <p className="text-ink-subtle text-[0.75rem]">
                            Escrow{' '}
                            {formatMoney(row.deposit_held_minor, row.currency, {
                              locale: organization.locale,
                            })}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-4 py-2.5 text-end whitespace-nowrap">
                        {canCollect ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => setCollectTarget(row)}
                          >
                            Collect payment
                          </Button>
                        ) : (
                          <Link
                            to={rentalDetailPath(row.id)}
                            className="text-brand-600 text-[0.75rem] font-medium hover:underline"
                          >
                            View
                          </Link>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {collectTarget ? (
        <PaymentDialog
          key={`${collectTarget.id}-charge`}
          open
          onOpenChange={(open) => !open && setCollectTarget(null)}
          rentalId={collectTarget.id}
          currency={collectTarget.currency}
          locale={organization.locale}
          timeZone={organization.time_zone}
          balanceDueMinor={collectTarget.balance_due_minor}
          depositHeldMinor={collectTarget.deposit_held_minor}
          depositAgreedMinor={collectTarget.deposit_minor}
          intent="charge"
        />
      ) : null}
    </div>
  )
}
