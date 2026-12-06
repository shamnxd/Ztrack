import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useParams } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  Field,
  Input,
  PageHeader,
  Select,
  Skeleton,
  useToast,
} from '@/components/ui'
import { setAgencyPlan } from '@/features/platform/api'
import {
  usePlatformAgency,
  usePlatformPayments,
  usePlatformPlans,
} from '@/features/platform/queries'
import {
  ASSIGNABLE_STATUSES,
  PAYMENT_STATUS_LABEL,
  PROVIDER_LABEL,
  STATUS_LABEL,
  paymentTone,
  priceLabel,
  statusTone,
} from '@/features/subscription/domain'
import { formatDate } from '@/lib/datetime/format'
import { formatMoney } from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { PlatformAgencyDetailRow, SubscriptionStatus } from '@/types/database'

function shortDate(value: string | null): string {
  return value ? formatDate(new Date(value), { locale: 'en', timeZone: 'UTC' }) : '—'
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-0.5">
      <dt className="text-ink-subtle text-[0.75rem]">{label}</dt>
      <dd className="text-[0.875rem]">{children}</dd>
    </div>
  )
}

function ChangePlan({ agency }: { agency: PlatformAgencyDetailRow }) {
  const client = useQueryClient()
  const toast = useToast()
  const plans = usePlatformPlans()
  const [planId, setPlanId] = useState(agency.plan_id ?? '')
  const [status, setStatus] = useState<SubscriptionStatus>(
    agency.status && ASSIGNABLE_STATUSES.includes(agency.status) ? agency.status : 'active',
  )
  const [periodEndDate, setPeriodEndDate] = useState(
    agency.current_period_end ? agency.current_period_end.slice(0, 10) : '',
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmFree, setConfirmFree] = useState(false)

  const allPlans = plans.data ?? []
  const options = allPlans.filter((plan) => plan.is_active || plan.id === agency.plan_id)
  const hasActiveDefaultFree = allPlans.some((plan) => plan.is_default && plan.is_active)
  const isOnRazorpay = agency.provider === 'razorpay' || agency.pending_plan_name !== null

  const apply = async (
    nextPlan: string | null,
    nextStatus: SubscriptionStatus,
    nextPeriodEnd: string | null = null,
  ) => {
    setSaving(true)
    setError(null)
    try {
      await setAgencyPlan(agency.organization_id, nextPlan, nextStatus, nextPeriodEnd)
      await client.invalidateQueries({ queryKey: ['platform'] })
      toast.success('Plan updated')
      setConfirmFree(false)
    } catch (applyError) {
      setError(toErrorMessage(applyError))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader
        title="Change plan"
        description={
          isOnRazorpay
            ? 'Changing the plan cancels the agency’s Razorpay subscription at once. Razorpay stops charging it.'
            : 'Assign a plan the agency pays for outside Ztrack, or a free plan.'
        }
      />
      <CardBody className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Plan">
            <Select
              value={planId}
              options={options.map((plan) => ({
                value: plan.id,
                label: `${plan.name}${plan.is_active ? '' : ' (Hidden)'} · ${priceLabel(plan.amount_minor, plan.currency, plan.billing_interval, plan.interval_count)}`,
              }))}
              onChange={(event) => setPlanId(event.target.value)}
            />
          </Field>
          <Field label="Status">
            <Select
              value={status}
              options={ASSIGNABLE_STATUSES.map((value) => ({ value, label: STATUS_LABEL[value] }))}
              onChange={(event) => setStatus(event.target.value as SubscriptionStatus)}
            />
          </Field>
          <Field
            label="Period / access ends"
            hint="Optional; manual access expires after this date"
          >
            <Input
              type="date"
              value={periodEndDate}
              onChange={(event) => setPeriodEndDate(event.target.value)}
            />
          </Field>
        </div>
        {error ? <p className="text-critical-700 text-[0.8125rem]">{error}</p> : null}
        <div className="flex flex-wrap gap-2">
          <Button
            variant="primary"
            isLoading={saving && !confirmFree}
            disabled={planId === ''}
            onClick={() =>
              void apply(planId, status, periodEndDate ? `${periodEndDate}T23:59:59.000Z` : null)
            }
          >
            Save plan
          </Button>
          {hasActiveDefaultFree ? (
            <Button variant="secondary" onClick={() => setConfirmFree(true)}>
              Cancel and move to Free
            </Button>
          ) : agency.status !== 'canceled' ? (
            <Button
              variant="secondary"
              disabled={saving || !agency.plan_id}
              onClick={() => void apply(agency.plan_id, 'canceled', null)}
            >
              Cancel subscription
            </Button>
          ) : null}
        </div>
      </CardBody>
      <ConfirmDialog
        open={confirmFree}
        onOpenChange={setConfirmFree}
        title="Move this agency to Free?"
        description="Any Razorpay subscription is cancelled now, and the agency moves to the default free plan. Nothing in the agency is deleted."
        confirmLabel="Move to Free"
        isPending={saving}
        onConfirm={() => void apply(null, 'active')}
      />
    </Card>
  )
}

/** One agency's account and subscription. Its renters, contracts and vehicles stay hidden. */
export function AdminAgencyDetailPage() {
  const { organizationId = '' } = useParams<{ organizationId: string }>()
  const agency = usePlatformAgency(organizationId)
  const payments = usePlatformPayments({ organizationId, limit: 50 })

  const back = (
    <ButtonLink
      to={paths.adminAgencies}
      variant="ghost"
      size="sm"
      leadingIcon={<ArrowLeft aria-hidden="true" />}
    >
      Agencies
    </ButtonLink>
  )

  if (agency.isLoading) {
    return (
      <div className="flex flex-col gap-6">
        {back}
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-40 w-full" />
      </div>
    )
  }

  if (agency.isError || !agency.data) {
    return (
      <div className="flex flex-col gap-6">
        {back}
        <ErrorState error={agency.error} onRetry={() => void agency.refetch()} />
      </div>
    )
  }

  const row = agency.data

  return (
    <div className="flex flex-col gap-6">
      {back}
      <PageHeader
        title={row.name}
        description={`Signed up ${shortDate(row.signed_up_at)}`}
        actions={
          <Badge tone={statusTone(row.status)}>
            {row.status ? STATUS_LABEL[row.status] : 'No plan'}
          </Badge>
        }
      />

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Account" />
          <CardBody>
            <dl className="grid gap-4 sm:grid-cols-2">
              <Fact label="Owner">{row.owner_name || '—'}</Fact>
              <Fact label="Owner email">{row.owner_email ?? '—'}</Fact>
              <Fact label="Team members">{row.member_count}</Fact>
              <Fact label="Vehicles">{row.vehicle_count}</Fact>
            </dl>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Subscription" />
          <CardBody>
            <dl className="grid gap-4 sm:grid-cols-2">
              <Fact label="Plan">{row.plan_name ?? 'No plan'}</Fact>
              <Fact label="Price">
                {priceLabel(row.amount_minor, row.currency, row.billing_interval)}
              </Fact>
              <Fact label="Paid through">{row.provider ? PROVIDER_LABEL[row.provider] : '—'}</Fact>
              <Fact label={row.cancel_at_period_end ? 'Access ends' : 'Next charge'}>
                {shortDate(row.current_period_end)}
                {row.cancel_at_period_end ? ' (auto-renewal off)' : ''}
              </Fact>
              <Fact label="Razorpay subscription">
                <span className="font-mono text-[0.8125rem]">
                  {row.razorpay_subscription_id ?? '—'}
                </span>
              </Fact>
              {row.pending_plan_name ? (
                <Fact label="Awaiting payment for">{row.pending_plan_name}</Fact>
              ) : null}
            </dl>
          </CardBody>
        </Card>
      </div>

      <ChangePlan
        key={`${row.plan_id ?? ''}:${row.status ?? ''}:${row.current_period_end ?? ''}`}
        agency={row}
      />

      <Card>
        <CardHeader title="Payments" description="Razorpay charges for this agency." />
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
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] text-left text-[0.8125rem]">
              <thead className="text-ink-subtle text-[0.75rem]">
                <tr>
                  <th className="w-10 py-3 ps-5 pe-2 font-medium">#</th>
                  <th className="px-5 py-3 font-medium">Date</th>
                  <th className="px-5 py-3 font-medium">Plan</th>
                  <th className="px-5 py-3 font-medium">Amount</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium">Razorpay payment</th>
                </tr>
              </thead>
              <tbody>
                {(payments.data ?? []).map((payment, index) => (
                  <tr key={payment.id} className="border-line border-t">
                    <td className="text-ink-subtle py-3 ps-5 pe-2 tabular-nums" data-numeric="">
                      {index + 1}
                    </td>
                    <td className="px-5 py-3">
                      {shortDate(payment.paid_at ?? payment.created_at)}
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
                        <p className="text-ink-subtle mt-1 text-[0.75rem]">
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
