// @vitest-environment node
/**
 * The Razorpay contract.
 *
 * A forged Checkout result or webhook is the one way a browser or a stranger
 * could put an agency on a paid plan without paying, so both signature checks
 * are attacked here: a valid signature passes, and a tampered message, a
 * tampered signature or the wrong secret each fail.
 */
import { createHmac } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it, vi } from 'vitest'

import { corsHeaders, serveWithCors } from '../functions/_shared/cors.ts'
import {
  cancelQuietly,
  createRazorpayClient,
  fromUnixSeconds,
  mapPaymentStatus,
  mapSubscriptionStatus,
  maskRazorpayKeyId,
  notesTrialDays,
  readRazorpayConfig,
  resolveSubscriptionState,
  timingSafeEqual,
  verifyCheckoutSignature,
  verifyWebhookSignature,
} from '../functions/_shared/razorpay.ts'
import { sanitizeRpcMessage } from '../functions/_shared/safe-error.ts'

const KEY_SECRET = 'key_secret_for_tests'
const WEBHOOK_SECRET = 'webhook_secret_for_tests'

function sign(secret: string, message: string): string {
  return createHmac('sha256', secret).update(message).digest('hex')
}

describe('Checkout signature', () => {
  const paymentId = 'pay_29QQoUBi66xm2f'
  const subscriptionId = 'sub_00000000000001'
  const signature = sign(KEY_SECRET, `${paymentId}|${subscriptionId}`)

  it('accepts the signature Razorpay computes', async () => {
    await expect(
      verifyCheckoutSignature({ paymentId, subscriptionId, signature, keySecret: KEY_SECRET }),
    ).resolves.toBe(true)
  })

  it('refuses another subscription, a tampered signature and the wrong secret', async () => {
    await expect(
      verifyCheckoutSignature({
        paymentId,
        subscriptionId: 'sub_00000000000002',
        signature,
        keySecret: KEY_SECRET,
      }),
    ).resolves.toBe(false)
    await expect(
      verifyCheckoutSignature({
        paymentId,
        subscriptionId,
        signature: `${signature.slice(0, -1)}${signature.endsWith('0') ? '1' : '0'}`,
        keySecret: KEY_SECRET,
      }),
    ).resolves.toBe(false)
    await expect(
      verifyCheckoutSignature({ paymentId, subscriptionId, signature, keySecret: 'other' }),
    ).resolves.toBe(false)
    await expect(
      verifyCheckoutSignature({ paymentId, subscriptionId, signature: '', keySecret: KEY_SECRET }),
    ).resolves.toBe(false)
  })
})

describe('webhook signature', () => {
  const body = JSON.stringify({
    event: 'subscription.charged',
    payload: { subscription: { entity: { id: 'sub_1', status: 'active' } } },
  })
  const signature = sign(WEBHOOK_SECRET, body)

  it('accepts the raw body Razorpay signed', async () => {
    await expect(verifyWebhookSignature(body, signature, WEBHOOK_SECRET)).resolves.toBe(true)
  })

  it('refuses a changed body, a missing signature and the wrong secret', async () => {
    await expect(
      verifyWebhookSignature(body.replace('active', 'halted'), signature, WEBHOOK_SECRET),
    ).resolves.toBe(false)
    await expect(verifyWebhookSignature(body, null, WEBHOOK_SECRET)).resolves.toBe(false)
    await expect(verifyWebhookSignature(body, signature, 'other')).resolves.toBe(false)
    await expect(verifyWebhookSignature(body, signature, '')).resolves.toBe(false)
  })

  it('compares in constant time over equal lengths only', () => {
    expect(timingSafeEqual('abc', 'abc')).toBe(true)
    expect(timingSafeEqual('abc', 'abd')).toBe(false)
    expect(timingSafeEqual('abc', 'abcd')).toBe(false)
  })
})

describe('status mapping', () => {
  it('maps every Razorpay subscription status onto the platform statuses', () => {
    expect(mapSubscriptionStatus('created')).toBe('incomplete')
    expect(mapSubscriptionStatus('authenticated')).toBe('incomplete')
    expect(mapSubscriptionStatus('active')).toBe('active')
    expect(mapSubscriptionStatus('pending')).toBe('past_due')
    expect(mapSubscriptionStatus('halted')).toBe('unpaid')
    expect(mapSubscriptionStatus('paused')).toBe('unpaid')
    expect(mapSubscriptionStatus('cancelled')).toBe('canceled')
    expect(mapSubscriptionStatus('completed')).toBe('canceled')
    expect(mapSubscriptionStatus('something_new')).toBeNull()
  })

  it('keeps known payment statuses and drops unknown ones', () => {
    expect(mapPaymentStatus('captured')).toBe('captured')
    expect(mapPaymentStatus('failed')).toBe('failed')
    expect(mapPaymentStatus('weird')).toBeNull()
  })

  it('reads Razorpay timestamps as seconds', () => {
    expect(fromUnixSeconds(1_700_000_000)).toBe('2023-11-14T22:13:20.000Z')
    expect(fromUnixSeconds(null)).toBeNull()
    expect(fromUnixSeconds(0)).toBeNull()
  })
})

describe('configuration', () => {
  it('needs both halves of a recognisable key pair', () => {
    const env = (values: Record<string, string>) => (name: string) => values[name]
    expect(readRazorpayConfig(env({}))).toBeNull()
    expect(readRazorpayConfig(env({ RAZORPAY_KEY_ID: 'rzp_test_abc' }))).toBeNull()
    expect(
      readRazorpayConfig(env({ RAZORPAY_KEY_ID: 'pk_abc', RAZORPAY_KEY_SECRET: 's' })),
    ).toBeNull()
    expect(
      readRazorpayConfig(env({ RAZORPAY_KEY_ID: 'rzp_live_abc', RAZORPAY_KEY_SECRET: 's' })),
    ).toEqual({ keyId: 'rzp_live_abc', keySecret: 's', mode: 'live' })
  })
})

describe('client', () => {
  const config = { keyId: 'rzp_test_abc', keySecret: 'secret', mode: 'test' as const }

  it('creates a subscription with basic auth and the agency in its notes', async () => {
    const fetchImpl = vi.fn(async () =>
      Promise.resolve(new Response(JSON.stringify({ id: 'sub_1', status: 'created' }))),
    )
    const client = createRazorpayClient(config, fetchImpl)

    await client.createSubscription({
      razorpayPlanId: 'plan_1',
      interval: 'month',
      organizationId: 'org-1',
      platformPlanId: 'plan-uuid',
    })

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://api.razorpay.com/v1/subscriptions')
    expect((init.headers as Record<string, string>).Authorization).toBe(
      `Basic ${btoa('rzp_test_abc:secret')}`,
    )
    expect(JSON.parse(init.body as string)).toMatchObject({
      plan_id: 'plan_1',
      total_count: 120,
      notes: { organization_id: 'org-1', platform_plan_id: 'plan-uuid' },
    })
  })

  it('reports a Razorpay error with its description', async () => {
    const client = createRazorpayClient(config, async () =>
      Promise.resolve(
        new Response(
          JSON.stringify({ error: { description: 'The api key provided is invalid' } }),
          {
            status: 401,
          },
        ),
      ),
    )
    await expect(client.fetchSubscription('sub_1')).rejects.toThrow(/api key provided is invalid/)
  })

  it('treats cancelling an already cancelled subscription as done', async () => {
    let call = 0
    const client = createRazorpayClient(config, async () => {
      call += 1
      return Promise.resolve(
        call === 1
          ? new Response(JSON.stringify({ error: { description: 'already cancelled' } }), {
              status: 400,
            })
          : new Response(JSON.stringify({ id: 'sub_1', status: 'cancelled' })),
      )
    })
    await expect(cancelQuietly(client, 'sub_1')).resolves.toBeUndefined()
  })
})

describe('Edge Function hardening contracts', () => {
  it('sanitizes raw Postgres errors while preserving safe domain messages', () => {
    expect(
      sanitizeRpcMessage(
        { code: '42501', message: 'new row violates row-level security policy for table "x"' },
        'Fallback',
      ),
    ).toBe('You do not have permission to do that.')

    expect(
      sanitizeRpcMessage(
        { code: 'P0002', message: 'column "secret" of relation "platform_plans" does not exist' },
        'Fallback',
      ),
    ).toBe('That record could not be found.')

    expect(
      sanitizeRpcMessage(
        { code: '42501', message: 'The last admin account cannot be removed.' },
        'Fallback',
      ),
    ).toBe('The last admin account cannot be removed.')
  })

  it('uses APP_ORIGIN for CORS allowlists and falls back to * when unset', async () => {
    const previous = process.env.APP_ORIGIN
    try {
      delete process.env.APP_ORIGIN
      expect(corsHeaders()['Access-Control-Allow-Origin']).toBe('*')
      expect(corsHeaders()['X-Content-Type-Options']).toBe('nosniff')

      process.env.APP_ORIGIN = 'https://app.example.com, https://admin.example.com/'
      const matched = corsHeaders({}, 'https://admin.example.com')
      expect(matched['Access-Control-Allow-Origin']).toBe('https://admin.example.com')
      expect(matched.Vary).toBe('Origin')

      const unmatched = corsHeaders({}, 'https://evil.example.com')
      expect(unmatched['Access-Control-Allow-Origin']).toBe('https://app.example.com')

      const handler = serveWithCors(
        () => Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 })),
        { 'Referrer-Policy': 'no-referrer' },
      )
      const res = await handler(
        new Request('https://fn.example.com', {
          method: 'POST',
          headers: { origin: 'https://admin.example.com' },
        }),
      )
      expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://admin.example.com')
      expect(res.headers.get('Referrer-Policy')).toBe('no-referrer')
      expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff')
    } finally {
      if (previous === undefined) delete process.env.APP_ORIGIN
      else process.env.APP_ORIGIN = previous
    }
  })

  it('checks admin status before service-role calls in platform-admins', () => {
    const src = readFileSync(
      path.resolve(
        path.dirname(fileURLToPath(import.meta.url)),
        '../functions/platform-admins/index.ts',
      ),
      'utf8',
    )
    expect(src.indexOf("rpc('platform_list_admins')")).toBeLessThan(
      src.indexOf('createClient(supabaseUrl, serviceKey'),
    )
    expect(src).toContain('requestedUserId !== callerId')
    expect(src).toContain('signInWithPassword')
    expect(src).toContain('admin.signOut(')
    expect(src).toContain('rollback.error')
  })

  it('keeps verify replay-safe and validates adminChange before cancelling in agency-subscription', () => {
    const src = readFileSync(
      path.resolve(
        path.dirname(fileURLToPath(import.meta.url)),
        '../functions/agency-subscription/index.ts',
      ),
      'utf8',
    )
    const verifyFn = src.slice(src.indexOf('async function verify('))
    expect(verifyFn).toContain("current?.status !== 'incomplete'")
    expect(verifyFn).toContain('if (mapped === null)')

    const adminChangeFn = src.slice(src.indexOf('async function adminChange('))
    expect(adminChangeFn.indexOf('ADMIN_STATUSES.has(status)')).toBeLessThan(
      adminChangeFn.indexOf('cancelAtRazorpay('),
    )
  })

  it('supports recurring free trials via start_at and masks key ids', async () => {
    expect(maskRazorpayKeyId('rzp_live_1234567890abcd')).toBe('rzp_live_••••abcd')

    let sentBody = ''
    const fetchMock = vi.fn((_input: string, init?: RequestInit) => {
      sentBody = typeof init?.body === 'string' ? init.body : ''
      return Promise.resolve(
        new Response(
          JSON.stringify({
            id: 'sub_trial_1',
            plan_id: 'plan_1',
            status: 'authenticated',
            start_at: 1_800_000_000,
          }),
          { status: 200 },
        ),
      )
    })

    const client = createRazorpayClient(
      { keyId: 'rzp_test_abc12345', keySecret: 'secret', mode: 'test' },
      fetchMock,
    )
    const created = await client.createSubscription({
      razorpayPlanId: 'plan_1',
      interval: 'month',
      organizationId: 'org-1',
      platformPlanId: 'pp-1',
      trialDays: 14,
      startAtSeconds: 1_800_000_000,
    })

    expect(JSON.parse(sentBody)).toMatchObject({
      plan_id: 'plan_1',
      start_at: 1_800_000_000,
      notes: { organization_id: 'org-1', platform_plan_id: 'pp-1', trial_days: '14' },
    })

    const resolved = resolveSubscriptionState(created, 14, 1_799_000_000 * 1000)
    expect(resolved.status).toBe('trialing')
    expect(resolved.currentPeriodEnd).toBe(new Date(1_800_000_000 * 1000).toISOString())
  })

  it('supports cancel_at_cycle_end when canceling Razorpay subscriptions and enforces trial/mode guards', async () => {
    const cancelBodies: string[] = []
    const client = createRazorpayClient(
      { keyId: 'rzp_test_abc12345', keySecret: 'secret', mode: 'test' },
      (_input, init) => {
        cancelBodies.push(typeof init?.body === 'string' ? init.body : '')
        return Promise.resolve(
          new Response(JSON.stringify({ id: 'sub_1', status: 'active' }), { status: 200 }),
        )
      },
    )

    await client.cancelSubscription('sub_1', { cancelAtCycleEnd: true })
    await client.cancelSubscription('sub_1')

    expect(JSON.parse(cancelBodies[0]!)).toEqual({ cancel_at_cycle_end: 1 })
    expect(JSON.parse(cancelBodies[1]!)).toEqual({ cancel_at_cycle_end: 0 })

    const src = readFileSync(
      path.join(path.dirname(fileURLToPath(import.meta.url)), '../functions/agency-subscription/index.ts'),
      'utf8',
    )
    expect(src).toContain('plan.razorpay_mode === mode')
    expect(src).toContain('current?.trial_used_at ? 0')
    expect(src).toContain("action === 'dismiss-pending'")
    expect(src).toContain('cancelAtCycleEnd: true')
    expect(src).toContain('effectiveTrialDaysFor')
    expect(src).toContain('const isCurrent =')

    const webhookSrc = readFileSync(
      path.join(path.dirname(fileURLToPath(import.meta.url)), '../functions/razorpay-webhook/index.ts'),
      'utf8',
    )
    expect(webhookSrc).toContain("'subscription.paused'")
    expect(webhookSrc).toContain("'subscription.resumed'")
    expect(webhookSrc).toContain("'subscription.completed'")
    expect(webhookSrc).toContain('notesTrialDays')
  })

  it('parses trial_days notes safely and ignores trial flags once Razorpay subscription becomes active', () => {
    expect(notesTrialDays({ trial_days: '7' })).toBe(7)
    expect(notesTrialDays({ trial_days: 14 })).toBe(14)
    expect(notesTrialDays({ trial_days: '0' })).toBe(0)
    expect(notesTrialDays(null)).toBe(0)

    const resolvedActive = resolveSubscriptionState(
      {
        id: 'sub_after_trial',
        plan_id: 'plan_1',
        status: 'active',
        current_end: 1_802_678_400,
        notes: { trial_days: '7' },
      },
      7,
    )
    expect(resolvedActive.status).toBe('active')
    expect(resolvedActive.currentPeriodEnd).toBe(new Date(1_802_678_400 * 1000).toISOString())
  })
})
