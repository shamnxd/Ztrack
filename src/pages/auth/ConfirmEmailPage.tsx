import { MailCheck } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { FullPageLoader } from '@/components/feedback/FullPageLoader'
import { Alert, Button, Field, Input, useToast } from '@/components/ui'
import {
  getSignupPolicy,
  resendConfirmationEmail,
  verifySignupEmailCode,
} from '@/features/auth/api'
import { useAuth } from '@/features/auth/auth-context'
import { AuthLayout } from '@/features/auth/components/AuthLayout'
import {
  clearPendingConfirmEmail,
  readPendingConfirmEmail,
  rememberPendingConfirmEmail,
} from '@/features/auth/confirm-email'
import { useResendCooldown } from '@/features/auth/use-resend-cooldown'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { useDocumentSeo } from '@/lib/seo/useDocumentSeo'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { EmailVerificationMethod } from '@/types/database'

/**
 * Shown after sign-up when the deployment requires email confirmation.
 *
 * Supports both OTP code verification (`email_verification_method = 'otp'`)
 * and confirmation link flow (`'link'`), while persisting the target email
 * across reloads and auto-advancing once confirmation establishes a session.
 */
export function ConfirmEmailPage() {
  const { t } = useAppTranslation()
  useDocumentSeo({ title: t('auth.confirmEmail.seoTitle'), noIndex: true })
  const { status } = useAuth()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const toast = useToast()

  const state = location.state as {
    email?: string
    verificationMethod?: EmailVerificationMethod
  } | null
  const initialEmail =
    state?.email?.trim() || searchParams.get('email')?.trim() || readPendingConfirmEmail() || ''

  const [verificationMethod, setVerificationMethod] = useState<EmailVerificationMethod>(
    state?.verificationMethod === 'link' ? 'link' : 'otp',
  )
  const [emailInput, setEmailInput] = useState(initialEmail)
  const [confirmedTargetEmail, setConfirmedTargetEmail] = useState(initialEmail)
  const [isEditingEmail, setIsEditingEmail] = useState(!initialEmail)
  const [otpCode, setOtpCode] = useState('')
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false)
  const [isResending, setIsResending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { secondsRemaining, isCoolingDown, startCooldown } = useResendCooldown(60)

  useEffect(() => {
    if (initialEmail) {
      rememberPendingConfirmEmail(initialEmail)
    }
  }, [initialEmail])

  useEffect(() => {
    if (state?.verificationMethod) return
    let active = true
    void getSignupPolicy().then((policy) => {
      if (active) {
        setVerificationMethod(policy.emailVerificationMethod)
      }
    })
    return () => {
      active = false
    }
  }, [state?.verificationMethod])

  useEffect(() => {
    if (status === 'authenticated') {
      clearPendingConfirmEmail()
      void navigate(paths.overview, { replace: true })
    }
  }, [status, navigate])

  if (status === 'authenticated') {
    return <FullPageLoader label={t('auth.confirmEmail.redirecting')} />
  }

  const submitResend = async (targetRaw: string) => {
    const target = targetRaw.trim()
    if (!target) {
      setError(t('auth.confirmEmail.enterEmailError'))
      return
    }
    if (isResending || (isCoolingDown && target === confirmedTargetEmail)) {
      return
    }
    setIsResending(true)
    setError(null)

    try {
      await resendConfirmationEmail(target)
      rememberPendingConfirmEmail(target)
      setConfirmedTargetEmail(target)
      setEmailInput(target)
      setIsEditingEmail(false)
      startCooldown()
      toast.success(
        t('auth.confirmEmail.toastTitle'),
        t('auth.confirmEmail.toastBody', { email: target }),
      )
    } catch (cause) {
      setError(toErrorMessage(cause))
    } finally {
      setIsResending(false)
    }
  }

  const handleOtpSubmit = async (event: FormEvent) => {
    event.preventDefault()
    const target = confirmedTargetEmail.trim()
    if (!target) {
      setError(t('auth.confirmEmail.enterEmailError'))
      setIsEditingEmail(true)
      return
    }
    const trimmedCode = otpCode.trim()
    if (trimmedCode.length < 6) {
      setError(t('auth.confirmEmail.otpRequiredError'))
      return
    }
    if (isVerifyingOtp) return
    setIsVerifyingOtp(true)
    setError(null)

    try {
      const hasSession = await verifySignupEmailCode(target, trimmedCode)
      clearPendingConfirmEmail()
      if (hasSession) {
        toast.success(
          t('auth.confirmEmail.verifiedToastTitle'),
          t('auth.confirmEmail.verifiedToastBody'),
        )
        void navigate(paths.overview, { replace: true })
      } else {
        toast.success(
          t('auth.confirmEmail.verifiedToastTitle'),
          t('auth.confirmEmail.verifiedSignInHint'),
        )
        void navigate(paths.signIn, { replace: true })
      }
    } catch (cause) {
      setError(toErrorMessage(cause))
    } finally {
      setIsVerifyingOtp(false)
    }
  }

  const handleFormSubmit = (event: FormEvent) => {
    event.preventDefault()
    void submitResend(emailInput)
  }

  const isOtpMode = verificationMethod === 'otp'

  return (
    <AuthLayout
      title={t('auth.confirmEmail.title')}
      fullScreenOnMobile
      description={
        confirmedTargetEmail ? (
          <>
            {isOtpMode ? t('auth.confirmEmail.sentOtpPrefix') : t('auth.confirmEmail.sentPrefix')}{' '}
            <span className="text-ink font-medium">{confirmedTargetEmail}</span>.{' '}
            {isOtpMode ? t('auth.confirmEmail.sentOtpSuffix') : t('auth.confirmEmail.sentSuffix')}
          </>
        ) : (
          t('auth.confirmEmail.fallbackDesc')
        )
      }
      footer={
        <div className="space-y-1.5">
          <div>
            <Link to={paths.signIn} className="text-brand-700 font-medium hover:underline">
              {t('common.backToSignIn')}
            </Link>
          </div>
          {!confirmedTargetEmail ? (
            <p className="text-ink-subtle text-[0.75rem]">
              {t('auth.confirmEmail.wrongEmail')}{' '}
              <Link to={paths.signUp} className="text-brand-700 font-medium hover:underline">
                {t('auth.signIn.createAccountLink')}
              </Link>
            </p>
          ) : null}
        </div>
      }
    >
      <div className="space-y-4">
        {error ? <Alert tone="critical">{error}</Alert> : null}

        {isEditingEmail ? (
          <form onSubmit={handleFormSubmit} className="space-y-3" noValidate>
            <Field label={t('auth.confirmEmail.workEmailLabel')} required>
              <Input
                type="email"
                autoComplete="email"
                dir="ltr"
                placeholder={t('auth.signIn.emailPlaceholder')}
                value={emailInput}
                onChange={(event) => setEmailInput(event.target.value)}
              />
            </Field>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button
                type="submit"
                variant="secondary"
                size="lg"
                fullWidth
                isLoading={isResending}
                className="rounded-full font-semibold"
              >
                {t('auth.confirmEmail.sendLink')}
              </Button>
              {confirmedTargetEmail ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="lg"
                  className="rounded-full"
                  onClick={() => {
                    setEmailInput(confirmedTargetEmail)
                    setIsEditingEmail(false)
                    setError(null)
                  }}
                >
                  {t('common.cancel')}
                </Button>
              ) : null}
            </div>
          </form>
        ) : (
          <>
            {isOtpMode ? (
              <form
                onSubmit={(event) => void handleOtpSubmit(event)}
                className="space-y-3"
                noValidate
              >
                <Field label={t('auth.confirmEmail.otpCodeLabel')} required>
                  <Input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={8}
                    dir="ltr"
                    className="text-center font-mono text-base tracking-widest"
                    placeholder={t('auth.confirmEmail.otpPlaceholder')}
                    value={otpCode}
                    onChange={(event) => setOtpCode(event.target.value)}
                  />
                </Field>
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  fullWidth
                  isLoading={isVerifyingOtp}
                  className="rounded-full font-semibold"
                >
                  {t('auth.confirmEmail.verifyCodeButton')}
                </Button>
              </form>
            ) : null}

            <div className="border-line bg-surface-inset/70 flex items-start gap-3 rounded-xl border p-4">
              <MailCheck className="text-brand-600 mt-0.5 size-5 shrink-0" aria-hidden="true" />
              <div className="text-ink-muted space-y-1.5 text-[0.8125rem] leading-5">
                {!isOtpMode ? <p>{t('auth.confirmEmail.autoAdvance')}</p> : null}
                <p>{t('auth.confirmEmail.spamHint')}</p>
              </div>
            </div>

            <div className="space-y-2.5">
              <Button
                variant="secondary"
                size="lg"
                fullWidth
                isLoading={isResending}
                disabled={isCoolingDown}
                onClick={() => void submitResend(confirmedTargetEmail)}
                className="rounded-full font-semibold"
              >
                {isCoolingDown
                  ? t('auth.confirmEmail.resendIn', { seconds: secondsRemaining })
                  : t('auth.confirmEmail.resendLink')}
              </Button>
              <button
                type="button"
                onClick={() => setIsEditingEmail(true)}
                className="text-ink-muted hover:text-ink block w-full text-center text-[0.75rem] underline-offset-2 hover:underline"
              >
                {t('auth.confirmEmail.changeEmail')}
              </button>
            </div>
          </>
        )}
      </div>
    </AuthLayout>
  )
}
