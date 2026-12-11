import { paths } from '@/app/routes/paths'
import { FullPageLoader } from '@/components/feedback/FullPageLoader'
import { Alert, Button, Field, Input, useToast } from '@/components/ui'
import { resendConfirmationEmail } from '@/features/auth/api'
import { useAuth } from '@/features/auth/auth-context'
import {
  clearPendingConfirmEmail,
  readPendingConfirmEmail,
  rememberPendingConfirmEmail,
} from '@/features/auth/confirm-email'
import { AuthLayout } from '@/features/auth/components/AuthLayout'
import { useResendCooldown } from '@/features/auth/use-resend-cooldown'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { useDocumentSeo } from '@/lib/seo/useDocumentSeo'
import { toErrorMessage } from '@/lib/supabase/errors'
import { MailCheck } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'

/**
 * Shown after sign-up when the deployment requires email confirmation.
 *
 * Persists the target address across reloads, lets the user adjust or resend
 * the link if needed, and automatically advances once confirmation establishes
 * a session (even when completed in another browser tab).
 */
export function ConfirmEmailPage() {
  const { t } = useAppTranslation()
  useDocumentSeo({ title: t('auth.confirmEmail.seoTitle'), noIndex: true })
  const { status } = useAuth()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const toast = useToast()

  const state = location.state as { email?: string } | null
  const initialEmail =
    state?.email?.trim() || searchParams.get('email')?.trim() || readPendingConfirmEmail() || ''

  const [emailInput, setEmailInput] = useState(initialEmail)
  const [confirmedTargetEmail, setConfirmedTargetEmail] = useState(initialEmail)
  const [isEditingEmail, setIsEditingEmail] = useState(!initialEmail)
  const [isResending, setIsResending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { secondsRemaining, isCoolingDown, startCooldown } = useResendCooldown(60)

  useEffect(() => {
    if (initialEmail) {
      rememberPendingConfirmEmail(initialEmail)
    }
  }, [initialEmail])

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

  const handleFormSubmit = (event: FormEvent) => {
    event.preventDefault()
    void submitResend(emailInput)
  }

  return (
    <AuthLayout
      title={t('auth.confirmEmail.title')}
      fullScreenOnMobile
      description={
        confirmedTargetEmail ? (
          <>
            {t('auth.confirmEmail.sentPrefix')}{' '}
            <span className="text-ink font-medium">{confirmedTargetEmail}</span>.{' '}
            {t('auth.confirmEmail.sentSuffix')}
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

        <div className="border-line bg-surface-inset/70 flex items-start gap-3 rounded-xl border p-4">
          <MailCheck className="text-brand-600 mt-0.5 size-5 shrink-0" aria-hidden="true" />
          <div className="text-ink-muted space-y-1.5 text-[0.8125rem] leading-5">
            <p>{t('auth.confirmEmail.autoAdvance')}</p>
            <p>{t('auth.confirmEmail.spamHint')}</p>
          </div>
        </div>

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
        )}
      </div>
    </AuthLayout>
  )
}
