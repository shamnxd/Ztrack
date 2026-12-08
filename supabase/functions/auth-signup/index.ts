/**
 * Password sign-up when platform email verification is disabled by an admin.
 *
 * When `platform_settings.require_email_verification` is false, this endpoint
 * creates the Auth user with `email_confirm: true` (so Supabase GoTrue allows
 * an immediate sign-in session even if server-wide confirmations remain enabled)
 * and marks `profiles.email_verified_at = null` via service role so the user
 * sees an in-app notification reminding them to verify their email later.
 *
 * When `require_email_verification` is true, requests here are refused.
 */

import { createClient } from 'jsr:@supabase/supabase-js@2'

import { corsHeaders, serveWithCors } from '../_shared/cors.ts'

const signupHits = new Map<string, { count: number; resetAt: number }>()
const WINDOW_MS = 60_000
const MAX_PER_WINDOW = 10
const MAX_KEYS = 5_000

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

function callerKey(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for') ?? ''
  const hops = forwarded
    .split(',')
    .map((hop) => hop.trim())
    .filter(Boolean)
  return hops[hops.length - 1] || request.headers.get('cf-connecting-ip') || 'unknown'
}

function rateLimitAllowed(key: string, now: number): boolean {
  if (signupHits.size >= MAX_KEYS) {
    for (const [existing, entry] of signupHits) {
      if (entry.resetAt <= now) signupHits.delete(existing)
    }
    if (signupHits.size >= MAX_KEYS) return false
  }
  const entry = signupHits.get(key)
  if (!entry || entry.resetAt <= now) {
    signupHits.set(key, { count: 1, resetAt: now + WINDOW_MS })
    return true
  }
  entry.count += 1
  return entry.count <= MAX_PER_WINDOW
}

function passwordError(value: unknown): string | null {
  if (typeof value !== 'string' || value.length < 8) {
    return 'Use at least 8 characters for the password.'
  }
  if (value.length > 72) {
    return 'Password cannot be longer than 72 characters.'
  }
  if (!/[a-z]/.test(value) || !/[A-Z]/.test(value) || !/\d/.test(value) || !/[^A-Za-z0-9]/.test(value)) {
    return 'Password must include uppercase, lowercase, a number, and a symbol.'
  }
  return null
}

function isValidEmail(value: string): boolean {
  return value.length <= 320 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
}

Deno.serve(
  serveWithCors(
    async (request) => {
      if (request.method !== 'POST') return failure('malformed_request', 'Use POST.', 405)

      if (!rateLimitAllowed(callerKey(request), Date.now())) {
        return failure('rate_limited', 'Too many sign-up attempts. Wait a minute and try again.', 429)
      }

      const supabaseUrl = Deno.env.get('SUPABASE_URL')
      const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
      if (!supabaseUrl || !serviceKey) {
        return failure('not_configured', 'Sign-up service is not configured.', 500)
      }

      let body: Record<string, unknown>
      try {
        body = (await request.json()) as Record<string, unknown>
      } catch {
        return failure('malformed_request', 'That request could not be read.')
      }

      if (body.action !== 'signup') {
        return failure('malformed_request', 'Unsupported action.')
      }

      const fullName = typeof body.fullName === 'string' ? body.fullName.trim().slice(0, 120) : ''
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
      const password = body.password

      if (fullName.length < 2) {
        return failure('malformed_request', 'Enter your name.')
      }
      if (!isValidEmail(email)) {
        return failure('malformed_request', 'Enter a valid email address.')
      }
      const pwProblem = passwordError(password)
      if (pwProblem) {
        return failure('malformed_request', pwProblem)
      }

      const asService = createClient(supabaseUrl, serviceKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      })

      const policyResult = await asService.rpc('auth_signup_policy')
      if (policyResult.error) {
        return failure('unexpected', 'Could not verify sign-up configuration.', 500)
      }
      const policyRow = Array.isArray(policyResult.data) ? policyResult.data[0] : policyResult.data
      const requireVerification = Boolean(
        (policyRow as { require_email_verification?: boolean } | null)?.require_email_verification ?? true,
      )

      if (requireVerification) {
        return failure(
          'permission_denied',
          'Email verification is required for sign-up.',
          403,
        )
      }

      const created = await asService.auth.admin.createUser({
        email,
        password: password as string,
        email_confirm: true,
        user_metadata: { full_name: fullName },
      })

      if (created.error || !created.data.user) {
        const message = created.error?.message ?? ''
        if (/already|registered|exists/i.test(message)) {
          return failure('conflict', 'An account already exists for this email address.', 409)
        }
        return failure('unexpected', 'The account could not be created right now.', 500)
      }

      const markResult = await asService.rpc('auth_service_mark_email_unverified', {
        p_user_id: created.data.user.id,
      })
      if (markResult.error) {
        console.error('auth-signup failed to mark email unverified')
      }

      return json({ ok: true })
    },
    { 'Referrer-Policy': 'no-referrer' },
  ),
)
