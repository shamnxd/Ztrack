import '@fontsource-variable/geist'
import '@fontsource-variable/urbanist'
import { useQueryClient } from '@tanstack/react-query'
import { Check, ShieldCheck } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { Wordmark } from '@/components/brand/Wordmark'
import { ErrorState } from '@/components/feedback/ErrorState'
import { LanguageSwitcher } from '@/components/layout/LanguageSwitcher'
import { Alert, Badge, Button, Skeleton, useToast } from '@/components/ui'
import { useAuth } from '@/features/auth/auth-context'
import { selectFreePlan, subscribeToPlan, verifyPayment } from '@/features/subscription/api'
import { BillingCycleToggle } from '@/features/subscription/components/BillingCycleToggle'
import type { BillingCycle } from '@/features/subscription/domain'
import { buildPlanFeatureBullets, disabledPlanFeatures } from '@/features/subscription/features'
import { clearPreferredPlan, readPreferredPlan } from '@/features/subscription/preferred-plan'
import { subscriptionKeys, useAvailablePlans } from '@/features/subscription/queries'
import { openRazorpayCheckout } from '@/features/subscription/razorpay-checkout'
import { useOrganization, useWorkspace } from '@/features/workspace/workspace-context'
import { PRODUCT_BRAND } from '@/lib/config/brand'
import { getAppName } from '@/lib/config/env'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatCompactMoney } from '@/lib/money/money'
import { useDocumentSeo } from '@/lib/seo/useDocumentSeo'
import { toErrorMessage } from '@/lib/supabase/errors'
import { useForceLightTheme } from '@/lib/theme/theme'
import { cn } from '@/lib/utils/cn'
import { LandingRail } from '@/pages/marketing/components/LandingFrame'
import type { AgencyPlanRow } from '@/types/database'

function formatPlanPrice(amountMinor: number, currency: string, locale = 'en'): string {
  return formatCompactMoney(amountMinor, currency, locale)
}

function buildPlanFeatures(plan: AgencyPlanRow): string[] {
  return buildPlanFeatureBullets(plan.features, plan.limits)
}

/**
 * Mandatory step 3 of sign-up: the agency owner must explicitly choose and
 * confirm a subscription plan before entering the workspace.
 */
export function SelectPlanPage() {
  const { t, locale } = useAppTranslation()
  useForceLightTheme()
  useDocumentSeo({ title: t('auth.selectPlan.seoTitle'), noIndex: true })

  const navigate = useNavigate()
  const toast = useToast()
  const queryClient = useQueryClient()
  const { signOut } = useAuth()
  const organization = useOrganization()
  const { refresh } = useWorkspace()

  const plansQuery = useAvailablePlans(organization.id)
  const [preferredPlanId] = useState(() => readPreferredPlan())
  const [explicitPlanId, setExplicitPlanId] = useState<string | null>(null)
  const [billingCycleOverride, setBillingCycleOverride] = useState<BillingCycle | null>(null)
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
        }
      }

      clearPreferredPlan()
      await queryClient.invalidateQueries({ queryKey: subscriptionKeys.all(organization.id) })
      await refresh()
      toast.success(`Welcome to ${selectedPlan.name}`, 'Your agency workspace is ready.')
      void navigate(paths.overview, { replace: true })
    } catch (cause) {
      await refresh().catch(() => {})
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
        <LandingRail
          flushBelow="sm"
          className="flex items-center justify-between gap-4 px-5 py-3.5 sm:px-8 sm:py-4"
        >
          <Wordmark size="lg" />
          <div className="flex items-center gap-3">
            <LanguageSwitcher variant="header" />
            <button
              type="button"
              onClick={() => void signOut()}
              className="text-ink-muted hover:text-ink text-xs font-medium transition-colors"
            >
              {t('common.signOut')}
            </button>
          </div>
        </LandingRail>
      </header>

      <main className="flex flex-1 flex-col">
        <LandingRail
          fillHeight
          flushBelow="sm"
          className="flex flex-col justify-between px-5 pt-6 pb-0 sm:px-8 sm:py-12"
        >
          <div className="mx-auto w-full max-w-[1120px] flex-1">
            <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
              <div>
                <p className="text-brand-700 text-[0.75rem] font-semibold tracking-[0.08em] uppercase">
                  Step 3 of 3 · Required
                </p>
                <h1 className="text-ink mt-1.5 text-[1.5rem] leading-tight font-semibold tracking-tight sm:text-[2.25rem]">
                  Choose a plan for {organization.name}
                </h1>
                <p className="text-ink-muted mt-2 max-w-[600px] text-[0.8125rem] leading-5 font-light sm:text-sm/6">
                  Select a subscription plan to complete your sign-up and unlock your agency
                  workspace. You can upgrade or change plans anytime in Billing.
                </p>
              </div>

              {hasMonthlyPaid || hasYearlyPaid ? (
                <div className="flex w-full justify-start sm:w-auto">
                  <BillingCycleToggle value={billingCycle} onChange={setBillingCycleOverride} />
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
                    const perMonthMinor =
                      plan.billing_interval === 'year'
                        ? Math.round(plan.amount_minor / 12)
                        : plan.amount_minor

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
                          'flex flex-col justify-between text-start transition-all focus-visible:outline-2 focus-visible:outline-offset-2',
                          '-mx-5 border-b border-dashed px-5 py-5 first:border-t sm:mx-0 sm:rounded-xl sm:border sm:border-solid sm:p-6',
                          isSelected
                            ? 'border-line-strong border-s-brand-700 bg-brand-50/40 border-s-4 sm:border-brand-700 sm:ring-brand-700 sm:bg-brand-50/30 sm:shadow-raised sm:border-s sm:ring-2'
                            : plan.is_highlighted
                              ? 'border-line-strong sm:border-brand-700/50 sm:hover:border-brand-700 bg-white sm:bg-surface'
                              : 'border-line-strong sm:hover:border-brand-500/70 bg-white sm:bg-surface',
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
                              <span
                                dir="ltr"
                                className="text-ink text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl"
                              >
                                {isFree
                                  ? 'Free'
                                  : formatPlanPrice(perMonthMinor, plan.currency, locale)}
                              </span>
                              <span className="text-ink-subtle text-xs sm:text-sm">
                                {isFree
                                  ? t('auth.selectPlan.freeForever')
                                  : t('auth.selectPlan.perMonth')}
                              </span>
                            </div>
                            <p className="text-ink-subtle mt-1 text-[0.75rem]">
                              {isFree
                                ? t('auth.selectPlan.noChargeToday')
                                : plan.billing_interval === 'year'
                                  ? t('auth.selectPlan.billedYearly', {
                                      amount: formatPlanPrice(
                                        plan.amount_minor,
                                        plan.currency,
                                        locale,
                                      ),
                                    })
                                  : t('auth.selectPlan.billedMonthly')}
                              {!isFree && plan.trial_days > 0
                                ? t('marketing.pricing.trialIncluded', { days: plan.trial_days })
                                : ''}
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

            <div className="border-line-strong sticky bottom-0 z-10 -mx-5 mt-8 flex flex-col items-center justify-between gap-3 border-t border-dashed bg-white/95 px-5 py-4 backdrop-blur-sm sm:static sm:mx-0 sm:mt-10 sm:flex-row sm:gap-4 sm:bg-transparent sm:px-0 sm:py-0 sm:pt-6 sm:backdrop-blur-none">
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

          <p className="text-ink-subtle mx-auto mt-6 w-full max-w-[1120px] pb-6 text-center text-[0.75rem] sm:mt-8 sm:pb-0">
            {PRODUCT_BRAND.fullName} · {PRODUCT_BRAND.attribution}
          </p>
        </LandingRail>
      </main>
    </div>
  )
}
