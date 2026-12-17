import { Plus, RotateCcw } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'

import { adminAgencyDetailPath } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import { Badge, Button, Card, CardBody, EmptyState, Select, SkeletonTable } from '@/components/ui'
import {
  usePlatformDirectory,
  usePlatformFinanceAccounts,
  usePlatformFinancePartners,
  usePlatformFinancePayments,
  usePlatformPlans,
} from '@/features/platform/queries'
import { PAYMENT_STATUS_LABEL, paymentTone } from '@/features/subscription/domain'
import { formatDateTime } from '@/lib/datetime/format'
import { formatMoney } from '@/lib/money/money'
import type { PlatformFinancePaymentRow, PlatformPaymentStatus } from '@/types/database'

import { RecordSubscriptionPaymentDialog, RefundSubscriptionDialog } from './PlatformFinanceDialogs'

const STATUS_OPTIONS: readonly { value: '' | PlatformPaymentStatus; label: string }[] = [
  { value: '', label: 'All payments' },
  { value: 'captured', label: 'Paid' },
  { value: 'refunded', label: 'Refunded' },
  { value: 'failed', label: 'Failed' },
  { value: 'authorized', label: 'Authorized' },
]

export function SubscriptionPaymentsSection({
  onChanged,
}: {
  readonly onChanged: () => Promise<void> | void
}) {
  const [status, setStatus] = useState<'' | PlatformPaymentStatus>('')
  const [recordOpen, setRecordOpen] = useState(false)
  const [refundTarget, setRefundTarget] = useState<PlatformFinancePaymentRow | null>(null)

  const payments = usePlatformFinancePayments({
    status: status === '' ? null : status,
    limit: 200,
  })
  const accountsQuery = usePlatformFinanceAccounts(true)
  const partnersQuery = usePlatformFinancePartners()
  const directoryQuery = usePlatformDirectory(recordOpen)
  const plansQuery = usePlatformPlans(recordOpen)

  const rows = payments.data ?? []
  const accounts = accountsQuery.data ?? []
  const partners = partnersQuery.data ?? []

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="w-full sm:w-64">
          <Select
            aria-label="Filter by payment status"
            value={status}
            options={STATUS_OPTIONS.map((option) => ({
              value: option.value,
              label: option.label,
            }))}
            onChange={(event) => setStatus(event.target.value as '' | PlatformPaymentStatus)}
          />
        </div>
        <Button
          size="sm"
          leadingIcon={<Plus className="size-4" aria-hidden="true" />}
          onClick={() => setRecordOpen(true)}
        >
          Record subscription payment
        </Button>
      </div>

      <Card>
        {payments.isLoading ? (
          <SkeletonTable rows={5} columns={7} />
        ) : payments.isError ? (
          <CardBody>
            <ErrorState error={payments.error} onRetry={() => void payments.refetch()} />
          </CardBody>
        ) : rows.length === 0 ? (
          <CardBody>
            <EmptyState
              size="sm"
              title="No subscription payments"
              description={
                status === ''
                  ? 'Razorpay subscription charges and manual payments will appear here.'
                  : 'No payment matches this status filter.'
              }
            />
          </CardBody>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[64rem] text-start text-[0.8125rem]">
              <thead className="text-ink-subtle text-[0.75rem]">
                <tr>
                  <th className="w-10 py-3 ps-5 pe-2 font-medium">#</th>
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium">Agency</th>
                  <th className="px-4 py-3 font-medium">Plan & source</th>
                  <th className="px-4 py-3 font-medium">Amount</th>
                  <th className="px-4 py-3 font-medium">Status & refund</th>
                  <th className="px-4 py-3 font-medium">Reference</th>
                  <th className="px-4 py-3 text-end font-medium">Action</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((payment, index) => {
                  const canRefund = payment.status === 'captured' || payment.status === 'refunded'
                  const netMinor = Math.max(0, payment.amount_minor - payment.refunded_amount_minor)
                  return (
                    <tr key={payment.id} className="border-line border-t align-top">
                      <td className="text-ink-subtle py-3 ps-5 pe-2 tabular-nums" data-numeric="">
                        {index + 1}
                      </td>
                      <td className="text-ink-muted px-4 py-3 whitespace-nowrap">
                        {formatDateTime(new Date(payment.paid_at ?? payment.created_at), {
                          locale: 'en',
                          timeZone: 'UTC',
                        })}
                      </td>
                      <td className="px-4 py-3">
                        <Link
                          to={adminAgencyDetailPath(payment.organization_id)}
                          className="font-medium hover:underline"
                        >
                          {payment.organization_name}
                        </Link>
                        {payment.account_name || payment.partner_name ? (
                          <p className="text-ink-subtle mt-0.5 text-[0.75rem]">
                            To:{' '}
                            {[
                              payment.account_name,
                              payment.partner_name ? `(${payment.partner_name})` : null,
                            ]
                              .filter(Boolean)
                              .join(' ')}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">
                        <span className="block">{payment.plan_name ?? '—'}</span>
                        <Badge tone={payment.source === 'manual' ? 'info' : 'neutral'}>
                          {payment.source === 'manual' ? 'Manual' : 'Razorpay'}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 tabular-nums" data-numeric="">
                        <span className="font-medium">
                          {formatMoney(payment.amount_minor, payment.currency, { locale: 'en' })}
                        </span>
                        {payment.refunded_amount_minor > 0 ? (
                          <p className="text-ink-subtle mt-0.5 text-[0.75rem]">
                            Net: {formatMoney(netMinor, payment.currency, { locale: 'en' })}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={paymentTone(payment.status)}>
                          {PAYMENT_STATUS_LABEL[payment.status]}
                        </Badge>
                        {payment.refunded_amount_minor > 0 ? (
                          <p className="mt-1 text-[0.75rem] text-rose-700 dark:text-rose-300">
                            Refunded{' '}
                            {formatMoney(payment.refunded_amount_minor, payment.currency, {
                              locale: 'en',
                            })}
                            {payment.refund_account_name
                              ? ` · via ${payment.refund_account_name}`
                              : payment.refund_partner_name
                                ? ` · from ${payment.refund_partner_name}`
                                : ''}
                          </p>
                        ) : null}
                        {payment.refund_reason ? (
                          <p className="text-ink-subtle mt-0.5 max-w-xs text-[0.75rem]">
                            {payment.refund_reason}
                          </p>
                        ) : null}
                        {payment.failure_reason ? (
                          <p className="text-ink-subtle mt-1 max-w-xs text-[0.75rem]">
                            {payment.failure_reason}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 font-mono text-[0.75rem]">
                        <span className="block max-w-[11rem] truncate">
                          {payment.razorpay_payment_id}
                        </span>
                        {payment.notes ? (
                          <span className="text-ink-subtle mt-0.5 block font-sans text-[0.75rem]">
                            {payment.notes}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-4 py-3 text-end">
                        {canRefund ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            leadingIcon={<RotateCcw className="size-3.5" aria-hidden="true" />}
                            onClick={() => setRefundTarget(payment)}
                          >
                            {payment.refunded_amount_minor > 0 ? 'Edit refund' : 'Mark refund'}
                          </Button>
                        ) : null}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <RecordSubscriptionPaymentDialog
        open={recordOpen}
        agencies={directoryQuery.data ?? []}
        plans={plansQuery.data ?? []}
        accounts={accounts}
        partners={partners}
        onOpenChange={setRecordOpen}
        onSaved={onChanged}
      />

      <RefundSubscriptionDialog
        payment={refundTarget}
        accounts={accounts}
        partners={partners}
        onClose={() => setRefundTarget(null)}
        onSaved={onChanged}
      />
    </div>
  )
}
