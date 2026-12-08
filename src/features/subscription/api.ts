import { normalizeFeaturesList, normalizePlanLimits } from '@/features/platform/api'
import { getSupabaseClient } from '@/lib/supabase/client'
import { toAppError } from '@/lib/supabase/errors'
import { invokeEdgeFunction } from '@/lib/supabase/invoke-function'
import type { AgencyPaymentRow, AgencyPlanOverviewRow, AgencyPlanRow } from '@/types/database'

import { asNumber } from './domain'

const FUNCTION = 'agency-subscription'

export async function fetchPlanOverview(organizationId: string): Promise<AgencyPlanOverviewRow> {
  const { data, error } = await getSupabaseClient().rpc('agency_plan_overview', {
    p_organization_id: organizationId,
  })
  if (error) throw toAppError(error)
  const row = (data ?? [])[0]
  if (!row) throw toAppError(new Error('The plan could not be read.'))
  return {
    ...row,
    amount_minor: row.amount_minor === null ? null : asNumber(row.amount_minor),
    trial_days: Number(row.trial_days ?? 0),
    features: normalizeFeaturesList(row.features),
    limits: normalizePlanLimits(row.limits),
    vehicle_count: asNumber(row.vehicle_count),
    member_count: asNumber(row.member_count),
    driver_count: asNumber(row.driver_count),
    company_name: row.company_name,
    support_email: row.support_email,
    cancel_at_period_end: Boolean(row.cancel_at_period_end),
    trial_used: Boolean(row.trial_used),
  }
}

export async function fetchAvailablePlans(organizationId: string): Promise<AgencyPlanRow[]> {
  const { data, error } = await getSupabaseClient().rpc('agency_available_plans', {
    p_organization_id: organizationId,
  })
  if (error) throw toAppError(error)
  return (data ?? []).map((row) => ({
    ...row,
    amount_minor: asNumber(row.amount_minor),
    trial_days: Number(row.trial_days ?? 0),
    badge_text: row.badge_text ?? null,
    is_highlighted: Boolean(row.is_highlighted),
    features: normalizeFeaturesList(row.features),
    limits: normalizePlanLimits(row.limits),
  }))
}

export async function fetchPaymentHistory(organizationId: string): Promise<AgencyPaymentRow[]> {
  const { data, error } = await getSupabaseClient().rpc('agency_payment_history', {
    p_organization_id: organizationId,
  })
  if (error) throw toAppError(error)
  return (data ?? []).map((row) => ({ ...row, amount_minor: asNumber(row.amount_minor) }))
}

export type SubscribeResult =
  | { ok: true; state: 'switched' }
  | {
      ok: true
      state: 'checkout'
      keyId: string
      subscriptionId: string
      planName: string
      prefill: { email: string | null; name: string | null }
    }

/** Confirms an active zero-price plan directly during onboarding (works without Edge Functions). */
export async function selectFreePlan(organizationId: string, planId: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('agency_select_free_plan', {
    p_organization_id: organizationId,
    p_plan_id: planId,
  })
  if (error) throw toAppError(error)
}

/** Moves to a free plan at once, or returns what Razorpay Checkout needs for a paid one. */
export function subscribeToPlan(organizationId: string, planId: string): Promise<SubscribeResult> {
  return invokeEdgeFunction<SubscribeResult>(FUNCTION, {
    action: 'subscribe',
    organizationId,
    planId,
  })
}

export interface VerifyPaymentResult {
  ok: true
  state: string
  alreadyVerified?: boolean
  unchanged?: boolean
}

export async function verifyPayment(input: {
  organizationId: string
  paymentId: string
  subscriptionId: string
  signature: string
}): Promise<VerifyPaymentResult> {
  return invokeEdgeFunction<VerifyPaymentResult>(FUNCTION, { action: 'verify', ...input })
}

export async function syncSubscriptionPayments(
  organizationId: string,
): Promise<{ ok: true; synced: number; updated?: boolean }> {
  return invokeEdgeFunction<{ ok: true; synced: number; updated?: boolean }>(FUNCTION, {
    action: 'sync-payments',
    organizationId,
  })
}

export interface CancelSubscriptionResult {
  ok: true
  state: 'cancel_scheduled' | 'canceled'
}

/** Cancels Razorpay auto-renewal at period end (or cancels immediately if requested/unpaid). */
export function cancelSubscription(
  organizationId: string,
  options?: { immediate?: boolean },
): Promise<CancelSubscriptionResult> {
  return invokeEdgeFunction<CancelSubscriptionResult>(FUNCTION, {
    action: 'cancel',
    organizationId,
    immediate: options?.immediate === true,
  })
}

/** Clears an abandoned pending Razorpay checkout after checking it was not paid. */
export async function dismissPendingCheckout(organizationId: string): Promise<void> {
  await invokeEdgeFunction(FUNCTION, {
    action: 'dismiss-pending',
    organizationId,
  })
}
