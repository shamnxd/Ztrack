import { Link } from 'react-router-dom'

import { adminAgencyDetailPath, paths } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Badge,
  ButtonLink,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  PageHeader,
  Skeleton,
} from '@/components/ui'
import {
  usePlatformDashboard,
  usePlatformDirectory,
  usePlatformPayments,
  usePlatformRevenue,
} from '@/features/platform/queries'
import { PAYMENT_STATUS_LABEL, paymentTone, priceLabel } from '@/features/subscription/domain'
import { formatDate } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatMoney } from '@/lib/money/money'

import { StatTile } from './StatTile'

function shortDate(value: string): string {
  return formatDate(new Date(value), { locale: 'en', timeZone: 'UTC' })
}

/** How the business is doing: agencies, paying customers, revenue and payment trouble. */
export function AdminDashboardPage() {
  const { t } = useAppTranslation()
  const summary = usePlatformDashboard()
  const revenue = usePlatformRevenue()
  const directory = usePlatformDirectory()
  const payments = usePlatformPayments({ limit: 6 })

  const stats = summary.data
  const recentAgencies = (directory.data ?? []).slice(0, 6)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('nav.admin.dashboard')}
        description="Agencies, subscriptions and payments across Ztrack."
      />

      {summary.isError ? (
        <ErrorState error={summary.error} onRetry={() => void summary.refetch()} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatTile
            label="Agencies"
            value={stats ? stats.total_agencies : <Skeleton className="h-8 w-16" />}
            hint={stats ? `${stats.new_agencies_30d} new in the last 30 days` : null}
          />
          <StatTile
            label="Paying agencies"
            value={stats ? stats.paying_agencies : <Skeleton className="h-8 w-16" />}
            hint={stats ? `${stats.free_agencies} on a free plan` : null}
          />
          <StatTile
            label="Need attention"
            tone={stats && stats.attention_agencies > 0 ? 'caution' : 'neutral'}
            value={stats ? stats.attention_agencies : <Skeleton className="h-8 w-16" />}
            hint="Payment failed or unpaid"
          />
          <StatTile
            label="Failed payments"
            tone={stats && stats.failed_payments_30d > 0 ? 'caution' : 'neutral'}
            value={stats ? stats.failed_payments_30d : <Skeleton className="h-8 w-16" />}
            hint="In the last 30 days"
          />
        </div>
      )}

      <Card>
        <CardHeader
          title="Revenue"
          description="Monthly value of paid plans, and what Razorpay collected since the first of this month."
        />
        <CardBody>
          {revenue.isLoading ? (
            <Skeleton className="h-12 w-64" />
          ) : revenue.isError ? (
            <ErrorState error={revenue.error} onRetry={() => void revenue.refetch()} />
          ) : (revenue.data ?? []).length === 0 ? (
            <EmptyState
              size="sm"
              title="No paid subscription yet"
              description="When an agency buys a paid plan, its monthly value appears here."
            />
          ) : (
            <ul className="flex flex-wrap gap-10">
              {(revenue.data ?? []).map((row) => (
                <li key={row.currency} className="space-y-2">
                  <p className="text-ink-subtle text-[0.75rem]">{row.currency}</p>
                  <p className="text-[1.25rem] font-semibold tabular-nums" data-numeric="">
                    {formatMoney(row.monthly_recurring_minor, row.currency, { locale: 'en' })}
                    <span className="text-ink-subtle ms-1 text-[0.75rem] font-normal">
                      per month
                    </span>
                  </p>
                  <p className="text-ink-subtle text-[0.75rem]">
                    {row.subscription_count === 1
                      ? '1 paid subscription'
                      : `${row.subscription_count} paid subscriptions`}
                    {' · '}
                    {formatMoney(row.collected_this_month_minor, row.currency, {
                      locale: 'en',
                    })}{' '}
                    collected this month
                  </p>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader
            title="Recent sign-ups"
            actions={
              <ButtonLink to={paths.adminAgencies} size="sm" variant="ghost">
                All agencies
              </ButtonLink>
            }
          />
          {directory.isError ? (
            <CardBody>
              <ErrorState error={directory.error} onRetry={() => void directory.refetch()} />
            </CardBody>
          ) : recentAgencies.length === 0 ? (
            <CardBody>
              <p className="text-ink-subtle text-[0.8125rem]">
                {directory.isLoading ? 'Loading agencies…' : 'No agencies yet.'}
              </p>
            </CardBody>
          ) : (
            <ul className="divide-line divide-y">
              {recentAgencies.map((agency) => (
                <li
                  key={agency.organization_id}
                  className="flex items-center justify-between gap-3 px-5 py-3"
                >
                  <div className="min-w-0">
                    <Link
                      to={adminAgencyDetailPath(agency.organization_id)}
                      className="block truncate text-[0.8125rem] font-medium hover:underline"
                    >
                      {agency.name}
                    </Link>
                    <p className="text-ink-subtle truncate text-[0.75rem]">
                      {agency.owner_email ?? 'No owner'} · {shortDate(agency.signed_up_at)}
                    </p>
                  </div>
                  <span className="text-ink-muted shrink-0 text-[0.75rem]">
                    {agency.plan_name ?? 'No plan'}
                    {agency.plan_name
                      ? ` · ${priceLabel(agency.amount_minor, agency.currency, agency.billing_interval)}`
                      : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader
            title="Recent payments"
            actions={
              <ButtonLink to={paths.adminPayments} size="sm" variant="ghost">
                All payments
              </ButtonLink>
            }
          />
          {payments.isError ? (
            <CardBody>
              <ErrorState error={payments.error} onRetry={() => void payments.refetch()} />
            </CardBody>
          ) : (payments.data ?? []).length === 0 ? (
            <CardBody>
              <p className="text-ink-subtle text-[0.8125rem]">
                {payments.isLoading ? 'Loading payments…' : 'No payments yet.'}
              </p>
            </CardBody>
          ) : (
            <ul className="divide-line divide-y">
              {(payments.data ?? []).map((payment) => (
                <li key={payment.id} className="flex items-center justify-between gap-3 px-5 py-3">
                  <div className="min-w-0">
                    <Link
                      to={adminAgencyDetailPath(payment.organization_id)}
                      className="block truncate text-[0.8125rem] font-medium hover:underline"
                    >
                      {payment.organization_name}
                    </Link>
                    <p className="text-ink-subtle truncate text-[0.75rem]">
                      {payment.plan_name ?? 'Plan'} · {shortDate(payment.created_at)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-[0.8125rem] tabular-nums" data-numeric="">
                      {formatMoney(payment.amount_minor, payment.currency, { locale: 'en' })}
                    </span>
                    <Badge tone={paymentTone(payment.status)}>
                      {PAYMENT_STATUS_LABEL[payment.status]}
                    </Badge>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  )
}
