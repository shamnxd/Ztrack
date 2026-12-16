import { getSupabaseClient } from '@/lib/supabase/client'
import { AppError, toAppError } from '@/lib/supabase/errors'
import { invokeEdgeFunction } from '@/lib/supabase/invoke-function'

import type { EmailVerificationMethod } from '@/types/database'

import type { CreateOrganizationInput, SignInInput, SignUpInput } from './schemas'

/** Absolute URL Supabase should send the user back to after an email link. */
function redirectUrl(path: string): string {
  return new URL(path, window.location.origin).toString()
}

export interface SignupPolicy {
  readonly requireEmailVerification: boolean
  readonly emailVerificationMethod: EmailVerificationMethod
}

export interface EmailVerificationStatus {
  readonly email: string | null
  readonly verifiedAt: string | null
  readonly isVerified: boolean
}

/** Reads whether sign-ups currently require email confirmation. Defaults safely to true / otp. */
export async function getSignupPolicy(): Promise<SignupPolicy> {
  try {
    const supabase = getSupabaseClient()
    if (typeof supabase.rpc !== 'function') {
      return { requireEmailVerification: true, emailVerificationMethod: 'otp' }
    }
    const { data, error } = await supabase.rpc('auth_signup_policy')
    if (error) {
      return { requireEmailVerification: true, emailVerificationMethod: 'otp' }
    }
    const row = Array.isArray(data) ? data[0] : data
    return {
      requireEmailVerification: row?.require_email_verification ?? true,
      emailVerificationMethod: row?.email_verification_method === 'link' ? 'link' : 'otp',
    }
  } catch {
    return { requireEmailVerification: true, emailVerificationMethod: 'otp' }
  }
}

export interface SignUpResult {
  /** False when the deployment requires email confirmation before first sign-in. */
  readonly hasSession: boolean
  readonly email: string
  readonly emailVerificationMethod?: EmailVerificationMethod
}

/**
 * Creates an account.
 *
 * `returnTo` decides where the confirmation link lands. An invited person is
 * sent back to the acceptance route rather than to the generic callback, which
 * otherwise drops somebody who is joining an existing agency onto the screen
 * that offers to create a new one — the accidental second agency this product
 * goes out of its way to prevent. The database refuses to provision one for an
 * invited address either way; this is the half that decides what they SEE.
 *
 * Supabase ignores a `redirectTo` that is not in the project's allow-list and
 * falls back to the Site URL, so `/welcome` also carries a line pointing an
 * invited person back to their email. Neither depends on the other.
 */
export async function signUp(
  input: SignUpInput,
  returnTo = '/auth/callback',
): Promise<SignUpResult> {
  const supabase = getSupabaseClient()
  const policy = await getSignupPolicy()

  if (!policy.requireEmailVerification) {
    await invokeEdgeFunction<{ ok: true }>('auth-signup', {
      action: 'signup',
      fullName: input.fullName,
      email: input.email,
      password: input.password,
    })

    const { data: sessionData, error: signInError } = await supabase.auth.signInWithPassword({
      email: input.email,
      password: input.password,
    })
    if (signInError) throw toAppError(signInError)

    return {
      hasSession: sessionData.session !== null,
      email: input.email,
      emailVerificationMethod: policy.emailVerificationMethod,
    }
  }

  const { data, error } = await supabase.auth.signUp({
    email: input.email,
    password: input.password,
    options: {
      emailRedirectTo: redirectUrl(returnTo),
      // Read by the on_auth_user_created trigger, which creates the profile row.
      // Agency workspace details are captured afterwards once the user is signed in.
      data: {
        full_name: input.fullName,
      },
    },
  })

  if (error) throw toAppError(error)

  // When email confirmation is enabled, Supabase may return a user with empty
  // `identities` instead of throwing an error for an already-registered email.
  if (
    !data.session &&
    data.user &&
    Array.isArray(data.user.identities) &&
    data.user.identities.length === 0
  ) {
    throw new AppError('auth', 'An account already exists for this email address.', {
      code: 'user_already_exists',
    })
  }

  return {
    hasSession: data.session !== null,
    email: input.email,
    emailVerificationMethod: policy.emailVerificationMethod,
  }
}

export async function signIn(input: SignInInput): Promise<void> {
  const { error } = await getSupabaseClient().auth.signInWithPassword({
    email: input.email,
    password: input.password,
  })

  if (error) throw toAppError(error)
}

export async function requestPasswordReset(email: string): Promise<void> {
  const { error } = await getSupabaseClient().auth.resetPasswordForEmail(email, {
    redirectTo: redirectUrl('/auth/reset-password'),
  })

  if (error) throw toAppError(error)
}

export async function updatePassword(password: string): Promise<void> {
  const supabase = getSupabaseClient()
  const { error } = await supabase.auth.updateUser({ password })
  if (error) throw toAppError(error)
  // Revoke any other active sessions after a password change.
  await supabase.auth.signOut({ scope: 'others' }).catch(() => {})
}

export async function resendConfirmationEmail(email: string): Promise<void> {
  const { error } = await getSupabaseClient().auth.resend({
    type: 'signup',
    email,
    options: { emailRedirectTo: redirectUrl('/auth/callback') },
  })

  if (error) throw toAppError(error)
}

export async function verifySignupEmailCode(email: string, token: string): Promise<boolean> {
  const { data, error } = await getSupabaseClient().auth.verifyOtp({
    email: email.trim(),
    token: token.trim(),
    type: 'signup',
  })

  if (error) throw toAppError(error)
  return data.session !== null
}

export async function fetchMyEmailVerificationStatus(
  userId: string,
  fallbackEmail?: string | null,
): Promise<EmailVerificationStatus> {
  const { data, error } = await getSupabaseClient()
    .from('profiles')
    .select('email, email_verified_at')
    .eq('id', userId)
    .maybeSingle()

  if (error) throw toAppError(error)

  const verifiedAt = data?.email_verified_at ?? null
  return {
    email: data?.email ?? fallbackEmail ?? null,
    verifiedAt,
    isVerified: verifiedAt !== null,
  }
}

export async function sendAccountVerificationEmail(email: string): Promise<void> {
  const { error } = await getSupabaseClient().auth.signInWithOtp({
    email: email.trim(),
    options: {
      shouldCreateUser: false,
      emailRedirectTo: redirectUrl('/auth/callback?verify_email=1'),
    },
  })

  if (error) throw toAppError(error)
}

export async function completeEmailVerification(): Promise<string | null> {
  const { data, error } = await getSupabaseClient().rpc('complete_my_email_verification')
  if (error) throw toAppError(error)
  return data ?? null
}

export async function verifyAccountEmailCode(email: string, token: string): Promise<string | null> {
  const { error } = await getSupabaseClient().auth.verifyOtp({
    email: email.trim(),
    token: token.trim(),
    type: 'email',
  })
  if (error) throw toAppError(error)
  return completeEmailVerification()
}

/**
 * Creates an agency for a signed-in user who has no membership.
 *
 * Reached only from onboarding — the normal path provisions the agency during
 * sign-up. Calls the SECURITY DEFINER function so the organization, its owner
 * membership and its settings row are created together or not at all.
 */
export async function createOrganization(input: CreateOrganizationInput): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('create_organization', {
    p_name: input.organizationName,
    p_country: input.countryCode,
    p_currency: input.defaultCurrency,
    p_time_zone: input.timeZone,
    ...(input.locale ? { p_locale: input.locale } : {}),
  })

  if (error) throw toAppError(error)
  if (!data) throw new Error('The agency could not be created.')

  return data.id
}
