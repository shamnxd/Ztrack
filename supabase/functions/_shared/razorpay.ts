/**
 * Razorpay, for agency subscriptions.
 *
 * Runtime-independent on purpose: Web Crypto and fetch only, so the same code
 * runs in the Edge Functions and in supabase/tests/razorpay-contract.test.ts.
 *
 * Two signatures matter and both are checked here, never trusted from a
 * browser:
 *   - Checkout hands back razorpay_signature = HMAC-SHA256 of
 *     "<payment_id>|<subscription_id>", keyed with the key secret.
 *   - Webhooks carry X-Razorpay-Signature = HMAC-SHA256 of the raw body, keyed
 *     with the webhook secret.
 */

/** Mirrors public.subscription_status, restricted to what Razorpay can produce. */
export type SubscriptionStatus =
  | 'incomplete'
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'unpaid'
  | 'canceled'

export type RazorpayMode = 'test' | 'live'

export interface RazorpayConfig {
  readonly keyId: string
  readonly keySecret: string
  readonly mode: RazorpayMode
}

/**
 * Razorpay's subscription statuses onto the platform's. Null for a status this
 * code does not know, so an unknown value is ignored rather than guessed at.
 */
export function mapSubscriptionStatus(
  status: string,
  options?: { inTrial?: boolean },
): SubscriptionStatus | null {
  switch (status) {
    case 'created':
      return 'incomplete'
    case 'authenticated':
      return options?.inTrial ? 'trialing' : 'incomplete'
    case 'active':
      return 'active'
    case 'pending':
      return 'past_due'
    case 'halted':
    case 'paused':
      return 'unpaid'
    case 'cancelled':
    case 'completed':
    case 'expired':
      return 'canceled'
    default:
      return null
  }
}

/** Razorpay payment statuses onto platform_payments.status. */
export function mapPaymentStatus(
  status: string,
): 'created' | 'authorized' | 'captured' | 'failed' | 'refunded' | null {
  switch (status) {
    case 'created':
    case 'authorized':
    case 'captured':
    case 'failed':
    case 'refunded':
      return status
    default:
      return null
  }
}

export function modeOfKey(keyId: string): RazorpayMode | null {
  if (keyId.startsWith('rzp_test_')) return 'test'
  if (keyId.startsWith('rzp_live_')) return 'live'
  return null
}

/** The key pair from the environment, or null when either half is missing or malformed. */
export function readRazorpayConfig(
  read: (name: string) => string | undefined,
): RazorpayConfig | null {
  const keyId = (read('RAZORPAY_KEY_ID') ?? '').trim()
  const keySecret = (read('RAZORPAY_KEY_SECRET') ?? '').trim()
  const mode = modeOfKey(keyId)
  if (!keyId || !keySecret || !mode) return null
  return { keyId, keySecret, mode }
}

const encoder = new TextEncoder()

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(message))
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, '0')).join(
    '',
  )
}

/** Compares two strings in time that depends only on their length. */
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let difference = 0
  for (let index = 0; index < a.length; index += 1) {
    difference |= a.charCodeAt(index) ^ b.charCodeAt(index)
  }
  return difference === 0
}

export async function verifyCheckoutSignature(input: {
  paymentId: string
  subscriptionId: string
  signature: string
  keySecret: string
}): Promise<boolean> {
  if (!input.paymentId || !input.subscriptionId || !input.signature || !input.keySecret) {
    return false
  }
  const expected = await hmacSha256Hex(
    input.keySecret,
    `${input.paymentId}|${input.subscriptionId}`,
  )
  return timingSafeEqual(expected, input.signature.trim().toLowerCase())
}

export async function verifyWebhookSignature(
  rawBody: string,
  signature: string | null,
  webhookSecret: string,
): Promise<boolean> {
  if (!signature || !webhookSecret) return false
  const expected = await hmacSha256Hex(webhookSecret, rawBody)
  return timingSafeEqual(expected, signature.trim().toLowerCase())
}

/** A Unix timestamp from Razorpay as ISO 8601, or null. */
export function fromUnixSeconds(value: unknown): string | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? new Date(value * 1000).toISOString()
    : null
}

export function periodOf(interval: string): 'monthly' | 'yearly' {
  return interval === 'year' ? 'yearly' : 'monthly'
}

/** How many charges a subscription runs for before Razorpay completes it. */
export function totalCountOf(interval: string): number {
  return interval === 'year' ? 10 : 120
}

export class RazorpayError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
    this.name = 'RazorpayError'
  }
}

export interface RazorpaySubscription {
  id: string
  plan_id: string
  status: string
  start_at?: number | null
  current_end?: number | null
  charge_at?: number | null
  notes?: Record<string, string> | null
}

/**
 * Resolves the platform subscription status and period/trial end timestamp
 * from a Razorpay subscription payload.
 */
export function notesTrialDays(notes: Record<string, unknown> | null | undefined): number {
  const raw =
    typeof notes?.trial_days === 'string' || typeof notes?.trial_days === 'number'
      ? Number(notes.trial_days)
      : 0
  return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0
}

export function resolveSubscriptionState(
  subscription: RazorpaySubscription,
  trialDays = 0,
  nowMs = Date.now(),
): { status: SubscriptionStatus | null; currentPeriodEnd: string | null } {
  const startAtMs =
    typeof subscription.start_at === 'number' && Number.isFinite(subscription.start_at)
      ? subscription.start_at * 1000
      : 0
  const inTrial = subscription.status === 'authenticated' && (trialDays > 0 || startAtMs > nowMs)
  const status = mapSubscriptionStatus(subscription.status, { inTrial })
  const currentPeriodEnd = inTrial
    ? fromUnixSeconds(subscription.start_at ?? subscription.charge_at ?? subscription.current_end)
    : fromUnixSeconds(subscription.current_end ?? subscription.charge_at)
  return { status, currentPeriodEnd }
}

export function maskRazorpayKeyId(keyId: string | null | undefined): string | null {
  const trimmed = (keyId ?? '').trim()
  if (!trimmed) return null
  if (trimmed.length <= 12) return `${trimmed.slice(0, 4)}••••`
  return `${trimmed.slice(0, 9)}••••${trimmed.slice(-4)}`
}

export interface RazorpayPayment {
  id: string
  amount: number
  currency: string
  status: string
  created_at?: number
  error_description?: string | null
}

export interface RazorpayPlan {
  id: string
}

export interface RazorpayInvoice {
  id: string
  status?: string | null
  subscription_id?: string | null
  payment_id?: string | null
  amount?: number | null
  amount_paid?: number | null
  currency?: string | null
  paid_at?: number | null
  created_at?: number | null
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>

export function createRazorpayClient(config: RazorpayConfig, fetchImpl: Fetch = fetch) {
  const authorization = `Basic ${btoa(`${config.keyId}:${config.keySecret}`)}`

  async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const response = await fetchImpl(`https://api.razorpay.com/v1${path}`, {
      method,
      headers: {
        Authorization: authorization,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const payload = (await response.json().catch(() => null)) as
      (T & { error?: { description?: string } }) | null
    if (!response.ok || payload === null) {
      throw new RazorpayError(
        payload?.error?.description ?? `Razorpay answered ${response.status}.`,
        response.status,
      )
    }
    return payload
  }

  return {
    createPlan(input: {
      interval: string
      name: string
      description: string | null
      amountMinor: number
      currency: string
      platformPlanId: string
    }): Promise<RazorpayPlan> {
      return call<RazorpayPlan>('POST', '/plans', {
        period: periodOf(input.interval),
        interval: 1,
        item: {
          name: input.name,
          amount: input.amountMinor,
          currency: input.currency,
          ...(input.description ? { description: input.description } : {}),
        },
        notes: { platform_plan_id: input.platformPlanId },
      })
    },

    createSubscription(input: {
      razorpayPlanId: string
      interval: string
      organizationId: string
      platformPlanId: string
      trialDays?: number
      startAtSeconds?: number
    }): Promise<RazorpaySubscription> {
      const trialDays = Math.max(0, Math.round(input.trialDays ?? 0))
      const startAt =
        input.startAtSeconds ??
        (trialDays > 0 ? Math.floor(Date.now() / 1000) + trialDays * 86_400 : undefined)
      return call<RazorpaySubscription>('POST', '/subscriptions', {
        plan_id: input.razorpayPlanId,
        total_count: totalCountOf(input.interval),
        customer_notify: 1,
        ...(startAt ? { start_at: startAt } : {}),
        notes: {
          organization_id: input.organizationId,
          platform_plan_id: input.platformPlanId,
          ...(trialDays > 0 ? { trial_days: String(trialDays) } : {}),
        },
      })
    },

    verifyCredentials(): Promise<{ items?: unknown[] }> {
      return call<{ items?: unknown[] }>('GET', '/plans?count=1')
    },

    fetchSubscription(id: string): Promise<RazorpaySubscription> {
      return call<RazorpaySubscription>('GET', `/subscriptions/${encodeURIComponent(id)}`)
    },

    cancelSubscription(
      id: string,
      options?: { cancelAtCycleEnd?: boolean },
    ): Promise<RazorpaySubscription> {
      return call<RazorpaySubscription>('POST', `/subscriptions/${encodeURIComponent(id)}/cancel`, {
        cancel_at_cycle_end: options?.cancelAtCycleEnd ? 1 : 0,
      })
    },

    fetchPayment(id: string): Promise<RazorpayPayment> {
      return call<RazorpayPayment>('GET', `/payments/${encodeURIComponent(id)}`)
    },

    fetchSubscriptionInvoices(subscriptionId: string): Promise<{ items?: RazorpayInvoice[] }> {
      return call<{ items?: RazorpayInvoice[] }>(
        'GET',
        `/invoices?subscription_id=${encodeURIComponent(subscriptionId)}`,
      )
    },
  }
}

export type RazorpayClient = ReturnType<typeof createRazorpayClient>

/**
 * Cancels a subscription, treating "already cancelled" as success: Razorpay
 * answers 400 for a subscription that cannot be cancelled any more.
 */
export async function cancelQuietly(
  client: RazorpayClient,
  id: string,
  options?: { cancelAtCycleEnd?: boolean },
): Promise<void> {
  try {
    await client.cancelSubscription(id, options)
  } catch (error) {
    if (error instanceof RazorpayError && error.status === 400) {
      const current = await client.fetchSubscription(id).catch(() => null)
      if (current && mapSubscriptionStatus(current.status) === 'canceled') return
      // A subscription nobody paid for cannot be cancelled; it expires unpaid.
      if (current?.status === 'created') return
    }
    throw error
  }
}
