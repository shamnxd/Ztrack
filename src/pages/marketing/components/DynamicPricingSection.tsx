import { ArrowUpRight, Check } from 'lucide-react'
import { useEffect, useState } from 'react'

import { Badge } from '@/components/ui'
import { normalizeFeaturesList, normalizePlanLimits } from '@/features/platform/api'
import { rememberPreferredPlan } from '@/features/subscription/preferred-plan'
import { formatMoney } from '@/lib/money/money'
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

function formatCardMoney(amountMinor: number, currency: string): string {
  return formatMoney(amountMinor, currency, { locale: 'en' }).replace(/\.00$/, '')
}

function buildCardFeatures(plan: PublicPricingPlanRow): string[] {
  const items = [...plan.features]
  const limitParts: string[] = []
  if (typeof plan.limits.max_vehicles === 'number') {
    limitParts.push(`Up to ${plan.limits.max_vehicles} vehicles`)
  }
  if (typeof plan.limits.max_team_members === 'number') {
    limitParts.push(`${plan.limits.max_team_members} team seats`)
  }
  if (limitParts.length > 0 && !items.some((f) => /vehicle|team|member|seat|unlimited/i.test(f))) {
    items.unshift(limitParts.join(' & '))
  }
  if (items.length === 0) {
    items.push('Full rental desk, contracts & financial ledger')
  }
  return items
}

export function DynamicPricingSection({
  heading,
  subheading,
  defaultInterval = 'yearly',
}: {
  heading?: string
  subheading?: string
  defaultInterval?: 'monthly' | 'yearly'
}) {
  const [plans, setPlans] = useState<readonly PublicPricingPlanRow[] | null>(null)
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>(defaultInterval)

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
          <div
            role="group"
            aria-label="Billing interval"
            className="border-line-strong bg-surface mt-6 inline-flex items-center gap-1 rounded-full border p-1"
          >
            <button
              type="button"
              onClick={() => setBillingCycle('monthly')}
              aria-pressed={!isYearly}
              className={cn(
                'rounded-full px-4 py-1.5 text-xs font-medium transition-colors sm:text-sm',
                !isYearly ? 'bg-brand-700 text-ink-inverse' : 'text-ink-muted hover:text-ink',
              )}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle('yearly')}
              aria-pressed={isYearly}
              className={cn(
                'inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-medium transition-colors sm:text-sm',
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

      {visiblePlans.length === 0 ? (
        <p className="text-ink-muted text-center text-sm">
          No {isYearly ? 'annual' : 'monthly'} plans published yet. Switch billing cycle above to
          view available plans.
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
            const features = buildCardFeatures(plan)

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
                    <h3 className="text-ink text-lg font-semibold">{plan.name}</h3>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {plan.trial_days > 0 ? (
                        <Badge tone="positive">{plan.trial_days}-day free trial</Badge>
                      ) : null}
                      {plan.badge_text ? <Badge tone="info">{plan.badge_text}</Badge> : null}
                    </div>
                  </div>

                  {plan.description ? (
                    <p className="text-ink-muted mt-1.5 text-[0.8125rem] leading-5 font-light">
                      {plan.description}
                    </p>
                  ) : null}

                  <div className="border-line-strong mt-4 border-y border-dashed py-3.5">
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-ink text-3xl font-semibold tracking-tight tabular-nums">
                        {formatCardMoney(perMonthMinor, plan.currency)}
                      </span>
                      <span className="text-ink-subtle text-xs sm:text-sm">
                        {isFree ? 'forever' : '/ month'}
                      </span>
                    </div>
                    <p className="text-ink-subtle mt-1 text-[0.75rem]">
                      {isFree
                        ? 'No credit card required'
                        : plan.billing_interval === 'year'
                          ? `Billed ${formatCardMoney(plan.amount_minor, plan.currency)} yearly per agency`
                          : 'Billed monthly per agency'}
                      {plan.trial_days > 0 ? ` · ${plan.trial_days}-day trial included` : ''}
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
                    trailingIcon={<ArrowUpRight className="size-4" aria-hidden="true" />}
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
