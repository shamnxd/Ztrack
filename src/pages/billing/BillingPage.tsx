import { useQueryClient } from '@tanstack/react-query'
import { Check } from 'lucide-react'
import { useState } from 'react'

import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  PageHeader,
  Skeleton,
  useToast,
} from '@/components/ui'
import { subscribeToPlan, verifyPayment } from '@/features/subscription/api'
import {
  buildPlanFeatureBullets,
  disabledPlanFeatures,
  isPlanFeatureEnabled,
} from '@/features/subscription/features'
import {
  PAYMENT_STATUS_LABEL,
  STATUS_LABEL,
  paymentTone,
  priceLabel,
  statusTone,
} from '@/features/subscription/domain'
import {
  subscriptionKeys,
  useAvailablePlans,
  usePaymentHistory,
  usePlanOverview,
} from '@/features/subscription/queries'
import { openRazorpayCheckout } from '@/features/subscription/razorpay-checkout'
import { useOrganization } from '@/features/workspace/workspace-context'
import { getAppName } from '@/lib/config/env'
import { formatDate } from '@/lib/datetime/format'
import { formatMoney } from '@/lib/money/money'
import { cn } from '@/lib/utils/cn'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { AgencyPlanOverviewRow, AgencyPlanRow } from '@/types/database'

function shortDate(value: string): string {
  return formatDate(new Date(value), { locale: 'en', timeZone: 'UTC' })
}

function CurrentPlan({ overview }: { overview: AgencyPlanOverviewRow }) {
  const isPaid = (overview.amount_minor ?? 0) > 0
  const isTrial = overview.status === 'trialing'
  const attention = overview.status === 'past_due' || overview.status === 'unpaid'
  const maxVehicles = overview.limits?.max_vehicles
  const maxMembers = overview.limits?.max_team_members
  const maxDrivers = overview.limits?.max_drivers
  const driversEnabled = isPlanFeatureEnabled(overview.limits, 'drivers')
  const disabledFeatures = disabledPlanFeatures(overview.limits)

  return (
    <Card>
      <CardBody className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-ink-subtle text-[0.75rem]">Current plan</p>
            <p className="text-[1.25rem] font-semibold">{overview.plan_name ?? 'No plan'}</p>
            <p className="text-ink-muted text-[0.8125rem]">
              {priceLabel(overview.amount_minor, overview.currency, overview.billing_interval)}
              {isPaid && overview.current_period_end
                ? isTrial
                  ? ` · trial ends ${shortDate(overview.current_period_end)}`
                  : ` · next charge ${shortDate(overview.current_period_end)}`
                : ''}
            </p>
          </div>
          {overview.status ? (
            <Badge tone={statusTone(overview.status)}>{STATUS_LABEL[overview.status]}</Badge>
          ) : null}
        </div>

        <div className="border-line grid gap-3 border-t pt-3 sm:grid-cols-3">
          <div className="text-[0.8125rem]">
            <span className="text-ink-subtle">Active vehicles: </span>
            <span className="font-medium tabular-nums">
              {overview.vehicle_count}
              {typeof maxVehicles === 'number' ? ` / ${maxVehicles}` : ' · Unlimited'}
            </span>
          </div>
          <div className="text-[0.8125rem]">
            <span className="text-ink-subtle">Team members: </span>
            <span className="font-medium tabular-nums">
              {overview.member_count}
              {typeof maxMembers === 'number' ? ` / ${maxMembers}` : ' · Unlimited'}
            </span>
          </div>
          <div className="text-[0.8125rem]">
            <span className="text-ink-subtle">Active drivers: </span>
            <span className="font-medium tabular-nums">
              {!driversEnabled
                ? 'Not in plan'
                : `${overview.driver_count ?? 0}${
                    typeof maxDrivers === 'number' ? ` / ${maxDrivers}` : ' · Unlimited'
                  }`}
            </span>
          </div>
        </div>
        {disabledFeatures.length > 0 ? (
          <div className="border-line border-t pt-3 text-[0.75rem]">
            <span className="text-ink-subtle">Not included in this plan: </span>
            <span className="text-ink-muted">
              {disabledFeatures.map((feature) => feature.label).join(' · ')}
            </span>
          </div>
        ) : null}
      </CardBody>
      {attention ? (
        <CardBody className="pt-0">
          <Alert tone="caution" title="The last payment did not go through">
            Razorpay will try again. Check the card or UPI mandate you used, or choose the plan
            again to pay with another method. Everything keeps working in the meantime.
          </Alert>
        </CardBody>
      ) : null}
      {overview.pending_plan_name ? (
        <CardBody className="pt-0">
          <p className="text-ink-subtle text-[0.8125rem]">
            Waiting for payment for {overview.pending_plan_name}. If you closed the payment window,
            choose the plan again.
          </p>
        </CardBody>
      ) : null}
    </Card>
  )
}

function PlanCard({
  plan,
  busy,
  disabled,
  onChoose,
}: {
  plan: AgencyPlanRow
  busy: boolean
  disabled: boolean
  onChoose: () => void
}) {
  const isFree = plan.amount_minor === 0
  const hasTrial = !isFree && plan.trial_days > 0
  const displayFeatures = buildPlanFeatureBullets(plan.features, plan.limits)
  const excludedFeatures = disabledPlanFeatures(plan.limits)

  return (
    <Card
      className={cn(
        'flex flex-col',
        plan.is_current
          ? 'border-brand-500 ring-brand-500 ring-1'
          : plan.is_highlighted && 'border-brand-700/60',
      )}
    >
      <CardBody className="flex flex-1 flex-col gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-[0.9375rem] font-semibold">
            <span>{plan.name}</span>
            {plan.is_current ? <Badge tone="brand">Current</Badge> : null}
            {!plan.is_current && plan.badge_text ? (
              <Badge tone="info">{plan.badge_text}</Badge>
            ) : null}
            {hasTrial ? <Badge tone="positive">{plan.trial_days}-day trial</Badge> : null}
          </div>
          <p className="text-[1.5rem] font-semibold tabular-nums" data-numeric="">
            {isFree ? 'Free' : formatMoney(plan.amount_minor, plan.currency, { locale: 'en' })}
            {isFree ? null : (
              <span className="text-ink-subtle ms-1 text-[0.8125rem] font-normal">
                / {plan.billing_interval}
              </span>
            )}
          </p>
          {plan.description ? (
            <p className="text-ink-muted text-[0.8125rem]">{plan.description}</p>
          ) : null}
          {displayFeatures.length > 0 ? (
            <ul className="border-line space-y-1.5 border-t pt-3">
              {displayFeatures.map((feature) => (
                <li key={feature} className="text-ink-muted flex items-start gap-2 text-[0.75rem]">
                  <Check className="text-brand-600 mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                  <span>{feature}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {excludedFeatures.length > 0 ? (
            <p className="text-ink-subtle text-[0.75rem]">
              Excludes: {excludedFeatures.map((feature) => feature.label).join(', ')}
            </p>
          ) : null}
        </div>
        <div className="mt-auto">
          {plan.is_current ? (
            <p className="text-ink-subtle flex items-center gap-1.5 text-[0.8125rem]">
              <Check className="size-4" aria-hidden="true" /> Your plan
            </p>
          ) : (
            <Button
              fullWidth
              variant={isFree ? 'secondary' : 'primary'}
              isLoading={busy}
              disabled={disabled}
              onClick={onChoose}
            >
              {isFree ? 'Select' : hasTrial ? `Start ${plan.trial_days}-day trial` : 'Buy'}
            </Button>
          )}
        </div>
      </CardBody>
    </Card>
  )
}

/**
 * The agency's plan. Owner only: the route checks billing.manage, and the
 * database refuses everyone else.
 */
export function BillingPage() {
  const organization = useOrganization()
  const client = useQueryClient()
  const toast = useToast()
  const overview = usePlanOverview(organization.id)
  const plans = useAvailablePlans(organization.id)
  const payments = usePaymentHistory(organization.id)
  const [busyPlan, setBusyPlan] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirmFree, setConfirmFree] = useState<AgencyPlanRow | null>(null)

  const refresh = () =>
    client.invalidateQueries({ queryKey: subscriptionKeys.all(organization.id) })

  const choose = async (plan: AgencyPlanRow) => {
    setBusyPlan(plan.id)
    setError(null)
    try {
      const result = await subscribeToPlan(organization.id, plan.id)
      if (result.state === 'switched') {
        toast.success(`You are on ${plan.name}`)
        return
      }

      const outcome = await openRazorpayCheckout({
        keyId: result.keyId,
        subscriptionId: result.subscriptionId,
        businessName: overview.data?.company_name || getAppName(),
        planName: result.planName,
        prefill: result.prefill,
      })
      if (outcome.kind === 'dismissed') return
      if (outcome.kind === 'failed') {
        setError(outcome.message)
        return
      }

      await verifyPayment({
        organizationId: organization.id,
        paymentId: outcome.response.razorpay_payment_id,
        subscriptionId: outcome.response.razorpay_subscription_id,
        signature: outcome.response.razorpay_signature,
      })
      toast.success(`Payment received. You are on ${plan.name}.`)
    } catch (chooseError) {
      setError(toErrorMessage(chooseError))
    } finally {
      setBusyPlan(null)
      setConfirmFree(null)
      await refresh()
    }
  }

  const leaveForFree = async () => {
    if (!confirmFree) return
    setBusyPlan(confirmFree.id)
    setError(null)
    try {
      await subscribeToPlan(organization.id, confirmFree.id)
      toast.success(`You are on ${confirmFree.name}`)
    } catch (freeError) {
      setError(toErrorMessage(freeError))
    } finally {
      setBusyPlan(null)
      setConfirmFree(null)
      await refresh()
    }
  }

  const isPaidNow = (overview.data?.amount_minor ?? 0) > 0

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Billing" description="Your Ztrack plan and payments." />

      {overview.isLoading ? (
        <Skeleton className="h-28 w-full" />
      ) : overview.isError ? (
        <ErrorState error={overview.error} onRetry={() => void overview.refetch()} />
      ) : overview.data ? (
        <CurrentPlan overview={overview.data} />
      ) : null}

      {error ? (
        <Alert tone="critical" title="That did not work">
          {error}
        </Alert>
      ) : null}

      <section className="space-y-3">
        <h2 className="text-[0.9375rem] font-semibold">Plans</h2>
        {plans.isLoading ? (
          <div className="grid gap-4 md:grid-cols-3">
            <Skeleton className="h-44" />
            <Skeleton className="h-44" />
            <Skeleton className="h-44" />
          </div>
        ) : plans.isError ? (
          <ErrorState error={plans.error} onRetry={() => void plans.refetch()} />
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {(plans.data ?? []).map((plan) => (
              <PlanCard
                key={plan.id}
                plan={plan}
                busy={busyPlan === plan.id}
                disabled={busyPlan !== null}
                onChoose={() => {
                  if (plan.amount_minor === 0 && isPaidNow) setConfirmFree(plan)
                  else void choose(plan)
                }}
              />
            ))}
          </div>
        )}
      </section>

      <Card>
        <CardHeader title="Payment history" />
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
                  <p className="text-[0.8125rem] font-medium">{payment.plan_name ?? 'Plan'}</p>
                  <p className="text-ink-subtle text-[0.75rem]">
                    {shortDate(payment.paid_at ?? payment.created_at)}
                    {payment.failure_reason ? ` · ${payment.failure_reason}` : ''}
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

      {overview.data?.support_email ? (
        <p className="text-ink-subtle text-[0.8125rem]">
          Questions about billing? Write to{' '}
          <a className="underline" href={`mailto:${overview.data.support_email}`}>
            {overview.data.support_email}
          </a>
          .
        </p>
      ) : null}

      <ConfirmDialog
        open={confirmFree !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmFree(null)
        }}
        title={`Move to ${confirmFree?.name ?? 'Free'}?`}
        description="Your paid subscription is cancelled now and Razorpay stops charging you. Nothing in your agency is deleted."
        confirmLabel={`Move to ${confirmFree?.name ?? 'Free'}`}
        isPending={busyPlan !== null}
        onConfirm={() => void leaveForFree()}
      />
    </div>
  )
}
