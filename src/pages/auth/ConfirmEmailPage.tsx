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
  useDocumentSeo({ title: 'Confirm email', noIndex: true })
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
    return <FullPageLoader label="Redirecting to your workspace" />
  }

  const submitResend = async (targetRaw: string) => {
    const target = targetRaw.trim()
    if (!target) {
      setError('Enter your email address to resend the confirmation link.')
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
      toast.success('Confirmation email sent', `Sent to ${target}.`)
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
      title="Confirm your email"
      fullScreenOnMobile
      description={
        confirmedTargetEmail ? (
          <>
            We sent a confirmation link to{' '}
            <span className="text-ink font-medium">{confirmedTargetEmail}</span>. Open it to verify
            your email and set up your agency.
          </>
        ) : (
          'Open the confirmation link we sent you to verify your email and set up your agency.'
        )
      }
      footer={
        <div className="space-y-1.5">
          <div>
            <Link to={paths.signIn} className="text-brand-700 font-medium hover:underline">
              Back to sign in
            </Link>
          </div>
          {!confirmedTargetEmail ? (
            <p className="text-ink-subtle text-[0.75rem]">
              Entered a wrong email?{' '}
              <Link to={paths.signUp} className="text-brand-700 font-medium hover:underline">
                Create an agency account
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
            <p>
              Once your email is confirmed, this page will continue automatically so you can enter
              your agency details and start using your workspace.
            </p>
            <p>Didn’t see it? Check your spam folder before requesting another email.</p>
          </div>
        </div>

        {isEditingEmail ? (
          <form onSubmit={handleFormSubmit} className="space-y-3" noValidate>
            <Field label="Work email" required>
              <Input
                type="email"
                autoComplete="email"
                placeholder="you@agency.com"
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
                Send confirmation email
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
                  Cancel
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
              {isCoolingDown ? `Send again in ${secondsRemaining}s` : 'Send the email again'}
            </Button>
            <button
              type="button"
              onClick={() => setIsEditingEmail(true)}
              className="text-ink-muted hover:text-ink block w-full text-center text-[0.75rem] underline-offset-2 hover:underline"
            >
              Use a different email address
            </button>
          </div>
        )}
      </div>
    </AuthLayout>
  )
}
