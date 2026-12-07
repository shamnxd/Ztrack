import { MailCheck } from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { Alert, Button, useToast } from '@/components/ui'
import { resendConfirmationEmail } from '@/features/auth/api'
import { AuthLayout } from '@/features/auth/components/AuthLayout'
import { useResendCooldown } from '@/features/auth/use-resend-cooldown'
import { toErrorMessage } from '@/lib/supabase/errors'

/**
 * Shown after sign-up when the deployment requires email confirmation.
 *
 * The account and the agency already exist at this point — the trigger created
 * both — so this is purely a verification gate, and nothing is lost if the
 * person closes the tab and follows the link later.
 */
export function ConfirmEmailPage() {
  const location = useLocation()
  const toast = useToast()
  const [isResending, setIsResending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { secondsRemaining, isCoolingDown, startCooldown } = useResendCooldown(60)

  const state = location.state as { email?: string } | null
  const email = state?.email ?? null

  const handleResend = () => {
    if (!email || isCoolingDown || isResending) return
    setIsResending(true)
    setError(null)

    resendConfirmationEmail(email)
      .then(() => {
        startCooldown()
        toast.success('Confirmation email sent', `Sent again to ${email}.`)
      })
      .catch((cause: unknown) => {
        setError(toErrorMessage(cause))
      })
      .finally(() => {
        setIsResending(false)
      })
  }

  return (
    <AuthLayout
      title="Confirm your email"
      fullScreenOnMobile
      description={
        email ? (
          <>
            We sent a confirmation link to <span className="text-ink font-medium">{email}</span>.
            Open it to verify your email and set up your agency.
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
          {!email ? (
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
              Once your email is confirmed, you can enter your agency details and start using your
              workspace.
            </p>
            <p>Didn’t see it? Check your spam folder before requesting another email.</p>
          </div>
        </div>

        {email ? (
          <Button
            variant="secondary"
            size="lg"
            fullWidth
            isLoading={isResending}
            disabled={isCoolingDown}
            onClick={handleResend}
            className="rounded-full font-semibold"
          >
            {isCoolingDown ? `Send again in ${secondsRemaining}s` : 'Send the email again'}
          </Button>
        ) : null}
      </div>
    </AuthLayout>
  )
}
