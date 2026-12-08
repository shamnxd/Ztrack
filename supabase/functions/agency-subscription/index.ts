/**
 * Agency subscriptions: choose a plan, pay for it through Razorpay Checkout,
 * or go back to Free. Also the admin's plan change, which must cancel any
 * Razorpay subscription first.
 *
 * Who may act is decided by the database under the caller's own session:
 * agency_plan_overview() refuses anyone but the agency owner, and
 * platform_agency_detail() refuses anyone but an admin. Only after that check
 * does this function use the service role, to read Razorpay ids and to call the
 * platform_service_* writers. The Razorpay key secret never leaves the server;
 * the browser receives the public key id and a subscription id, nothing else.
 */

import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2'

import { corsHeaders, serveWithCors } from '../_shared/cors.ts'
import {
  RazorpayError,
  cancelQuietly,
  createRazorpayClient,
  fromUnixSeconds,
  mapPaymentStatus,
  maskRazorpayKeyId,
  modeOfKey,
  notesTrialDays,
  readRazorpayConfig,
  resolveSubscriptionState,
  verifyCheckoutSignature,
  type RazorpayClient,
  type RazorpayConfig,
  type RazorpaySubscription,
} from '../_shared/razorpay.ts'
import { sanitizeRpcMessage } from '../_shared/safe-error.ts'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const RAZORPAY_ID = /^[A-Za-z0-9_]{1,64}$/
const ADMIN_STATUSES = new Set(['trialing', 'active', 'past_due', 'canceled'])

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders({ 'Referrer-Policy': 'no-referrer' }),
      'Content-Type': 'application/json',
    },
  })
}

function failure(category: string, message: string, status = 400): Response {
  return json({ ok: false, error: { category, message } }, status)
}

function databaseFailure(error: { code?: string; message: string }): Response {
  if (error.code === '42501') {
    return failure(
      'permission_denied',
      sanitizeRpcMessage(error, 'You do not have permission to do that.'),
      403,
    )
  }
  if (error.code === 'P0002') {
    return failure('not_found', sanitizeRpcMessage(error, 'That record was not found.'), 404)
  }
  if (error.code === '22023') {
    return failure(
      'malformed_request',
      sanitizeRpcMessage(error, 'One of the values entered is not valid.'),
      400,
    )
  }
  return failure('unexpected', 'The subscription could not be updated.', 500)
}

function notConfigured(): Response {
  return failure('not_configured', 'Paid plans are not available yet.', 503)
}

type RazorpayCredentialSource = 'database' | 'env' | 'none'

interface RazorpayRuntime {
  config: RazorpayConfig | null
  webhookSecret: string
  source: RazorpayCredentialSource
  keyIdMasked: string | null
  connectedAt: string | null
}

interface Context {
  asUser: SupabaseClient
  asService: SupabaseClient
  config: RazorpayConfig | null
  webhookSecret: string
  source: RazorpayCredentialSource
  keyIdMasked: string | null
  connectedAt: string | null
  razorpay: RazorpayClient | null
  user: { id: string; email: string | null; name: string | null }
  supabaseUrl: string
  publicBaseUrl: string
}

interface PlanRow {
  id: string
  name: string
  description: string | null
  amount_minor: number
  currency: string
  billing_interval: string
  trial_days: number
  is_active: boolean
  razorpay_plan_id: string | null
  razorpay_mode: 'test' | 'live' | null
}

async function resolveRazorpayRuntime(asService: SupabaseClient): Promise<RazorpayRuntime> {
  const { data } = await asService
    .from('platform_integrations')
    .select('is_enabled, key_id, key_secret, webhook_secret, mode, connected_at')
    .eq('provider', 'razorpay')
    .maybeSingle()

  if (data) {
    if (!data.is_enabled) {
      return {
        config: null,
        webhookSecret: '',
        source: 'none',
        keyIdMasked: null,
        connectedAt: null,
      }
    }
    const keyId = typeof data.key_id === 'string' ? data.key_id.trim() : ''
    const keySecret = typeof data.key_secret === 'string' ? data.key_secret.trim() : ''
    const mode = modeOfKey(keyId)
    if (keyId && keySecret && mode) {
      return {
        config: { keyId, keySecret, mode },
        webhookSecret: typeof data.webhook_secret === 'string' ? data.webhook_secret.trim() : '',
        source: 'database',
        keyIdMasked: maskRazorpayKeyId(keyId),
        connectedAt: typeof data.connected_at === 'string' ? data.connected_at : null,
      }
    }
  }

  const envConfig = readRazorpayConfig((name) => Deno.env.get(name))
  const envWebhookSecret = (Deno.env.get('RAZORPAY_WEBHOOK_SECRET') ?? '').trim()
  if (envConfig) {
    return {
      config: envConfig,
      webhookSecret: envWebhookSecret,
      source: 'env',
      keyIdMasked: maskRazorpayKeyId(envConfig.keyId),
      connectedAt: null,
    }
  }

  return {
    config: null,
    webhookSecret: '',
    source: 'none',
    keyIdMasked: null,
    connectedAt: null,
  }
}

interface SubscriptionRow {
  plan_id: string
  pending_plan_id: string | null
  provider: string
  status: string
  razorpay_subscription_id: string | null
  pending_razorpay_subscription_id: string | null
  cancel_at_period_end: boolean
  trial_used_at: string | null
  current_period_end: string | null
}

function resolvePublicBaseUrl(supabaseUrl: string): string {
  const candidates = [
    Deno.env.get('PUBLIC_SUPABASE_URL'),
    Deno.env.get('APP_ORIGIN'),
    Deno.env.get('TEAM_APP_URL'),
    supabaseUrl,
  ]
  for (const raw of candidates) {
    const value = (raw ?? '').trim().replace(/\/+$/, '')
    if (value.startsWith('https://') || value.startsWith('http://')) {
      return value
    }
  }
  return supabaseUrl.replace(/\/+$/, '')
}

Deno.serve(
  serveWithCors(
    async (request) => {
      if (request.method !== 'POST') return failure('malformed_request', 'Use POST.', 405)

      const supabaseUrl = Deno.env.get('SUPABASE_URL')
      const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
      const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
      if (!supabaseUrl || !anonKey || !serviceKey) {
        return failure('not_configured', 'Subscriptions are not configured.', 500)
      }

      let body: Record<string, unknown>
      try {
        body = (await request.json()) as Record<string, unknown>
      } catch {
        return failure('malformed_request', 'That request could not be read.')
      }

      const authorization = request.headers.get('Authorization') ?? ''
      if (!authorization.toLowerCase().startsWith('bearer ')) {
        return failure('auth_error', 'Sign in first.', 401)
      }

      const asUser = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: authorization } },
        auth: { persistSession: false, autoRefreshToken: false },
      })
      const { data: auth, error: authError } = await asUser.auth.getUser()
      if (authError || !auth?.user) return failure('auth_error', 'Sign in first.', 401)

      const asService = createClient(supabaseUrl, serviceKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      })

      const runtime = await resolveRazorpayRuntime(asService)
      const context: Context = {
        asUser,
        asService,
        config: runtime.config,
        webhookSecret: runtime.webhookSecret,
        source: runtime.source,
        keyIdMasked: runtime.keyIdMasked,
        connectedAt: runtime.connectedAt,
        razorpay: runtime.config ? createRazorpayClient(runtime.config) : null,
        user: {
          id: auth.user.id,
          email: auth.user.email ?? null,
          name:
            typeof auth.user.user_metadata?.full_name === 'string'
              ? (auth.user.user_metadata.full_name as string)
              : null,
        },
        supabaseUrl,
        publicBaseUrl: resolvePublicBaseUrl(supabaseUrl),
      }

      const action = typeof body.action === 'string' ? body.action : ''
      try {
        if (action === 'subscribe') return await subscribe(context, body)
        if (action === 'verify') return await verify(context, body)
        if (action === 'sync-payments') return await syncPayments(context, body)
        if (action === 'dismiss-pending') return await dismissPending(context, body)
        if (action === 'cancel') return await cancel(context, body)
        if (action === 'admin-change') return await adminChange(context, body)
        if (action === 'admin-status') return await adminStatus(context)
        if (action === 'admin-connect-razorpay') return await adminConnectRazorpay(context, body)
        if (action === 'admin-disconnect-razorpay') return await adminDisconnectRazorpay(context)
        return failure('malformed_request', 'That is not something subscriptions can do.')
      } catch (error) {
        const category = error instanceof Error ? error.name : 'unknown'
        console.error(`agency-subscription ${action} failed: ${category}`)
        return failure(
          'unexpected',
          'The payment provider could not complete that. Try again.',
          502,
        )
      }
    },
    { 'Referrer-Policy': 'no-referrer' },
  ),
)

function organizationIdOf(body: Record<string, unknown>): string | null {
  const value = typeof body.organizationId === 'string' ? body.organizationId : ''
  return UUID.test(value) ? value : null
}

/** Refuses anyone but the agency owner, under the caller's own session. */
async function assertOwner(context: Context, organizationId: string): Promise<Response | null> {
  const { error } = await context.asUser.rpc('agency_plan_overview', {
    p_organization_id: organizationId,
  })
  return error ? databaseFailure(error) : null
}

async function readSubscription(
  context: Context,
  organizationId: string,
): Promise<SubscriptionRow | null> {
  const { data, error } = await context.asService
    .from('platform_subscriptions')
    .select(
      'plan_id, pending_plan_id, provider, status, razorpay_subscription_id, pending_razorpay_subscription_id, cancel_at_period_end, trial_used_at, current_period_end',
    )
    .eq('organization_id', organizationId)
    .maybeSingle()
  if (error) throw new Error('subscription read failed')
  return data as SubscriptionRow | null
}

async function readPlan(context: Context, planId: string): Promise<PlanRow | null> {
  const { data, error } = await context.asService
    .from('platform_plans')
    .select(
      'id, name, description, amount_minor, currency, billing_interval, trial_days, is_active, razorpay_plan_id, razorpay_mode',
    )
    .eq('id', planId)
    .maybeSingle()
  if (error) throw new Error('plan read failed')
  return data as PlanRow | null
}

/** Cancels every Razorpay subscription the agency holds, current and pending. */
async function cancelAtRazorpay(
  context: Context,
  subscription: SubscriptionRow | null,
): Promise<Response | null> {
  const ids = [
    subscription?.razorpay_subscription_id,
    subscription?.pending_razorpay_subscription_id,
  ].filter((id): id is string => typeof id === 'string' && id.length > 0)
  if (ids.length === 0) return null
  if (!context.razorpay) return notConfigured()
  for (const id of ids) await cancelQuietly(context.razorpay, id)
  return null
}

async function recordSubscription(
  context: Context,
  args: {
    organizationId: string | null
    planId: string | null
    subscriptionId: string | null
    status: string
    currentPeriodEnd?: string | null
  },
): Promise<string | null> {
  const { data, error } = await context.asService.rpc('platform_service_record_subscription', {
    p_organization_id: args.organizationId,
    p_plan_id: args.planId,
    p_razorpay_subscription_id: args.subscriptionId,
    p_status: args.status,
    p_current_period_end: args.currentPeriodEnd ?? null,
  })
  if (error) throw new Error('subscription write failed')
  const row = Array.isArray(data)
    ? (data[0] as { superseded_subscription_id?: string | null })
    : null
  return row?.superseded_subscription_id ?? null
}

async function moveToFree(
  context: Context,
  organizationId: string,
  planId: string | null,
): Promise<Response> {
  const current = await readSubscription(context, organizationId)
  const refused = await cancelAtRazorpay(context, current)
  if (refused) return refused
  await recordSubscription(context, {
    organizationId,
    planId,
    subscriptionId: null,
    status: 'active',
  })
  return json({ ok: true, state: 'switched' })
}

async function ensureRazorpayPlan(context: Context, plan: PlanRow): Promise<string> {
  const mode = context.config!.mode
  if (plan.razorpay_plan_id && plan.razorpay_mode === mode) return plan.razorpay_plan_id
  const created = await context.razorpay!.createPlan({
    interval: plan.billing_interval,
    name: plan.name,
    description: plan.description,
    amountMinor: plan.amount_minor,
    currency: plan.currency,
    platformPlanId: plan.id,
  })
  const baseQuery = context.asService
    .from('platform_plans')
    .update({ razorpay_plan_id: created.id, razorpay_mode: mode })
    .eq('id', plan.id)
  const guarded =
    plan.razorpay_mode === null
      ? baseQuery.is('razorpay_mode', null)
      : baseQuery.eq('razorpay_mode', plan.razorpay_mode)
  const { data, error } = await guarded.select('razorpay_plan_id')
  if (error) throw new Error('plan write failed')
  if (Array.isArray(data) && data.length === 1) return created.id
  // Another request created it first; use theirs if mode matches.
  const fresh = await readPlan(context, plan.id)
  if (!fresh?.razorpay_plan_id || fresh.razorpay_mode !== mode) {
    throw new Error('plan id missing')
  }
  return fresh.razorpay_plan_id
}

async function subscribe(context: Context, body: Record<string, unknown>): Promise<Response> {
  const organizationId = organizationIdOf(body)
  const planId = typeof body.planId === 'string' && UUID.test(body.planId) ? body.planId : null
  if (!organizationId || !planId) return failure('malformed_request', 'Choose a plan.')

  const refused = await assertOwner(context, organizationId)
  if (refused) return refused

  const plan = await readPlan(context, planId)
  if (!plan || !plan.is_active) return failure('not_found', 'That plan is not available.', 404)

  if (plan.amount_minor === 0) return moveToFree(context, organizationId, plan.id)

  if (!context.razorpay || !context.config) return notConfigured()

  const current = await readSubscription(context, organizationId)
  if (
    current?.plan_id === plan.id &&
    current.provider === 'razorpay' &&
    current.status === 'active' &&
    !current.cancel_at_period_end
  ) {
    return failure('conflict', 'The agency is already on this plan.', 409)
  }

  // Do not start a second checkout or cancel a pending subscription if it was just paid.
  if (current?.pending_razorpay_subscription_id) {
    const existingPending = await context.razorpay
      .fetchSubscription(current.pending_razorpay_subscription_id)
      .catch(() => null)
    if (
      existingPending &&
      (existingPending.status === 'active' || existingPending.status === 'authenticated')
    ) {
      return failure(
        'conflict',
        'A payment for your pending subscription is already being processed. Refresh in a moment.',
        409,
      )
    }
  }

  const razorpayPlanId = await ensureRazorpayPlan(context, plan)
  const trialDays = current?.trial_used_at ? 0 : (plan.trial_days ?? 0)
  const created = await context.razorpay.createSubscription({
    razorpayPlanId,
    interval: plan.billing_interval,
    organizationId,
    platformPlanId: plan.id,
    trialDays,
  })

  const superseded = await recordSubscription(context, {
    organizationId,
    planId: plan.id,
    subscriptionId: created.id,
    status: 'incomplete',
  })
  if (superseded) {
    const oldPending = await context.razorpay.fetchSubscription(superseded).catch(() => null)
    if (!oldPending || (oldPending.status !== 'active' && oldPending.status !== 'authenticated')) {
      await cancelQuietly(context.razorpay, superseded)
    }
  }

  return json({
    ok: true,
    state: 'checkout',
    keyId: context.config.keyId,
    subscriptionId: created.id,
    planName: plan.name,
    prefill: { email: context.user.email, name: context.user.name },
  })
}

function effectiveTrialDaysFor(
  subscription: RazorpaySubscription,
  planTrialDays: number,
  current: SubscriptionRow | null,
  isExistingSubscription: boolean,
): number {
  const fromNotes = notesTrialDays(subscription.notes)
  if (fromNotes > 0) return fromNotes
  if (isExistingSubscription && current?.status === 'trialing') return planTrialDays
  if (current?.trial_used_at) return 0
  return planTrialDays
}

async function verify(context: Context, body: Record<string, unknown>): Promise<Response> {
  const organizationId = organizationIdOf(body)
  const paymentId = typeof body.paymentId === 'string' ? body.paymentId : ''
  const subscriptionId = typeof body.subscriptionId === 'string' ? body.subscriptionId : ''
  const signature = typeof body.signature === 'string' ? body.signature : ''
  if (
    !organizationId ||
    !RAZORPAY_ID.test(paymentId) ||
    !RAZORPAY_ID.test(subscriptionId) ||
    !/^[0-9a-f]{64}$/i.test(signature)
  ) {
    return failure('malformed_request', 'That payment could not be read.')
  }

  const refused = await assertOwner(context, organizationId)
  if (refused) return refused
  if (!context.razorpay || !context.config) return notConfigured()

  const current = await readSubscription(context, organizationId)
  const isPending = current?.pending_razorpay_subscription_id === subscriptionId
  const isCurrent = current?.razorpay_subscription_id === subscriptionId
  if (!isPending && !isCurrent) {
    return failure('not_found', 'That payment is not for this agency.', 404)
  }

  const valid = await verifyCheckoutSignature({
    paymentId,
    subscriptionId,
    signature,
    keySecret: context.config.keySecret,
  })
  if (!valid) return failure('permission_denied', 'That payment could not be verified.', 403)

  const [payment, subscription] = await Promise.all([
    context.razorpay.fetchPayment(paymentId),
    context.razorpay.fetchSubscription(subscriptionId),
  ])

  const paymentStatus = mapPaymentStatus(payment.status)
  if (paymentStatus) {
    const { error } = await context.asService.rpc('platform_service_record_payment', {
      p_razorpay_payment_id: payment.id,
      p_razorpay_subscription_id: subscriptionId,
      p_amount_minor: payment.amount,
      p_currency: payment.currency,
      p_status: paymentStatus,
      p_paid_at: fromUnixSeconds(payment.created_at),
      p_failure_reason: payment.error_description ?? null,
      p_organization_id: organizationId,
    })
    if (error) throw new Error('payment write failed')
  }

  // Idempotent: if a webhook (or retry) already moved this subscription past
  // `incomplete`, still record the payment above and return success cleanly so
  // the client can continue without showing an error.
  if (!isPending && current?.status !== 'incomplete') {
    return json({ ok: true, state: current?.status ?? 'active', alreadyVerified: true })
  }

  const targetPlanId = (isPending ? current?.pending_plan_id : current?.plan_id) ?? null
  const plan = targetPlanId ? await readPlan(context, targetPlanId) : null
  const effectiveTrialDays = effectiveTrialDaysFor(
    subscription,
    plan?.trial_days ?? 0,
    current,
    isCurrent && !isPending,
  )
  const { status: mapped, currentPeriodEnd } = resolveSubscriptionState(
    subscription,
    effectiveTrialDays,
  )
  // An unknown Razorpay status is treated as no change rather than assuming active.
  if (mapped === null) {
    return json({ ok: true, state: current?.status ?? 'incomplete', unchanged: true })
  }
  const isPaymentConfirmed = paymentStatus === 'authorized' || paymentStatus === 'captured'
  const status =
    mapped === 'incomplete' && isPaymentConfirmed
      ? effectiveTrialDays > 0
        ? 'trialing'
        : 'active'
      : mapped
  const resolvedPeriodEnd =
    status === 'trialing' && !currentPeriodEnd && effectiveTrialDays > 0
      ? new Date(Date.now() + effectiveTrialDays * 86_400_000).toISOString()
      : currentPeriodEnd

  const superseded = await recordSubscription(context, {
    organizationId: null,
    planId: null,
    subscriptionId,
    status,
    currentPeriodEnd: resolvedPeriodEnd,
  })
  if (superseded) await cancelQuietly(context.razorpay, superseded)

  return json({ ok: true, state: status })
}

/**
 * Reconciles missing payment records and refreshes both pending and active
 * Razorpay subscription states from Razorpay's API when webhooks were delayed or absent.
 */
async function syncPayments(context: Context, body: Record<string, unknown>): Promise<Response> {
  const organizationId = organizationIdOf(body)
  if (!organizationId) return failure('malformed_request', 'Choose an agency.')
  const refused = await assertOwner(context, organizationId)
  if (refused) return refused
  if (!context.razorpay) return json({ ok: true, synced: 0, updated: false })

  const current = await readSubscription(context, organizationId)
  const subIds = [
    current?.razorpay_subscription_id,
    current?.pending_razorpay_subscription_id,
  ].filter((id): id is string => typeof id === 'string' && id.length > 0)

  let synced = 0
  let updated = false
  for (const subId of new Set(subIds)) {
    const invoicesRes = await context.razorpay.fetchSubscriptionInvoices(subId).catch(() => null)
    for (const inv of invoicesRes?.items ?? []) {
      const paymentId = typeof inv.payment_id === 'string' ? inv.payment_id : null
      if (!paymentId) continue
      const payment = await context.razorpay.fetchPayment(paymentId).catch(() => null)
      if (!payment) continue
      const paymentStatus = mapPaymentStatus(payment.status)
      if (!paymentStatus) continue
      const { error } = await context.asService.rpc('platform_service_record_payment', {
        p_razorpay_payment_id: payment.id,
        p_razorpay_subscription_id: subId,
        p_amount_minor: payment.amount,
        p_currency: payment.currency,
        p_status: paymentStatus,
        p_paid_at: fromUnixSeconds(payment.created_at),
        p_failure_reason: payment.error_description ?? null,
        p_organization_id: organizationId,
      })
      if (!error) synced += 1
    }

    const isPending = current?.pending_razorpay_subscription_id === subId
    const isCurrent = current?.razorpay_subscription_id === subId && current.provider === 'razorpay'
    if (!isPending && !isCurrent) continue

    const remote = await context.razorpay.fetchSubscription(subId).catch(() => null)
    if (!remote) continue

    const planId = isPending ? current?.pending_plan_id : current?.plan_id
    const plan = planId ? await readPlan(context, planId) : null
    const effectiveTrialDays = effectiveTrialDaysFor(
      remote,
      plan?.trial_days ?? 0,
      current,
      !isPending,
    )
    const { status, currentPeriodEnd } = resolveSubscriptionState(remote, effectiveTrialDays)
    if (!status || status === 'incomplete') continue

    const hasChanged =
      isPending ||
      status !== current.status ||
      (currentPeriodEnd !== null && currentPeriodEnd !== current.current_period_end)
    if (!hasChanged) continue

    const superseded = await recordSubscription(context, {
      organizationId: null,
      planId: null,
      subscriptionId: subId,
      status,
      currentPeriodEnd,
    })
    updated = true
    if (superseded) await cancelQuietly(context.razorpay, superseded)
  }

  return json({ ok: true, synced, updated })
}

async function dismissPending(context: Context, body: Record<string, unknown>): Promise<Response> {
  const organizationId = organizationIdOf(body)
  if (!organizationId) return failure('malformed_request', 'Choose an agency.')
  const refused = await assertOwner(context, organizationId)
  if (refused) return refused

  const current = await readSubscription(context, organizationId)
  const pendingSubId = current?.pending_razorpay_subscription_id ?? null
  if (!pendingSubId) {
    const { error } = await context.asService.rpc('platform_service_clear_pending_subscription', {
      p_organization_id: organizationId,
    })
    if (error) throw new Error('pending clear failed')
    return json({ ok: true, cleared: false })
  }

  if (context.razorpay) {
    const remote = await context.razorpay.fetchSubscription(pendingSubId).catch(() => null)
    if (remote && (remote.status === 'active' || remote.status === 'authenticated')) {
      return failure(
        'conflict',
        'A payment for your pending subscription is already being processed. Refresh in a moment.',
        409,
      )
    }
    await cancelQuietly(context.razorpay, pendingSubId)
  }

  const { error } = await context.asService.rpc('platform_service_clear_pending_subscription', {
    p_organization_id: organizationId,
  })
  if (error) throw new Error('pending clear failed')
  return json({ ok: true, cleared: true })
}

async function cancel(context: Context, body: Record<string, unknown>): Promise<Response> {
  const organizationId = organizationIdOf(body)
  if (!organizationId) return failure('malformed_request', 'Choose an agency.')
  const refused = await assertOwner(context, organizationId)
  if (refused) return refused
  const current = await readSubscription(context, organizationId)
  const immediate = body.immediate === true

  if (
    !immediate &&
    current?.provider === 'razorpay' &&
    current.razorpay_subscription_id &&
    current.status === 'active'
  ) {
    if (!context.razorpay) return notConfigured()
    await cancelQuietly(context.razorpay, current.razorpay_subscription_id, {
      cancelAtCycleEnd: true,
    })
    if (current.pending_razorpay_subscription_id) {
      await cancelQuietly(context.razorpay, current.pending_razorpay_subscription_id)
      await context.asService.rpc('platform_service_clear_pending_subscription', {
        p_organization_id: organizationId,
      })
    }
    const { error } = await context.asService.rpc('platform_service_mark_cancel_at_period_end', {
      p_organization_id: organizationId,
    })
    if (error) throw new Error('subscription write failed')
    return json({ ok: true, state: 'cancel_scheduled' })
  }

  const cancelRefused = await cancelAtRazorpay(context, current)
  if (cancelRefused) return cancelRefused
  await recordSubscription(context, {
    organizationId,
    planId: null,
    subscriptionId: null,
    status: 'canceled',
  })
  return json({ ok: true, state: 'canceled' })
}

async function adminChange(context: Context, body: Record<string, unknown>): Promise<Response> {
  const organizationId = organizationIdOf(body)
  const rawPlanId = body.planId
  const planId = typeof rawPlanId === 'string' && rawPlanId !== '' ? rawPlanId : null
  const status = typeof body.status === 'string' ? body.status : 'active'
  const rawPeriodEnd = body.currentPeriodEnd
  let currentPeriodEnd: string | null = null
  if (typeof rawPeriodEnd === 'string' && rawPeriodEnd.trim() !== '') {
    const parsed = Date.parse(rawPeriodEnd)
    if (Number.isNaN(parsed)) {
      return failure('malformed_request', 'Enter a valid expiry date.')
    }
    currentPeriodEnd = new Date(parsed).toISOString()
  }
  if (!organizationId) return failure('malformed_request', 'Choose an agency.')
  if (planId !== null && !UUID.test(planId)) {
    return failure('malformed_request', 'Choose an active plan.')
  }
  if (!ADMIN_STATUSES.has(status)) {
    return failure('malformed_request', 'Choose a subscription status.')
  }

  const { error: adminError } = await context.asUser.rpc('platform_agency_detail', {
    p_organization_id: organizationId,
  })
  if (adminError) return databaseFailure(adminError)

  const current = await readSubscription(context, organizationId)

  if (planId !== null) {
    const plan = await readPlan(context, planId)
    if (!plan || (!plan.is_active && current?.plan_id !== planId)) {
      return failure('malformed_request', 'Choose an active plan.')
    }
  } else {
    const { data: defaultPlan } = await context.asService
      .from('platform_plans')
      .select('id')
      .eq('is_default', true)
      .eq('is_active', true)
      .maybeSingle()
    if (!defaultPlan) {
      return failure('malformed_request', 'The default Free plan is currently hidden.')
    }
  }

  const refused = await cancelAtRazorpay(context, current)
  if (refused) return refused

  const { error } = await context.asUser.rpc('platform_set_agency_plan', {
    p_organization_id: organizationId,
    p_plan_id: planId,
    p_status: status,
    p_current_period_end: currentPeriodEnd,
  })
  if (error) return databaseFailure(error)
  return json({ ok: true })
}

function formatStatusResponse(runtime: RazorpayRuntime, publicBaseUrl: string) {
  return {
    ok: true,
    configured: runtime.config !== null,
    mode: runtime.config?.mode ?? null,
    source: runtime.source,
    keyIdMasked: runtime.keyIdMasked,
    webhookSecretSet: runtime.webhookSecret.length > 0,
    webhookUrl: `${publicBaseUrl}/functions/v1/razorpay-webhook`,
    connectedAt: runtime.connectedAt,
  }
}

async function adminStatus(context: Context): Promise<Response> {
  const { error } = await context.asUser.rpc('platform_get_settings')
  if (error) return databaseFailure(error)
  return json(
    formatStatusResponse(
      {
        config: context.config,
        webhookSecret: context.webhookSecret,
        source: context.source,
        keyIdMasked: context.keyIdMasked,
        connectedAt: context.connectedAt,
      },
      context.publicBaseUrl,
    ),
  )
}

async function adminConnectRazorpay(
  context: Context,
  body: Record<string, unknown>,
): Promise<Response> {
  const { error: adminError } = await context.asUser.rpc('platform_get_settings')
  if (adminError) return databaseFailure(adminError)

  const keyId = typeof body.keyId === 'string' ? body.keyId.trim() : ''
  const keySecret = typeof body.keySecret === 'string' ? body.keySecret.trim() : ''
  const webhookSecret = typeof body.webhookSecret === 'string' ? body.webhookSecret.trim() : ''

  const mode = modeOfKey(keyId)
  if (!mode) {
    return failure('malformed_request', 'Key ID must start with rzp_test_ or rzp_live_.')
  }
  if (keySecret.length < 8) {
    return failure('malformed_request', 'Enter your Razorpay Key Secret.')
  }

  const candidate: RazorpayConfig = { keyId, keySecret, mode }
  try {
    await createRazorpayClient(candidate).verifyCredentials()
  } catch (err) {
    if (err instanceof RazorpayError && (err.status === 401 || err.status === 403)) {
      return failure('auth_error', 'Razorpay rejected that Key ID and Key Secret.', 400)
    }
    return failure('unexpected', 'Could not reach Razorpay to verify those credentials.', 502)
  }

  const nowIso = new Date().toISOString()
  const { error: upsertError } = await context.asService.from('platform_integrations').upsert(
    {
      provider: 'razorpay',
      is_enabled: true,
      key_id: keyId,
      key_secret: keySecret,
      webhook_secret: webhookSecret || null,
      mode,
      connected_at: nowIso,
      disconnected_at: null,
      updated_at: nowIso,
      updated_by: context.user.id,
    },
    { onConflict: 'provider' },
  )
  if (upsertError) throw new Error('integration write failed')

  await context.asService
    .from('platform_plans')
    .update({ razorpay_plan_id: null, razorpay_mode: null })
    .neq('razorpay_mode', mode)
  await context.asService
    .from('platform_plans')
    .update({ razorpay_plan_id: null, razorpay_mode: null })
    .is('razorpay_mode', null)
    .not('razorpay_plan_id', 'is', null)

  await context.asService.from('platform_admin_events').insert({
    actor_id: context.user.id,
    event_type: 'integration_razorpay_connected',
    details: { mode, webhook_secret_set: webhookSecret.length > 0 },
  })

  return json(
    formatStatusResponse(
      {
        config: candidate,
        webhookSecret,
        source: 'database',
        keyIdMasked: maskRazorpayKeyId(keyId),
        connectedAt: nowIso,
      },
      context.publicBaseUrl,
    ),
  )
}

async function adminDisconnectRazorpay(context: Context): Promise<Response> {
  const { error: adminError } = await context.asUser.rpc('platform_get_settings')
  if (adminError) return databaseFailure(adminError)

  const nowIso = new Date().toISOString()
  const { error: upsertError } = await context.asService.from('platform_integrations').upsert(
    {
      provider: 'razorpay',
      is_enabled: false,
      key_id: null,
      key_secret: null,
      webhook_secret: null,
      mode: null,
      connected_at: null,
      disconnected_at: nowIso,
      updated_at: nowIso,
      updated_by: context.user.id,
    },
    { onConflict: 'provider' },
  )
  if (upsertError) throw new Error('integration disconnect failed')

  await context.asService.from('platform_admin_events').insert({
    actor_id: context.user.id,
    event_type: 'integration_razorpay_disconnected',
    details: {},
  })

  return json(
    formatStatusResponse(
      {
        config: null,
        webhookSecret: '',
        source: 'none',
        keyIdMasked: null,
        connectedAt: null,
      },
      context.publicBaseUrl,
    ),
  )
}
