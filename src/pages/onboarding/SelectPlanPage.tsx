import '@fontsource-variable/geist'
import '@fontsource-variable/urbanist'
import { useQueryClient } from '@tanstack/react-query'
import { Check, ShieldCheck } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { Wordmark } from '@/components/brand/Wordmark'
import { ErrorState } from '@/components/feedback/ErrorState'
import { Alert, Badge, Button, Skeleton, useToast } from '@/components/ui'
import { useAuth } from '@/features/auth/auth-context'
import { selectFreePlan, subscribeToPlan, verifyPayment } from '@/features/subscription/api'
import { buildPlanFeatureBullets, disabledPlanFeatures } from '@/features/subscription/features'
import { clearPreferredPlan, readPreferredPlan } from '@/features/subscription/preferred-plan'
import { subscriptionKeys, useAvailablePlans } from '@/features/subscription/queries'
import { openRazorpayCheckout } from '@/features/subscription/razorpay-checkout'
import { useOrganization, useWorkspace } from '@/features/workspace/workspace-context'
import { PRODUCT_BRAND } from '@/lib/config/brand'
import { getAppName } from '@/lib/config/env'
import { formatMoney } from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import { useForceLightTheme } from '@/lib/theme/theme'
import { cn } from '@/lib/utils/cn'
import { LandingRail } from '@/pages/marketing/components/LandingFrame'
import type { AgencyPlanRow } from '@/types/database'

function formatPlanPrice(amountMinor: number, currency: string): string {
  return formatMoney(amountMinor, currency, { locale: 'en' }).replace(/\.00$/, '')
}

function buildPlanFeatures(plan: AgencyPlanRow): string[] {
  return buildPlanFeatureBullets(plan.features, plan.limits)
}

/**
 * Mandatory step 3 of sign-up: the agency owner must explicitly choose and
 * confirm a subscription plan before entering the workspace.
 */
export function SelectPlanPage() {
  useForceLightTheme()

  const navigate = useNavigate()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { signOut } = useAuth()
  const organization = useOrganization()
  const { refresh } = useWorkspace()

  const plansQuery = useAvailablePlans(organization.id)
  const [preferredPlanId] = useState(() => readPreferredPlan())
  const [explicitPlanId, setExplicitPlanId] = useState<string | null>(null)
  const [billingCycleOverride, setBillingCycleOverride] = useState<'monthly' | 'yearly' | null>(
    null,
  )
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const plans = useMemo(() => plansQuery.data ?? [], [plansQuery.data])

  const hasYearlyPaid = plans.some((p) => p.amount_minor > 0 && p.billing_interval === 'year')
  const hasMonthlyPaid = plans.some((p) => p.amount_minor > 0 && p.billing_interval === 'month')

  const preferredPlan = useMemo(
    () => (preferredPlanId ? (plans.find((p) => p.id === preferredPlanId) ?? null) : null),
    [plans, preferredPlanId],
  )

  const billingCycle: 'monthly' | 'yearly' = useMemo(() => {
    if (billingCycleOverride) return billingCycleOverride
    if (preferredPlan && preferredPlan.amount_minor > 0) {
      return preferredPlan.billing_interval === 'year' ? 'yearly' : 'monthly'
    }
    return hasYearlyPaid ? 'yearly' : 'monthly'
  }, [billingCycleOverride, preferredPlan, hasYearlyPaid])

  const isYearly = billingCycle === 'yearly'

  const visiblePlans = useMemo(
    () =>
      plans.filter((plan) => {
        if (plan.amount_minor === 0) return true
        return isYearly ? plan.billing_interval === 'year' : plan.billing_interval === 'month'
      }),
    [plans, isYearly],
  )

  const selectedPlanId = explicitPlanId ?? preferredPlan?.id ?? null
  const selectedPlan = useMemo(
    () => visiblePlans.find((p) => p.id === selectedPlanId) ?? null,
    [visiblePlans, selectedPlanId],
  )

  const handleComplete = async () => {
    if (!selectedPlan) return
    setIsSubmitting(true)
    setError(null)

    try {
      if (selectedPlan.amount_minor === 0) {
        await selectFreePlan(organization.id, selectedPlan.id)
      } else {
        const result = await subscribeToPlan(organization.id, selectedPlan.id)
        if (result.state === 'checkout') {
          const outcome = await openRazorpayCheckout({
            keyId: result.keyId,
            subscriptionId: result.subscriptionId,
            businessName: getAppName(),
            planName: result.planName,
            prefill: result.prefill,
          })

          if (outcome.kind === 'dismissed') {
            setError('Payment was cancelled. Complete checkout or select another plan to continue.')
            return
          }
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
        }
      }

      clearPreferredPlan()
      await queryClient.invalidateQueries({ queryKey: subscriptionKeys.all(organization.id) })
      await refresh()
      toast.success(`Welcome to ${selectedPlan.name}`, 'Your agency workspace is ready.')
      void navigate(paths.overview, { replace: true })
    } catch (cause) {
      setError(toErrorMessage(cause))
    } finally {
      setIsSubmitting(false)
    }
  }

  const ctaLabel = !selectedPlan
    ? 'Select a plan to continue'
    : selectedPlan.amount_minor === 0
      ? `Complete sign-up with ${selectedPlan.name}`
      : selectedPlan.trial_days > 0
        ? `Start ${selectedPlan.trial_days}-day trial & complete sign-up`
        : `Pay & complete sign-up (${selectedPlan.name})`

  return (
    <div className="marketing-landing flex min-h-dvh flex-col bg-white">
      <header className="border-line-strong border-b border-dashed bg-white">
        <LandingRail className="flex items-center justify-between gap-4 px-4 py-4 sm:px-8">
          <Wordmark size="lg" />
          <button
            type="button"
            onClick={() => void signOut()}
            className="text-ink-muted hover:text-ink text-xs font-medium transition-colors"
          >
            Sign out
          </button>
        </LandingRail>
      </header>

      <main className="flex flex-1 flex-col">
        <LandingRail
          fillHeight
          className="flex flex-col justify-between px-4 py-8 sm:px-8 sm:py-12"
        >
          <div className="mx-auto w-full max-w-[1120px] flex-1">
            <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
              <div>
                <p className="text-brand-700 text-[0.75rem] font-semibold tracking-[0.08em] uppercase">
                  Step 3 of 3 · Required
                </p>
                <h1 className="text-ink mt-1.5 text-[1.75rem] leading-tight font-semibold tracking-tight sm:text-[2.25rem]">
                  Choose a plan for {organization.name}
                </h1>
                <p className="text-ink-muted mt-2 max-w-[600px] text-sm/6 font-light">
                  Select a subscription plan to complete your sign-up and unlock your agency
                  workspace. You can upgrade or change plans anytime in Billing.
                </p>
              </div>

              {hasMonthlyPaid || hasYearlyPaid ? (
                <div
                  role="group"
                  aria-label="Billing interval"
                  className="border-line-strong bg-surface inline-flex shrink-0 items-center gap-1 rounded-full border p-1"
                >
                  <button
                    type="button"
                    onClick={() => setBillingCycleOverride('monthly')}
                    aria-pressed={!isYearly}
                    className={cn(
                      'rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors',
                      !isYearly ? 'bg-brand-700 text-ink-inverse' : 'text-ink-muted hover:text-ink',
                    )}
                  >
                    Monthly
                  </button>
                  <button
                    type="button"
                    onClick={() => setBillingCycleOverride('yearly')}
                    aria-pressed={isYearly}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors',
                      isYearly ? 'bg-brand-700 text-ink-inverse' : 'text-ink-muted hover:text-ink',
                    )}
                  >
                    <span>Annual</span>
                    <span
                      className={cn(
                        'rounded-full px-2 py-0.5 text-[0.625rem] font-semibold',
                        isYearly ? 'bg-white/20 text-white' : 'bg-brand-50 text-brand-700',
                      )}
                    >
                      Save 20%
                    </span>
                  </button>
                </div>
              ) : null}
            </div>

            {error ? (
              <div className="mt-5">
                <Alert tone="critical">{error}</Alert>
              </div>
            ) : null}

            <div className="mt-7">
              {plansQuery.isPending ? (
                <div className="grid gap-5 md:grid-cols-3">
                  <Skeleton className="h-72 rounded-xl" />
                  <Skeleton className="h-72 rounded-xl" />
                  <Skeleton className="h-72 rounded-xl" />
                </div>
              ) : plansQuery.isError ? (
                <ErrorState
                  error={plansQuery.error}
                  title="Plans could not be loaded"
                  onRetry={() => void plansQuery.refetch()}
                />
              ) : visiblePlans.length === 0 ? (
                <Alert tone="caution">
                  No plans are available for this billing cycle. Switch billing cycle above or
                  contact support.
                </Alert>
              ) : (
                <div
                  role="radiogroup"
                  aria-label="Subscription plans"
                  className={cn(
                    'grid gap-5',
                    visiblePlans.length === 1
                      ? 'max-w-lg'
                      : visiblePlans.length === 2
                        ? 'md:grid-cols-2'
                        : 'md:grid-cols-2 lg:grid-cols-3',
                  )}
                >
                  {visiblePlans.map((plan) => {
                    const isFree = plan.amount_minor === 0
                    const isSelected = selectedPlan?.id === plan.id
                    const features = buildPlanFeatures(plan)

                    return (
                      <button
                        key={plan.id}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        disabled={isSubmitting}
                        onClick={() => {
                          setError(null)
                          setExplicitPlanId(plan.id)
                        }}
                        className={cn(
                          'bg-surface flex flex-col justify-between rounded-xl border p-5 text-left transition-all focus-visible:outline-2 focus-visible:outline-offset-2 sm:p-6',
                          isSelected
                            ? 'border-brand-700 ring-brand-700 bg-brand-50/30 shadow-raised ring-2'
                            : plan.is_highlighted
                              ? 'border-brand-700/50 hover:border-brand-700'
                              : 'border-line-strong hover:border-brand-500/70',
                        )}
                      >
                        <div className="w-full">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-ink text-lg font-semibold">{plan.name}</span>
                              {plan.trial_days > 0 ? (
                                <Badge tone="positive">{plan.trial_days}-day trial</Badge>
                              ) : null}
                              {plan.badge_text ? (
                                <Badge tone="info">{plan.badge_text}</Badge>
                              ) : null}
                            </div>

                            <span
                              aria-hidden="true"
                              className={cn(
                                'mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border transition-colors',
                                isSelected
                                  ? 'border-brand-700 bg-brand-700 text-white'
                                  : 'border-line-strong bg-surface',
                              )}
                            >
                              {isSelected ? <Check className="size-3.5" /> : null}
                            </span>
                          </div>

                          {plan.description ? (
                            <p className="text-ink-muted mt-1.5 text-[0.8125rem] leading-5 font-light">
                              {plan.description}
                            </p>
                          ) : null}

                          <div className="border-line-strong mt-4 border-y border-dashed py-3.5">
                            <div className="flex items-baseline gap-1.5">
                              <span className="text-ink text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl">
                                {isFree
                                  ? 'Free'
                                  : formatPlanPrice(plan.amount_minor, plan.currency)}
                              </span>
                              {!isFree ? (
                                <span className="text-ink-subtle text-xs sm:text-sm">
                                  / {plan.billing_interval}
                                </span>
                              ) : null}
                            </div>
                            <p className="text-ink-subtle mt-1 text-[0.75rem]">
                              {isFree
                                ? 'No credit card required'
                                : plan.trial_days > 0
                                  ? `${plan.trial_days}-day free trial, then billed per ${plan.billing_interval}`
                                  : `Billed ${plan.billing_interval}ly per agency`}
                            </p>
                          </div>

                          <ul className="mt-4 space-y-2">
                            {features.map((feature) => (
                              <li key={feature} className="flex items-start gap-2 text-[0.8125rem]">
                                <Check
                                  className="text-brand-600 mt-0.5 size-3.5 shrink-0"
                                  aria-hidden="true"
                                />
                                <span className="text-ink">{feature}</span>
                              </li>
                            ))}
                          </ul>
                          {disabledPlanFeatures(plan.limits).length > 0 ? (
                            <p className="text-ink-subtle mt-3 text-[0.75rem]">
                              Not included:{' '}
                              {disabledPlanFeatures(plan.limits)
                                .map((item) => item.label)
                                .join(', ')}
                            </p>
                          ) : null}
                        </div>

                        <div className="mt-5 w-full pt-1">
                          <span
                            className={cn(
                              'block w-full rounded-full py-2 text-center text-xs font-semibold transition-colors',
                              isSelected
                                ? 'bg-brand-700 text-white'
                                : 'border-line-strong text-ink border',
                            )}
                          >
                            {isSelected ? 'Selected' : `Choose ${plan.name}`}
                          </span>
                        </div>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            <div className="border-line-strong mt-10 flex flex-col items-center justify-between gap-4 border-t border-dashed pt-6 sm:flex-row">
              <p className="text-ink-subtle flex items-center gap-2 text-[0.8125rem]">
                <ShieldCheck className="text-brand-600 size-4 shrink-0" aria-hidden="true" />
                <span>
                  {selectedPlan
                    ? `Selected: ${selectedPlan.name}. Click continue to finish sign-up.`
                    : 'Please select a plan above to complete your sign-up.'}
                </span>
              </p>

              <Button
                type="button"
                variant="primary"
                size="lg"
                disabled={!selectedPlan || plansQuery.isPending}
                isLoading={isSubmitting}
                onClick={() => void handleComplete()}
                className="w-full rounded-full font-semibold sm:w-auto sm:min-w-[260px]"
              >
                {ctaLabel}
              </Button>
            </div>
          </div>

          <p className="text-ink-subtle mx-auto mt-8 w-full max-w-[1120px] text-center text-[0.75rem]">
            {PRODUCT_BRAND.fullName} · {PRODUCT_BRAND.attribution}
          </p>
        </LandingRail>
      </main>
    </div>
  )
}
