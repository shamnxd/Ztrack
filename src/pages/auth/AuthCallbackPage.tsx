import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { FullPageLoader } from '@/components/feedback/FullPageLoader'
import { Alert, Button, useToast } from '@/components/ui'
import { completeEmailVerification } from '@/features/auth/api'
import { useAuth } from '@/features/auth/auth-context'
import { AuthLayout } from '@/features/auth/components/AuthLayout'
import { clearPendingConfirmEmail } from '@/features/auth/confirm-email'
import { emailVerificationKeys } from '@/features/auth/verification-queries'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { useDocumentSeo } from '@/lib/seo/useDocumentSeo'
import { getSupabaseClient } from '@/lib/supabase/client'
import { toErrorMessage } from '@/lib/supabase/errors'

function readCallbackParams(
  search: string,
  hash: string,
): {
  code: string | null
  tokenHash: string | null
  type: string | null
  verifyEmail: boolean
  errorDescription: string | null
} {
  const query = new URLSearchParams(search)
  const hashParams = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash)
  const rawError =
    query.get('error_description') ??
    hashParams.get('error_description') ??
    query.get('error') ??
    hashParams.get('error')
  return {
    code: query.get('code'),
    tokenHash: query.get('token_hash'),
    type: query.get('type'),
    verifyEmail: query.get('verify_email') === '1',
    errorDescription: rawError ? rawError.replace(/\+/g, ' ') : null,
  }
}

/**
 * Landing point for email confirmation links.
 *
 * Handles Supabase PKCE code exchange or OTP token_hash verification, surfaces
 * link errors cleanly, and forwards confirmed users straight into onboarding or
 * their workspace.
 */
export function AuthCallbackPage() {
  const { t } = useAppTranslation()
  useDocumentSeo({ title: t('workspace.guards.completingSignIn'), noIndex: true })
  const { status, user } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const toast = useToast()
  const queryClient = useQueryClient()
  const params = useMemo(
    () => readCallbackParams(location.search, location.hash),
    [location.search, location.hash],
  )
  const [exchangeError, setExchangeError] = useState<string | null>(null)
  const [settledExchange, setSettledExchange] = useState(false)
  const verificationCompletedRef = useRef(false)

  const hasVerificationToken = Boolean((params.tokenHash && params.type) || params.code)
  const needsExchange =
    (status === 'unauthenticated' || params.verifyEmail) &&
    !params.errorDescription &&
    !settledExchange &&
    hasVerificationToken

  useEffect(() => {
    if (status !== 'authenticated' || needsExchange) return
    clearPendingConfirmEmail()

    if (!params.verifyEmail) {
      void navigate(paths.overview, { replace: true })
      return
    }
    if (verificationCompletedRef.current) return
    verificationCompletedRef.current = true

    void completeEmailVerification()
      .then(async () => {
        await queryClient.invalidateQueries({
          queryKey: emailVerificationKeys.byUser(user?.id ?? null),
        })
        toast.success(t('workspace.guards.emailVerified'))
      })
      .catch((cause) => {
        setExchangeError(toErrorMessage(cause))
      })
      .finally(() => {
        void navigate(paths.overview, { replace: true })
      })
  }, [status, needsExchange, params.verifyEmail, navigate, queryClient, toast, user?.id, t])

  useEffect(() => {
    const canExchange =
      (status === 'unauthenticated' || (status === 'authenticated' && params.verifyEmail)) &&
      !params.errorDescription &&
      hasVerificationToken
    if (!canExchange) return

    let cancelled = false
    const supabase = getSupabaseClient()

    if (params.tokenHash && params.type) {
      void supabase.auth
        .verifyOtp({
          token_hash: params.tokenHash,
          type: params.type as 'signup' | 'email' | 'recovery' | 'invite' | 'email_change',
        })
        .then(({ error }) => {
          if (!cancelled && error) setExchangeError(toErrorMessage(error))
        })
        .catch((cause) => {
          if (!cancelled) setExchangeError(toErrorMessage(cause))
        })
        .finally(() => {
          if (!cancelled) setSettledExchange(true)
        })
    } else if (params.code) {
      void supabase.auth
        .exchangeCodeForSession(params.code)
        .then(({ error }) => {
          if (cancelled || !error) return
          return supabase.auth.getSession().then(({ data }) => {
            if (!cancelled && !data.session) {
              setExchangeError(toErrorMessage(error))
            }
          })
        })
        .catch((cause) => {
          if (!cancelled) setExchangeError(toErrorMessage(cause))
        })
        .finally(() => {
          if (!cancelled) setSettledExchange(true)
        })
    }

    return () => {
      cancelled = true
    }
  }, [status, params, hasVerificationToken])

  if (status === 'loading' || needsExchange || (status === 'authenticated' && !exchangeError)) {
    return <FullPageLoader label="Confirming your account" />
  }

  const displayedError = params.errorDescription ?? exchangeError

  return (
    <AuthLayout
      title="This link did not work"
      description="Confirmation links expire and can only be used once."
      fullScreenOnMobile
      footer={
        <Link to={paths.signIn} className="text-brand-700 font-medium hover:underline">
          Back to sign in
        </Link>
      }
    >
      <Alert tone="caution" title="Try signing in">
        {displayedError
          ? displayedError
          : 'If you have already confirmed your address, sign in as normal. Otherwise request a new confirmation email.'}
      </Alert>
      <div className="mt-4 space-y-2">
        <Button
          variant="primary"
          size="lg"
          fullWidth
          className="rounded-full font-semibold"
          onClick={() => void navigate(paths.signIn)}
        >
          {t('common.signIn')}
        </Button>
        <Button
          variant="secondary"
          size="lg"
          fullWidth
          className="rounded-full font-semibold"
          onClick={() => void navigate(paths.confirmEmail)}
        >
          Resend confirmation email
        </Button>
      </div>
    </AuthLayout>
  )
}
