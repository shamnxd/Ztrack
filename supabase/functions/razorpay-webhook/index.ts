/**
 * Razorpay webhook for agency subscriptions.
 *
 * Deployed with verify_jwt = false: Razorpay is the caller and has no session.
 * The signature over the raw body stands in for the platform check — no valid
 * signature, no processing, no database write. Each event id is applied once.
 *
 * A subscription is only ever applied to the agency that started it: the
 * agency-subscription function records it as pending before Checkout opens, so
 * an event for a subscription this database does not know is ignored, never
 * attached to an agency from its notes.
 */

import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2'

import {
  cancelQuietly,
  createRazorpayClient,
  fromUnixSeconds,
  hmacSha256Hex,
  mapPaymentStatus,
  modeOfKey,
  notesTrialDays,
  readRazorpayConfig,
  resolveSubscriptionState,
  verifyWebhookSignature,
  type RazorpayConfig,
  type RazorpaySubscription,
} from '../_shared/razorpay.ts'

const SUBSCRIPTION_EVENTS = new Set([
  'subscription.authenticated',
  'subscription.activated',
  'subscription.charged',
  'subscription.pending',
  'subscription.halted',
  'subscription.paused',
  'subscription.resumed',
  'subscription.cancelled',
  'subscription.completed',
])

function reply(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

interface Entity {
  id?: unknown
  status?: unknown
  amount?: unknown
  currency?: unknown
  created_at?: unknown
  current_end?: unknown
  charge_at?: unknown
  subscription_id?: unknown
  error_description?: unknown
}

interface WebhookPayload {
  event?: unknown
  created_at?: unknown
  payload?: {
    subscription?: { entity?: Entity }
    payment?: { entity?: Entity }
    invoice?: { entity?: Entity }
  }
}

function str(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null
}

async function loadWebhookIntegration(
  asService: SupabaseClient,
): Promise<{ config: RazorpayConfig | null; webhookSecret: string }> {
  const { data } = await asService
    .from('platform_integrations')
    .select('is_enabled, key_id, key_secret, webhook_secret')
    .eq('provider', 'razorpay')
    .maybeSingle()

  if (data) {
    if (!data.is_enabled) return { config: null, webhookSecret: '' }
    const keyId = typeof data.key_id === 'string' ? data.key_id.trim() : ''
    const keySecret = typeof data.key_secret === 'string' ? data.key_secret.trim() : ''
    const webhookSecret = typeof data.webhook_secret === 'string' ? data.webhook_secret.trim() : ''
    const mode = modeOfKey(keyId)
    return {
      config: keyId && keySecret && mode ? { keyId, keySecret, mode } : null,
      webhookSecret,
    }
  }

  return {
    config: readRazorpayConfig((name) => Deno.env.get(name)),
    webhookSecret: (Deno.env.get('RAZORPAY_WEBHOOK_SECRET') ?? '').trim(),
  }
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') return reply(405, { ok: false })

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceKey) {
    return reply(503, { ok: false, error: 'not_configured' })
  }

  const asService = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const integration = await loadWebhookIntegration(asService)
  const webhookSecret = integration.webhookSecret
  if (!webhookSecret) {
    return reply(503, { ok: false, error: 'not_configured' })
  }

  const rawBody = await request.text()
  const valid = await verifyWebhookSignature(
    rawBody,
    request.headers.get('X-Razorpay-Signature'),
    webhookSecret,
  )
  if (!valid) return reply(401, { ok: false, error: 'invalid_signature' })

  let event: WebhookPayload
  try {
    event = JSON.parse(rawBody) as WebhookPayload
  } catch {
    return reply(400, { ok: false, error: 'malformed' })
  }

  const eventType = str(event.event) ?? 'unknown'
  const eventId =
    str(request.headers.get('X-Razorpay-Event-Id')) ??
    `body:${await hmacSha256Hex(webhookSecret, rawBody)}`

  const { data: claimed, error: claimError } = await asService.rpc(
    'platform_service_claim_webhook',
    { p_event_id: eventId.slice(0, 200), p_event_type: eventType },
  )
  if (claimError) return reply(500, { ok: false })
  if (claimed !== true) return reply(200, { ok: true, duplicate: true })

  try {
    await apply(asService, eventType, event, integration.config)
    return reply(200, { ok: true })
  } catch (error) {
    const category = error instanceof Error ? error.name : 'unknown'
    console.error(`razorpay-webhook ${eventType} failed: ${category}`)
    // Release the claim so Razorpay's retry is applied.
    await asService.from('platform_webhook_events').delete().eq('event_id', eventId.slice(0, 200))
    return reply(500, { ok: false })
  }
})

async function apply(
  asService: SupabaseClient,
  eventType: string,
  event: WebhookPayload,
  razorpayConfig: RazorpayConfig | null,
): Promise<void> {
  const subscription = event.payload?.subscription?.entity
  const payment = event.payload?.payment?.entity
  const invoice = event.payload?.invoice?.entity
  const subscriptionId =
    str(subscription?.id) ?? str(payment?.subscription_id) ?? str(invoice?.subscription_id)

  if (payment && str(payment.id)) {
    const status = mapPaymentStatus(str(payment.status) ?? '')
    if (status && typeof payment.amount === 'number' && str(payment.currency)) {
      const { error } = await asService.rpc('platform_service_record_payment', {
        p_razorpay_payment_id: str(payment.id),
        p_razorpay_subscription_id: subscriptionId,
        p_amount_minor: payment.amount,
        p_currency: str(payment.currency),
        p_status: status,
        p_paid_at: fromUnixSeconds(payment.created_at),
        p_failure_reason: str(payment.error_description),
      })
      if (error) throw new Error('payment write failed')
    }
  }

  if (!SUBSCRIPTION_EVENTS.has(eventType) || !subscription || !subscriptionId) return

  const startAt =
    typeof (subscription as { start_at?: unknown }).start_at === 'number'
      ? ((subscription as { start_at?: number }).start_at as number)
      : null
  const rawNotes = (subscription as { notes?: unknown }).notes
  const notes =
    rawNotes && typeof rawNotes === 'object' && !Array.isArray(rawNotes)
      ? (rawNotes as Record<string, string>)
      : null
  const { status, currentPeriodEnd } = resolveSubscriptionState(
    {
      id: subscriptionId,
      plan_id: '',
      status: str(subscription.status) ?? '',
      start_at: startAt,
      current_end: typeof subscription.current_end === 'number' ? subscription.current_end : null,
      charge_at: typeof subscription.charge_at === 'number' ? subscription.charge_at : null,
      notes,
    } as RazorpaySubscription,
    notesTrialDays(notes),
  )
  if (!status) return

  const { data, error } = await asService.rpc('platform_service_record_subscription', {
    p_organization_id: null,
    p_plan_id: null,
    p_razorpay_subscription_id: subscriptionId,
    p_status: status,
    p_current_period_end: currentPeriodEnd,
    p_event_at: fromUnixSeconds(event.created_at ?? subscription.created_at),
  })
  if (error) throw new Error('subscription write failed')

  const superseded = Array.isArray(data)
    ? (data[0] as { superseded_subscription_id?: string | null } | undefined)
        ?.superseded_subscription_id
    : null
  if (superseded && razorpayConfig) {
    await cancelQuietly(createRazorpayClient(razorpayConfig), superseded)
  }
}
