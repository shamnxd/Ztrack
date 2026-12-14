import { useQueryClient } from '@tanstack/react-query'
import type { TFunction } from 'i18next'
import { Check, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'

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
import {
  cancelSubscription,
  dismissPendingCheckout,
  subscribeToPlan,
  syncSubscriptionPayments,
  verifyPayment,
} from '@/features/subscription/api'
import { BillingCycleToggle } from '@/features/subscription/components/BillingCycleToggle'
import {
  PLAN_FEATURES,
  buildPlanFeatureBullets,
  disabledPlanFeatures,
  isPlanFeatureEnabled,
  normalizePlanCopy,
} from '@/features/subscription/features'
import {
  type BillingCycle,
  PAYMENT_STATUS_LABEL,
  STATUS_LABEL,
  formatCompactPlanMoney,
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
import { useOrganization, useWorkspace } from '@/features/workspace/workspace-context'
import { getAppName } from '@/lib/config/env'
import { formatDate } from '@/lib/datetime/format'
import { formatMoney } from '@/lib/money/money'
import { getActiveI18nLanguage, useAppTranslation } from '@/lib/i18n/i18n'
import { cn } from '@/lib/utils/cn'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { AgencyPlanOverviewRow, AgencyPlanRow } from '@/types/database'

function shortDate(value: string, locale = getActiveI18nLanguage()): string {
  return formatDate(new Date(value), { locale, timeZone: 'UTC' })
}

function isOverviewExpired(overview: AgencyPlanOverviewRow): boolean {
  if (
    overview.status === 'unpaid' ||
    overview.status === 'canceled' ||
    overview.status === 'incomplete_expired'
  ) {
    return true
  }
  const periodEndMs = overview.current_period_end ? Date.parse(overview.current_period_end) : NaN
  if (!Number.isNaN(periodEndMs) && periodEndMs < Date.now()) {
    if (overview.cancel_at_period_end || overview.provider === 'manual') return true
  }
  return false
}

function findDowngradeImpacts(
  overview: AgencyPlanOverviewRow,
  target: AgencyPlanRow,
  t: TFunction,
): { quotaWarnings: string[]; removedFeatures: string[] } {
  const quotaWarnings: string[] = []
  const limits = target.limits ?? {}
  if (typeof limits.max_vehicles === 'number' && overview.vehicle_count > limits.max_vehicles) {
    quotaWarnings.push(
      t('workspace.extra.workspaceOpsDeep.quotaVehiclesWarning', {
        count: overview.vehicle_count,
        plan: target.name,
        limit: limits.max_vehicles,
      }),
    )
  }
  if (
    typeof limits.max_team_members === 'number' &&
    overview.member_count > limits.max_team_members
  ) {
    quotaWarnings.push(
      t('workspace.extra.workspaceOpsDeep.quotaMembersWarning', {
        count: overview.member_count,
        plan: target.name,
        limit: limits.max_team_members,
      }),
    )
  }
  const driverCount = overview.driver_count ?? 0
  if (
    typeof limits.max_drivers === 'number' &&
    isPlanFeatureEnabled(limits, 'drivers') &&
    driverCount > limits.max_drivers
  ) {
    quotaWarnings.push(
      t('workspace.extra.workspaceOpsDeep.quotaDriversWarning', {
        count: driverCount,
        plan: target.name,
        limit: limits.max_drivers,
      }),
    )
  }
  const removedFeatures = PLAN_FEATURES.filter(
    (feature) =>
      isPlanFeatureEnabled(overview.limits, feature.key) &&
      !isPlanFeatureEnabled(limits, feature.key),
  ).map((feature) => feature.label)

  return { quotaWarnings, removedFeatures }
}

function CurrentPlan({
  overview,
  currentPlanRow,
  onCancelAutopay,
  cancelingAutopay,
  onDismissPending,
  dismissingPending,
}: {
  overview: AgencyPlanOverviewRow
  currentPlanRow?: AgencyPlanRow | undefined
  onCancelAutopay: () => void
  cancelingAutopay: boolean
  onDismissPending: () => void
  dismissingPending: boolean
}) {
  const { t, locale: activeLocale } = useAppTranslation()
  const isPaid = (overview.amount_minor ?? 0) > 0
  const isTrial = overview.status === 'trialing'
  const isPastDue = overview.status === 'past_due'
  const isExpired = isOverviewExpired(overview)
  const cancelAtPeriodEnd = Boolean(overview.cancel_at_period_end)
  const canCancelAutopay =
    overview.provider === 'razorpay' &&
    (overview.status === 'active' || overview.status === 'trialing') &&
    !cancelAtPeriodEnd
  const effectiveLimits = { ...currentPlanRow?.limits, ...overview.limits }
  const maxVehicles = effectiveLimits.max_vehicles
  const maxMembers = effectiveLimits.max_team_members
  const maxDrivers = effectiveLimits.max_drivers
  const driversEnabled = isPlanFeatureEnabled(effectiveLimits, 'drivers')
  const disabledFeatures = disabledPlanFeatures(effectiveLimits)

  return (
    <Card>
      <CardBody className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-ink-subtle text-[0.75rem]">
              {t('workspace.extra.workspaceOpsDeep.currentPlanLabel')}
            </p>
            <p className="text-[1.25rem] font-semibold">
              {overview.plan_name ?? t('workspace.extra.workspaceOpsDeep.noPlanLabel')}
            </p>
            <p className="text-ink-muted text-[0.8125rem]">
              {priceLabel(overview.amount_minor, overview.currency, overview.billing_interval)}
              {isPaid && overview.current_period_end
                ? isExpired
                  ? t('workspace.extra.workspaceOpsDeep.periodExpiredSuffix', {
                      date: shortDate(overview.current_period_end, activeLocale),
                    })
                  : cancelAtPeriodEnd
                    ? t('workspace.extra.workspaceOpsDeep.periodAccessEndsSuffix', {
                        date: shortDate(overview.current_period_end, activeLocale),
                      })
                    : isTrial
                      ? t('workspace.extra.workspaceOpsDeep.periodTrialEndsSuffix', {
                          date: shortDate(overview.current_period_end, activeLocale),
                        })
                      : overview.provider === 'manual'
                        ? t('workspace.extra.workspaceOpsDeep.periodExpiresSuffix', {
                            date: shortDate(overview.current_period_end, activeLocale),
                          })
                        : t('workspace.extra.workspaceOpsDeep.periodNextChargeSuffix', {
                            date: shortDate(overview.current_period_end, activeLocale),
                          })
                : ''}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canCancelAutopay ? (
              <Button
                size="sm"
                variant="ghost"
                isLoading={cancelingAutopay}
                onClick={onCancelAutopay}
              >
                {t('workspace.extra.workspaceOpsDeep.cancelAutoRenewalBtn')}
              </Button>
            ) : null}
            {overview.status ? (
              <Badge tone={isExpired ? 'critical' : statusTone(overview.status)}>
                {isExpired && overview.status === 'active'
                  ? t('workspace.extra.workspaceOpsDeep.expiredBadge')
                  : STATUS_LABEL[overview.status]}
              </Badge>
            ) : null}
          </div>
        </div>

        <div className="border-line grid gap-3 border-t pt-3 sm:grid-cols-3">
          <div className="text-[0.8125rem]">
            <span className="text-ink-subtle">
              {t('workspace.extra.workspaceOpsDeep.activeVehiclesLabel')}
            </span>
            <span className="font-medium tabular-nums">
              {overview.vehicle_count}
              {typeof maxVehicles === 'number'
                ? t('workspace.extra.workspaceOpsDeep.countOfMax', { max: maxVehicles })
                : t('workspace.extra.workspaceOpsDeep.unlimitedDotSuffix')}
            </span>
          </div>
          <div className="text-[0.8125rem]">
            <span className="text-ink-subtle">
              {t('workspace.extra.workspaceOpsDeep.teamMembersLabel')}
            </span>
            <span className="font-medium tabular-nums">
              {overview.member_count}
              {typeof maxMembers === 'number'
                ? t('workspace.extra.workspaceOpsDeep.countOfMax', { max: maxMembers })
                : t('workspace.extra.workspaceOpsDeep.unlimitedDotSuffix')}
            </span>
          </div>
          <div className="text-[0.8125rem]">
            <span className="text-ink-subtle">
              {t('workspace.extra.workspaceOpsDeep.activeDriversLabel')}
            </span>
            <span className="font-medium tabular-nums">
              {!driversEnabled
                ? t('workspace.extra.workspaceOpsDeep.notInPlanLabel')
                : `${overview.driver_count ?? 0}${
                    typeof maxDrivers === 'number'
                      ? t('workspace.extra.workspaceOpsDeep.countOfMax', { max: maxDrivers })
                      : t('workspace.extra.workspaceOpsDeep.unlimitedDotSuffix')
                  }`}
            </span>
          </div>
        </div>
        {disabledFeatures.length > 0 ? (
          <div className="border-line border-t pt-3 text-[0.75rem]">
            <span className="text-ink-subtle">
              {t('workspace.extra.workspaceOpsDeep.notIncludedInPlanLabel')}
            </span>
            <span className="text-ink-muted">
              {disabledFeatures.map((feature) => feature.label).join(' · ')}
            </span>
          </div>
        ) : null}
      </CardBody>
      {isExpired ? (
        <CardBody className="pt-0">
          <Alert
            tone="critical"
            title={t('workspace.extra.workspaceOpsDeep.subscriptionExpiredTitle')}
          >
            {t('workspace.extra.workspaceOpsDeep.subscriptionExpiredDesc')}
          </Alert>
        </CardBody>
      ) : cancelAtPeriodEnd ? (
        <CardBody className="pt-0">
          <Alert tone="info" title={t('workspace.extra.workspaceOpsDeep.autoRenewalOffTitle')}>
            {t('workspace.extra.workspaceOpsDeep.autoRenewalOffDesc', {
              date: overview.current_period_end
                ? shortDate(overview.current_period_end, activeLocale)
                : t('workspace.extra.workspaceOpsDeep.endOfBillingPeriodFallback'),
            })}
          </Alert>
        </CardBody>
      ) : isPastDue ? (
        <CardBody className="pt-0">
          <Alert
            tone="caution"
            title={t('workspace.extra.workspaceOpsDeep.lastPaymentFailedTitle')}
          >
            {t('workspace.extra.workspaceOpsDeep.lastPaymentFailedDesc')}
          </Alert>
        </CardBody>
      ) : null}
      {overview.pending_plan_name && !isExpired && !isTrial ? (
        <CardBody className="pt-0">
          <div className="border-line bg-surface-muted/40 flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2">
            <p className="text-ink-subtle text-[0.8125rem]">
              {t('workspace.extra.workspaceOpsDeep.waitingForPaymentMsg', {
                plan: overview.pending_plan_name,
              })}
            </p>
            <Button
              size="sm"
              variant="ghost"
              isLoading={dismissingPending}
              onClick={onDismissPending}
            >
              {t('workspace.extra.workspaceOpsDeep.dismissBtn')}
            </Button>
          </div>
        </CardBody>
      ) : null}
    </Card>
  )
}

function PlanCard({
  plan,
  trialUsed,
  allowRenewCurrent,
  busy,
  disabled,
  onChoose,
}: {
  plan: AgencyPlanRow
  trialUsed: boolean
  allowRenewCurrent: boolean
  busy: boolean
  disabled: boolean
  onChoose: () => void
}) {
  const { t } = useAppTranslation()
  const isFree = plan.amount_minor === 0
  const hasTrial = !isFree && !trialUsed && plan.trial_days > 0
  const perMonthMinor =
    plan.billing_interval === 'year' ? Math.round(plan.amount_minor / 12) : plan.amount_minor
  const displayFeatures = buildPlanFeatureBullets(plan.features, plan.limits)
  const excludedFeatures = disabledPlanFeatures(plan.limits)
  const showCurrentOnly = plan.is_current && !allowRenewCurrent

  return (
    <div
      className={cn(
        'bg-surface flex flex-col justify-between rounded-xl border p-5 sm:p-6',
        plan.is_current
          ? 'border-brand-500 ring-brand-500 ring-1'
          : plan.is_highlighted
            ? 'border-brand-700 shadow-raised ring-brand-700/15 ring-1'
            : 'border-line-strong',
      )}
    >
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-ink text-lg font-semibold">{plan.name}</h3>
          <div className="flex flex-wrap items-center gap-1.5">
            {plan.is_current ? (
              <Badge tone="brand">{t('workspace.extra.workspaceOpsDeep.currentBadge')}</Badge>
            ) : null}
            {hasTrial ? (
              <Badge tone="positive">
                {t('workspace.extra.workspaceOpsDeep.dayTrialBadge', { days: plan.trial_days })}
              </Badge>
            ) : null}
            {!plan.is_current && plan.badge_text ? (
              <Badge tone="info">{plan.badge_text}</Badge>
            ) : null}
          </div>
        </div>

        {plan.description ? (
          <p className="text-ink-muted mt-1.5 text-[0.8125rem] leading-5 font-light">
            {normalizePlanCopy(plan.description)}
          </p>
        ) : null}

        <div className="border-line-strong mt-4 border-y border-dashed py-3.5">
          <div className="flex items-baseline gap-1.5">
            <span
              className="text-ink text-3xl font-semibold tracking-tight tabular-nums"
              data-numeric=""
            >
              {formatCompactPlanMoney(perMonthMinor, plan.currency)}
            </span>
            <span className="text-ink-subtle text-xs sm:text-sm">
              {isFree
                ? t('workspace.extra.workspaceOpsDeep.foreverUnit')
                : t('workspace.extra.workspaceOpsDeep.perMonthUnit')}
            </span>
          </div>
          <p className="text-ink-subtle mt-1 text-[0.75rem]">
            {isFree
              ? t('workspace.extra.workspaceOpsDeep.noCreditCardRequired')
              : plan.billing_interval === 'year'
                ? t('workspace.extra.workspaceOpsDeep.billedYearlyPerAgency', {
                    amount: formatCompactPlanMoney(plan.amount_minor, plan.currency),
                  })
                : t('workspace.extra.workspaceOpsDeep.billedMonthlyPerAgency')}
            {hasTrial
              ? t('workspace.extra.workspaceOpsDeep.dayTrialIncludedSuffix', {
                  days: plan.trial_days,
                })
              : ''}
          </p>
        </div>

        {displayFeatures.length > 0 ? (
          <ul className="mt-4 space-y-2">
            {displayFeatures.map((feature) => (
              <li key={feature} className="flex items-start gap-2 text-[0.8125rem]">
                <Check className="text-brand-600 mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                <span className="text-ink">{feature}</span>
              </li>
            ))}
          </ul>
        ) : null}

        {excludedFeatures.length > 0 ? (
          <ul className="border-line mt-3 space-y-1.5 border-t pt-3">
            {excludedFeatures.map((feature) => (
              <li
                key={feature.key}
                className="text-ink-subtle flex items-start gap-2 text-[0.8125rem]"
              >
                <X className="text-ink-subtle mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                <span>{feature.label}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <div className="mt-5">
        {showCurrentOnly ? (
          <p className="text-ink-subtle flex items-center justify-center gap-1.5 py-2 text-[0.8125rem] font-medium">
            <Check className="size-4" aria-hidden="true" />{' '}
            {t('workspace.extra.workspaceOpsDeep.yourPlanLabel')}
          </p>
        ) : (
          <Button
            fullWidth
            className="rounded-full font-semibold"
            variant={plan.is_highlighted ? 'primary' : 'secondary'}
            isLoading={busy}
            disabled={disabled}
            onClick={onChoose}
          >
            {isFree
              ? t('workspace.extra.workspaceOpsDeep.selectPlanBtn')
              : plan.is_current && allowRenewCurrent
                ? t('workspace.extra.workspaceOpsDeep.renewPlanBtn')
                : hasTrial
                  ? t('workspace.extra.workspaceOpsDeep.startDayTrialBtn', {
                      days: plan.trial_days,
                    })
                  : t('workspace.extra.workspaceOpsDeep.buyPlanBtn')}
          </Button>
        )}
      </div>
    </div>
  )
}

/**
 * The agency's plan. Owner only: the route checks billing.manage, and the
 * database refuses everyone else.
 */
export function BillingPage() {
  const { t, locale: activeLocale } = useAppTranslation()
  const organization = useOrganization()
  const { refresh: refreshWorkspace } = useWorkspace()
  const client = useQueryClient()
  const toast = useToast()
  const overview = usePlanOverview(organization.id)
  const plans = useAvailablePlans(organization.id)
  const payments = usePaymentHistory(organization.id)
  const syncedMissingPaymentsRef = useRef<string | null>(null)
  const [busyPlan, setBusyPlan] = useState<string | null>(null)
  const [cancelingAutopay, setCancelingAutopay] = useState(false)
  const [dismissingPending, setDismissingPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmCancelAutopay, setConfirmCancelAutopay] = useState(false)
  const [confirmFree, setConfirmFree] = useState<AgencyPlanRow | null>(null)
  const [confirmDowngrade, setConfirmDowngrade] = useState<AgencyPlanRow | null>(null)
  const [billingCycleOverride, setBillingCycleOverride] = useState<BillingCycle | null>(null)

  const allPlans = useMemo(() => plans.data ?? [], [plans.data])
  const hasYearlyPlans = allPlans.some((p) => p.amount_minor > 0 && p.billing_interval === 'year')
  const hasMonthlyPlans = allPlans.some((p) => p.amount_minor > 0 && p.billing_interval === 'month')

  const billingCycle: BillingCycle = useMemo(() => {
    if (billingCycleOverride) return billingCycleOverride
    if ((overview.data?.amount_minor ?? 0) > 0) {
      return overview.data?.billing_interval === 'year' ? 'yearly' : 'monthly'
    }
    return hasYearlyPlans ? 'yearly' : 'monthly'
  }, [
    billingCycleOverride,
    overview.data?.amount_minor,
    overview.data?.billing_interval,
    hasYearlyPlans,
  ])

  const isYearly = billingCycle === 'yearly'

  const visiblePlans = useMemo(
    () =>
      allPlans.filter((plan) => {
        if (plan.amount_minor === 0) return true
        return isYearly ? plan.billing_interval === 'year' : plan.billing_interval === 'month'
      }),
    [allPlans, isYearly],
  )

  const refresh = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: subscriptionKeys.all(organization.id) }),
      refreshWorkspace(),
    ])
  }

  useEffect(() => {
    const data = overview.data
    if (!data || data.provider !== 'razorpay' || !payments.isSuccess) return
    if (syncedMissingPaymentsRef.current === organization.id) return

    const paymentCount = payments.data.length
    const periodEndMs = data.current_period_end ? Date.parse(data.current_period_end) : NaN
    const isOverdueTrialOrActive =
      (data.status === 'trialing' || data.status === 'active') &&
      !Number.isNaN(periodEndMs) &&
      periodEndMs < Date.now()
    const shouldReconcile =
      paymentCount === 0 ||
      Boolean(data.pending_razorpay_subscription_id) ||
      data.status === 'past_due' ||
      isOverdueTrialOrActive

    if (!shouldReconcile) return

    syncedMissingPaymentsRef.current = organization.id
    void syncSubscriptionPayments(organization.id)
      .then((res) => {
        if (res.synced > 0 || res.updated) {
          return Promise.all([
            client.invalidateQueries({ queryKey: subscriptionKeys.all(organization.id) }),
            refreshWorkspace(),
          ])
        }
        return undefined
      })
      .catch(() => {})
  }, [client, organization.id, overview.data, payments.data, payments.isSuccess, refreshWorkspace])

  const choose = async (plan: AgencyPlanRow) => {
    setBusyPlan(plan.id)
    setError(null)
    try {
      const result = await subscribeToPlan(organization.id, plan.id)
      if (result.state === 'switched') {
        toast.success(t('workspace.extra.workspaceOpsDeep.youAreOnPlanToast', { plan: plan.name }))
        return
      }

      const outcome = await openRazorpayCheckout({
        keyId: result.keyId,
        subscriptionId: result.subscriptionId,
        businessName: overview.data?.company_name || getAppName(),
        planName: result.planName,
        prefill: result.prefill,
      })
      if (outcome.kind === 'dismissed') {
        await dismissPendingCheckout(organization.id).catch(() => {})
        return
      }
      if (outcome.kind === 'failed') {
        setError(outcome.message)
        return
      }

      try {
        await verifyPayment({
          organizationId: organization.id,
          paymentId: outcome.response.razorpay_payment_id,
          subscriptionId: outcome.response.razorpay_subscription_id,
          signature: outcome.response.razorpay_signature,
        })
      } catch (verifyError) {
        const rawMessage = verifyError instanceof Error ? verifyError.message : ''
        const message = `${rawMessage} ${toErrorMessage(verifyError)}`
        if (!/already been verified/i.test(message)) {
          throw verifyError
        }
      }
      toast.success(
        t('workspace.extra.workspaceOpsDeep.paymentReceivedOnPlanToast', { plan: plan.name }),
      )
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
      toast.success(
        t('workspace.extra.workspaceOpsDeep.youAreOnPlanToast', { plan: confirmFree.name }),
      )
    } catch (freeError) {
      setError(toErrorMessage(freeError))
    } finally {
      setBusyPlan(null)
      setConfirmFree(null)
      await refresh()
    }
  }

  const cancelAutopay = async () => {
    setCancelingAutopay(true)
    setError(null)
    try {
      const result = await cancelSubscription(organization.id)
      toast.success(
        result.state === 'cancel_scheduled'
          ? t('workspace.extra.workspaceOpsDeep.autoRenewalOffToast')
          : t('workspace.extra.workspaceOpsDeep.subscriptionCancelledToast'),
      )
      setConfirmCancelAutopay(false)
    } catch (cancelError) {
      setError(toErrorMessage(cancelError))
    } finally {
      setCancelingAutopay(false)
      await refresh()
    }
  }

  const dismissPending = async () => {
    setDismissingPending(true)
    setError(null)
    try {
      await dismissPendingCheckout(organization.id)
      toast.success(t('workspace.extra.workspaceOpsDeep.pendingCheckoutDismissedToast'))
    } catch (dismissError) {
      setError(toErrorMessage(dismissError))
    } finally {
      setDismissingPending(false)
      await refresh()
    }
  }

  const isPaidNow = (overview.data?.amount_minor ?? 0) > 0
  const trialUsed = Boolean(overview.data?.trial_used)
  const overviewExpired = overview.data ? isOverviewExpired(overview.data) : false
  const allowRenewCurrent = overviewExpired || Boolean(overview.data?.cancel_at_period_end)

  const handleChoosePlan = (plan: AgencyPlanRow) => {
    if (plan.amount_minor === 0 && isPaidNow) {
      setConfirmFree(plan)
      return
    }
    if (overview.data) {
      const impacts = findDowngradeImpacts(overview.data, plan, t)
      if (impacts.quotaWarnings.length > 0 || impacts.removedFeatures.length > 0) {
        setConfirmDowngrade(plan)
        return
      }
    }
    void choose(plan)
  }

  const freeImpacts =
    confirmFree && overview.data ? findDowngradeImpacts(overview.data, confirmFree, t) : null
  const downgradeImpacts =
    confirmDowngrade && overview.data
      ? findDowngradeImpacts(overview.data, confirmDowngrade, t)
      : null

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('workspace.pages.billingTitle')}
        description={t('workspace.pages.billingDesc')}
      />

      {overview.isLoading ? (
        <Skeleton className="h-28 w-full" />
      ) : overview.isError ? (
        <ErrorState error={overview.error} onRetry={() => void overview.refetch()} />
      ) : overview.data ? (
        <CurrentPlan
          overview={overview.data}
          currentPlanRow={allPlans.find((p) => p.is_current || p.id === overview.data.plan_id)}
          onCancelAutopay={() => setConfirmCancelAutopay(true)}
          cancelingAutopay={cancelingAutopay}
          onDismissPending={() => void dismissPending()}
          dismissingPending={dismissingPending}
        />
      ) : null}

      {error ? (
        <Alert tone="critical" title={t('workspace.extra.workspaceOpsDeep.billingErrorTitle')}>
          {error}
        </Alert>
      ) : null}

      <section className="space-y-5">
        <div className="space-y-3">
          <h2 className="text-[0.9375rem] font-semibold">
            {t('workspace.extra.workspaceOpsDeep.plansSectionTitle')}
          </h2>
          {hasMonthlyPlans || hasYearlyPlans ? (
            <div className="flex justify-center">
              <BillingCycleToggle value={billingCycle} onChange={setBillingCycleOverride} />
            </div>
          ) : null}
        </div>
        {plans.isLoading ? (
          <div className="grid gap-5 md:grid-cols-3">
            <Skeleton className="h-64" />
            <Skeleton className="h-64" />
            <Skeleton className="h-64" />
          </div>
        ) : plans.isError ? (
          <ErrorState error={plans.error} onRetry={() => void plans.refetch()} />
        ) : visiblePlans.length === 0 ? (
          <p className="text-ink-muted py-6 text-center text-sm">
            {t('workspace.extra.workspaceOpsDeep.noCyclePlansPublished', {
              cycle: isYearly
                ? t('workspace.extra.workspaceOpsDeep.annualWord')
                : t('workspace.extra.workspaceOpsDeep.monthlyWord'),
            })}
          </p>
        ) : (
          <div
            className={cn(
              'grid gap-5',
              visiblePlans.length === 1
                ? 'mx-auto max-w-md'
                : visiblePlans.length === 2
                  ? 'mx-auto max-w-3xl md:grid-cols-2'
                  : 'md:grid-cols-2 lg:grid-cols-3',
            )}
          >
            {visiblePlans.map((plan) => (
              <PlanCard
                key={plan.id}
                plan={plan}
                trialUsed={trialUsed}
                allowRenewCurrent={allowRenewCurrent}
                busy={busyPlan === plan.id}
                disabled={busyPlan !== null}
                onChoose={() => handleChoosePlan(plan)}
              />
            ))}
          </div>
        )}
      </section>

      <Card>
        <CardHeader title={t('workspace.extra.peopleAndSettingsUi.paymentHistory')} />
        {payments.isError ? (
          <CardBody>
            <ErrorState error={payments.error} onRetry={() => void payments.refetch()} />
          </CardBody>
        ) : (payments.data ?? []).length === 0 ? (
          <CardBody>
            <p className="text-ink-subtle text-[0.8125rem]">
              {payments.isLoading
                ? t('workspace.extra.workspaceOpsDeep.loadingPaymentsMsg')
                : t('workspace.extra.workspaceOpsDeep.noPaymentsYetMsg')}
            </p>
          </CardBody>
        ) : (
          <ul className="divide-line divide-y">
            {(payments.data ?? []).map((payment) => (
              <li key={payment.id} className="flex items-center justify-between gap-3 px-5 py-3">
                <div className="min-w-0">
                  <p className="text-[0.8125rem] font-medium">
                    {payment.plan_name ?? t('workspace.extra.workspaceOpsDeep.planFallbackLabel')}
                  </p>
                  <p className="text-ink-subtle text-[0.75rem]">
                    {shortDate(payment.paid_at ?? payment.created_at, activeLocale)}
                    {payment.failure_reason ? ` · ${payment.failure_reason}` : ''}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <span className="text-[0.8125rem] tabular-nums" data-numeric="">
                    {formatMoney(payment.amount_minor, payment.currency, { locale: activeLocale })}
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
          {t('workspace.extra.workspaceOpsDeep.billingQuestionsPrompt')}
          <a className="underline" href={`mailto:${overview.data.support_email}`}>
            {overview.data.support_email}
          </a>
          .
        </p>
      ) : null}

      <ConfirmDialog
        open={confirmCancelAutopay}
        onOpenChange={setConfirmCancelAutopay}
        title={
          overview.data?.status === 'trialing'
            ? t('workspace.extra.workspaceOpsDeep.cancelFreeTrialTitle')
            : t('workspace.extra.workspaceOpsDeep.cancelAutoRenewalTitle')
        }
        description={
          overview.data?.status === 'trialing'
            ? t('workspace.extra.workspaceOpsDeep.cancelTrialDesc')
            : overview.data?.current_period_end
              ? t('workspace.extra.workspaceOpsDeep.cancelAutopayDateDesc', {
                  date: shortDate(overview.data.current_period_end, activeLocale),
                })
              : t('workspace.extra.workspaceOpsDeep.cancelAutopayPeriodEndDesc')
        }
        confirmLabel={
          overview.data?.status === 'trialing'
            ? t('workspace.extra.workspaceOpsDeep.cancelFreeTrialConfirmBtn')
            : t('workspace.extra.workspaceOpsDeep.cancelAutoRenewalBtn')
        }
        tone="danger"
        isPending={cancelingAutopay}
        onConfirm={() => void cancelAutopay()}
      />

      <ConfirmDialog
        open={confirmFree !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmFree(null)
        }}
        title={t('workspace.extra.workspaceOpsDeep.moveToPlanTitle', {
          plan: confirmFree?.name ?? t('workspace.extra.workspaceOpsDeep.freeFallbackName'),
        })}
        description={[
          t('workspace.extra.workspaceOpsDeep.moveToFreeDesc'),
          ...(freeImpacts?.quotaWarnings ?? []),
          ...(freeImpacts && freeImpacts.removedFeatures.length > 0
            ? [
                t('workspace.extra.workspaceOpsDeep.removesAccessToList', {
                  features: freeImpacts.removedFeatures.join(', '),
                }),
              ]
            : []),
        ].join(' ')}
        confirmLabel={t('workspace.extra.workspaceOpsDeep.moveToPlanConfirmBtn', {
          plan: confirmFree?.name ?? t('workspace.extra.workspaceOpsDeep.freeFallbackName'),
        })}
        isPending={busyPlan !== null}
        onConfirm={() => void leaveForFree()}
      />

      <ConfirmDialog
        open={confirmDowngrade !== null}
        onOpenChange={(open) => {
          if (!open) setConfirmDowngrade(null)
        }}
        title={t('workspace.extra.workspaceOpsDeep.switchToPlanTitle', {
          plan:
            confirmDowngrade?.name ?? t('workspace.extra.workspaceOpsDeep.thisPlanFallbackName'),
        })}
        description={[
          ...(downgradeImpacts?.quotaWarnings ?? []),
          ...(downgradeImpacts && downgradeImpacts.removedFeatures.length > 0
            ? [
                t('workspace.extra.workspaceOpsDeep.removesAccessToList', {
                  features: downgradeImpacts.removedFeatures.join(', '),
                }),
              ]
            : []),
          t('workspace.extra.workspaceOpsDeep.nothingDeletedFromAccount'),
        ].join(' ')}
        confirmLabel={t('workspace.extra.workspaceOpsDeep.continueToPaymentBtn')}
        isPending={busyPlan !== null}
        onConfirm={() => {
          const target = confirmDowngrade
          setConfirmDowngrade(null)
          if (target) void choose(target)
        }}
      />
    </div>
  )
}
