import { ArrowUpRight, Check } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Badge } from '@/components/ui'
import { normalizeFeaturesList, normalizePlanLimits } from '@/features/platform/api'
import { BillingCycleToggle } from '@/features/subscription/components/BillingCycleToggle'
import { type BillingCycle, formatCompactPlanMoney } from '@/features/subscription/domain'
import { buildPlanFeatureBullets } from '@/features/subscription/features'
import { rememberPreferredPlan } from '@/features/subscription/preferred-plan'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { getSupabaseClient } from '@/lib/supabase/client'
import { cn } from '@/lib/utils/cn'
import type { PublicPricingPlanRow } from '@/types/database'

import { PrimaryCta } from './PrimaryCta'

const FALLBACK_PLANS: readonly PublicPricingPlanRow[] = [
  {
    id: 'fallback-starter',
    name: 'Starter',
    description: 'For small rental desks getting started.',
    amount_minor: 0,
    currency: 'INR',
    billing_interval: 'month',
    interval_count: 1,
    trial_days: 0,
    badge_text: null,
    is_highlighted: false,
    is_default: true,
    sort_order: 0,
    features: [
      'Up to 5 vehicles and 2 team members',
      'Rentals, PDF contracts & handover logs',
      'Customer and driver records',
      'Payments, deposits & fleet expenses',
    ],
    limits: { max_vehicles: 5, max_team_members: 2 },
  },
  {
    id: 'fallback-growth-month',
    name: 'Growth',
    description: 'Operational and financial control for active fleets.',
    amount_minor: 249900,
    currency: 'INR',
    billing_interval: 'month',
    interval_count: 1,
    trial_days: 14,
    badge_text: 'Most popular',
    is_highlighted: true,
    is_default: false,
    sort_order: 1,
    features: [
      'Up to 30 vehicles and 10 team members',
      'Availability calendar & conflict lock',
      'Vehicle financing & expiry alerts',
      'Monthly operating & fleet reports',
    ],
    limits: { max_vehicles: 30, max_team_members: 10 },
  },
  {
    id: 'fallback-growth-year',
    name: 'Growth',
    description: 'Operational and financial control for active fleets.',
    amount_minor: 2398800,
    currency: 'INR',
    billing_interval: 'year',
    interval_count: 1,
    trial_days: 14,
    badge_text: 'Most popular',
    is_highlighted: true,
    is_default: false,
    sort_order: 1,
    features: [
      'Up to 30 vehicles and 10 team members',
      'Availability calendar & conflict lock',
      'Vehicle financing & expiry alerts',
      'Monthly operating & fleet reports',
    ],
    limits: { max_vehicles: 30, max_team_members: 10 },
  },
  {
    id: 'fallback-scale-month',
    name: 'Scale',
    description: 'Built for multi-branch agencies and connected fleets.',
    amount_minor: 599900,
    currency: 'INR',
    billing_interval: 'month',
    interval_count: 1,
    trial_days: 14,
    badge_text: null,
    is_highlighted: false,
    is_default: false,
    sort_order: 2,
    features: [
      'Unlimited vehicles, contracts & staff',
      'Live GPS tracking integration',
      'Custom branding, terms & CSV import',
      'Priority onboarding and support',
    ],
    limits: {},
  },
  {
    id: 'fallback-scale-year',
    name: 'Scale',
    description: 'Built for multi-branch agencies and connected fleets.',
    amount_minor: 5758800,
    currency: 'INR',
    billing_interval: 'year',
    interval_count: 1,
    trial_days: 14,
    badge_text: null,
    is_highlighted: false,
    is_default: false,
    sort_order: 2,
    features: [
      'Unlimited vehicles, contracts & staff',
      'Live GPS tracking integration',
      'Custom branding, terms & CSV import',
      'Priority onboarding and support',
    ],
    limits: {},
  },
]

function normalizePublicPlan(row: PublicPricingPlanRow): PublicPricingPlanRow {
  return {
    ...row,
    amount_minor: Number(row.amount_minor ?? 0),
    interval_count: Number(row.interval_count ?? 1),
    trial_days: Number(row.trial_days ?? 0),
    sort_order: Number(row.sort_order ?? 0),
    badge_text: row.badge_text ?? null,
    is_highlighted: Boolean(row.is_highlighted),
    is_default: Boolean(row.is_default),
    features: normalizeFeaturesList(row.features),
    limits: normalizePlanLimits(row.limits),
  }
}

function buildCardFeatures(plan: PublicPricingPlanRow): string[] {
  return buildPlanFeatureBullets(plan.features, plan.limits)
}

export function DynamicPricingSection({
  heading,
  subheading,
  defaultInterval = 'yearly',
}: {
  heading?: string
  subheading?: string
  defaultInterval?: BillingCycle
}) {
  const { t, locale } = useAppTranslation()
  const [plans, setPlans] = useState<readonly PublicPricingPlanRow[] | null>(null)
  const [billingCycle, setBillingCycle] = useState<BillingCycle>(defaultInterval)

  useEffect(() => {
    let active = true
    const load = async () => {
      try {
        const client = getSupabaseClient()
        if (typeof client?.rpc !== 'function') return
        const { data, error } = await client.rpc('public_pricing_plans')
        if (!active || error || !Array.isArray(data) || data.length === 0) return
        const normalized = data.map((row) => normalizePublicPlan(row))
        setPlans(normalized)
        const hasYearlyPaid = normalized.some(
          (p) => p.amount_minor > 0 && p.billing_interval === 'year',
        )
        const hasMonthlyPaid = normalized.some(
          (p) => p.amount_minor > 0 && p.billing_interval === 'month',
        )
        if (defaultInterval === 'yearly' && !hasYearlyPaid && hasMonthlyPaid) {
          setBillingCycle('monthly')
        }
      } catch {
        // Keep fallback tiers when running offline or in test harnesses.
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [defaultInterval])

  const activePlans = plans ?? FALLBACK_PLANS
  const isUsingFallback = plans === null
  const hasYearlyPlans = activePlans.some(
    (p) => p.amount_minor > 0 && p.billing_interval === 'year',
  )
  const hasMonthlyPlans = activePlans.some(
    (p) => p.amount_minor > 0 && p.billing_interval === 'month',
  )
  const isYearly = billingCycle === 'yearly'

  // Free plans (amount_minor === 0) always show alongside the active billing cycle.
  const visiblePlans = activePlans.filter((plan) => {
    if (plan.amount_minor === 0) return true
    if (isYearly) return plan.billing_interval === 'year'
    return plan.billing_interval === 'month'
  })

  return (
    <div className="space-y-8">
      <div className="flex flex-col items-center text-center">
        {heading ? (
          <h2 className="text-ink max-w-[680px] text-[1.75rem] leading-tight font-semibold tracking-tight sm:text-[2.25rem]">
            {heading}
          </h2>
        ) : null}
        {subheading ? (
          <p className="text-ink-muted mt-3 max-w-[540px] text-sm/6 font-light sm:text-[0.9375rem]/6">
            {subheading}
          </p>
        ) : null}

        {hasMonthlyPlans || hasYearlyPlans ? (
          <BillingCycleToggle value={billingCycle} onChange={setBillingCycle} className="mt-6" />
        ) : null}
      </div>

      {visiblePlans.length === 0 ? (
        <p className="text-ink-muted text-center text-sm">
          {t('marketing.pricing.noPlansForCycle', {
            cycle: isYearly
              ? t('marketing.pricing.yearly').toLowerCase()
              : t('marketing.pricing.monthly').toLowerCase(),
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
                : 'lg:grid-cols-3',
          )}
        >
          {visiblePlans.map((plan) => {
            const isFree = plan.amount_minor === 0
            const perMonthMinor =
              plan.billing_interval === 'year'
                ? Math.round(plan.amount_minor / 12)
                : plan.amount_minor
            const tierKey = isUsingFallback
              ? plan.id === 'fallback-starter'
                ? 'starter'
                : plan.id.startsWith('fallback-growth')
                  ? 'growth'
                  : 'scale'
              : null
            const planName = tierKey ? t(`marketing.pricing.fallback.${tierKey}Name`) : plan.name
            const planDesc = tierKey
              ? t(`marketing.pricing.fallback.${tierKey}Desc`)
              : plan.description
            const badgeText =
              tierKey === 'growth' ? t('marketing.pricing.fallback.growthBadge') : plan.badge_text
            const features = tierKey
              ? [
                  t(`marketing.pricing.fallback.${tierKey}F1`),
                  t(`marketing.pricing.fallback.${tierKey}F2`),
                  t(`marketing.pricing.fallback.${tierKey}F3`),
                  t(`marketing.pricing.fallback.${tierKey}F4`),
                ]
              : buildCardFeatures(plan)

            return (
              <div
                key={plan.id}
                className={cn(
                  'bg-surface flex flex-col justify-between rounded-xl border p-5 sm:p-6',
                  plan.is_highlighted
                    ? 'border-brand-700 shadow-raised ring-brand-700/15 ring-1'
                    : 'border-line-strong',
                )}
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-ink text-lg font-semibold">{planName}</h3>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {plan.trial_days > 0 ? (
                        <Badge tone="positive">
                          {t('marketing.pricing.trialBadge', { days: plan.trial_days })}
                        </Badge>
                      ) : null}
                      {badgeText ? <Badge tone="info">{badgeText}</Badge> : null}
                    </div>
                  </div>

                  {planDesc ? (
                    <p className="text-ink-muted mt-1.5 text-[0.8125rem] leading-5 font-light">
                      {planDesc}
                    </p>
                  ) : null}

                  <div className="border-line-strong mt-4 border-y border-dashed py-3.5">
                    <div className="flex items-baseline gap-1.5">
                      <span
                        dir="ltr"
                        className="text-ink text-3xl font-semibold tracking-tight tabular-nums"
                      >
                        {formatCompactPlanMoney(perMonthMinor, plan.currency, locale)}
                      </span>
                      <span className="text-ink-subtle text-xs sm:text-sm">
                        {isFree ? t('marketing.pricing.forever') : t('marketing.pricing.perMonth')}
                      </span>
                    </div>
                    <p className="text-ink-subtle mt-1 text-[0.75rem]">
                      {isFree
                        ? t('marketing.pricing.noCardRequired')
                        : plan.billing_interval === 'year'
                          ? t('marketing.pricing.billedYearly', {
                              amount: formatCompactPlanMoney(
                                plan.amount_minor,
                                plan.currency,
                                locale,
                              ),
                            })
                          : t('marketing.pricing.billedMonthly')}
                      {plan.trial_days > 0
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
                </div>

                <div className="mt-5">
                  <PrimaryCta
                    variant={plan.is_highlighted ? 'primary' : 'secondary'}
                    className="w-full rounded-full font-semibold"
                    trailingIcon={
                      <ArrowUpRight className="size-4 rtl:-scale-x-100" aria-hidden="true" />
                    }
                    onClick={() => {
                      if (!plan.id.startsWith('fallback-')) {
                        rememberPreferredPlan(plan.id)
                      }
                    }}
                  />
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
