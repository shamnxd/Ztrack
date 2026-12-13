import { useState } from 'react'
import { Link } from 'react-router-dom'

import { adminAgencyDetailPath } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Badge,
  Card,
  CardBody,
  EmptyState,
  PageHeader,
  Select,
  SkeletonTable,
} from '@/components/ui'
import { usePlatformPayments } from '@/features/platform/queries'
import { PAYMENT_STATUS_LABEL, paymentTone } from '@/features/subscription/domain'
import { formatDateTime } from '@/lib/datetime/format'
import { formatMoney } from '@/lib/money/money'
import type { PlatformPaymentStatus } from '@/types/database'

const STATUS_OPTIONS: readonly { value: '' | PlatformPaymentStatus; label: string }[] = [
  { value: '', label: 'All payments' },
  { value: 'captured', label: 'Paid' },
  { value: 'failed', label: 'Failed' },
  { value: 'authorized', label: 'Authorized' },
  { value: 'refunded', label: 'Refunded' },
]

/** Every Razorpay charge for an agency subscription. */
export function AdminPaymentsPage() {
  const [status, setStatus] = useState<'' | PlatformPaymentStatus>('')
  const payments = usePlatformPayments({ status: status === '' ? null : status, limit: 200 })
  const rows = payments.data ?? []

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Payments"
        description="Subscription charges Razorpay reported, newest first."
      />

      <div className="sm:w-64">
        <Select
          aria-label="Filter by payment status"
          value={status}
          options={STATUS_OPTIONS.map((option) => ({ value: option.value, label: option.label }))}
          onChange={(event) => setStatus(event.target.value as '' | PlatformPaymentStatus)}
        />
      </div>

      <Card>
        {payments.isLoading ? (
          <SkeletonTable rows={5} columns={6} />
        ) : payments.isError ? (
          <CardBody>
            <ErrorState error={payments.error} onRetry={() => void payments.refetch()} />
          </CardBody>
        ) : rows.length === 0 ? (
          <CardBody>
            <EmptyState
              size="sm"
              title="No payments"
              description={
                status === ''
                  ? 'When an agency pays for a plan, the charge appears here.'
                  : 'No payment has this status.'
              }
            />
          </CardBody>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[56rem] text-start text-[0.8125rem]">
              <thead className="text-ink-subtle text-[0.75rem]">
                <tr>
                  <th className="w-10 py-3 ps-5 pe-2 font-medium">#</th>
                  <th className="px-5 py-3 font-medium">Date</th>
                  <th className="px-5 py-3 font-medium">Agency</th>
                  <th className="px-5 py-3 font-medium">Plan</th>
                  <th className="px-5 py-3 font-medium">Amount</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium">Razorpay payment</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((payment, index) => (
                  <tr key={payment.id} className="border-line border-t align-top">
                    <td className="text-ink-subtle py-3 ps-5 pe-2 tabular-nums" data-numeric="">
                      {index + 1}
                    </td>
                    <td className="text-ink-muted px-5 py-3">
                      {formatDateTime(new Date(payment.paid_at ?? payment.created_at), {
                        locale: 'en',
                        timeZone: 'UTC',
                      })}
                    </td>
                    <td className="px-5 py-3">
                      <Link
                        to={adminAgencyDetailPath(payment.organization_id)}
                        className="font-medium hover:underline"
                      >
                        {payment.organization_name}
                      </Link>
                    </td>
                    <td className="px-5 py-3">{payment.plan_name ?? '—'}</td>
                    <td className="px-5 py-3 tabular-nums" data-numeric="">
                      {formatMoney(payment.amount_minor, payment.currency, { locale: 'en' })}
                    </td>
                    <td className="px-5 py-3">
                      <Badge tone={paymentTone(payment.status)}>
                        {PAYMENT_STATUS_LABEL[payment.status]}
                      </Badge>
                      {payment.failure_reason ? (
                        <p className="text-ink-subtle mt-1 max-w-xs text-[0.75rem]">
                          {payment.failure_reason}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-5 py-3 font-mono text-[0.75rem]">
                      {payment.razorpay_payment_id}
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
