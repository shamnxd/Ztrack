import { zodResolver } from '@hookform/resolvers/zod'
import { MailCheck } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { Alert, Button, Field, Input, useToast } from '@/components/ui'
import { requestPasswordReset } from '@/features/auth/api'
import { AuthLayout } from '@/features/auth/components/AuthLayout'
import { type ForgotPasswordInput, forgotPasswordSchema } from '@/features/auth/schemas'
import { useResendCooldown } from '@/features/auth/use-resend-cooldown'
import { useDocumentSeo } from '@/lib/seo/useDocumentSeo'
import { toErrorMessage } from '@/lib/supabase/errors'

export function ForgotPasswordPage() {
  useDocumentSeo({ title: 'Reset password', noIndex: true })
  const toast = useToast()
  const [formError, setFormError] = useState<string | null>(null)
  const [resendError, setResendError] = useState<string | null>(null)
  const [isResending, setIsResending] = useState(false)
  const [sentTo, setSentTo] = useState<string | null>(null)
  const { secondsRemaining, isCoolingDown, startCooldown, resetCooldown } = useResendCooldown(60)

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordInput>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: '' },
  })

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null)
    setResendError(null)
    try {
      await requestPasswordReset(values.email)
      setSentTo(values.email)
      startCooldown()
    } catch (error) {
      setFormError(toErrorMessage(error))
    }
  })

  const handleResend = async () => {
    if (!sentTo || isCoolingDown || isResending) return
    setIsResending(true)
    setResendError(null)
    try {
      await requestPasswordReset(sentTo)
      startCooldown()
      toast.success('Reset link sent', `Sent again to ${sentTo}.`)
    } catch (error) {
      setResendError(toErrorMessage(error))
    } finally {
      setIsResending(false)
    }
  }

  if (sentTo) {
    return (
      <AuthLayout
        title="Check your email"
        fullScreenOnMobile
        description={
          <>
            If an account exists for <span className="text-ink font-medium">{sentTo}</span>, a reset
            link is on its way. The link is valid for one hour.
          </>
        }
        footer={
          <div className="space-y-1.5">
            <div>
              <Link to={paths.signIn} className="text-brand-700 font-medium hover:underline">
                Back to sign in
              </Link>
            </div>
            <p className="text-ink-subtle text-[0.75rem]">
              Don’t have an account yet?{' '}
              <Link to={paths.signUp} className="text-brand-700 font-medium hover:underline">
                Create an agency account
              </Link>
            </p>
          </div>
        }
      >
        <div className="space-y-4">
          {resendError ? <Alert tone="critical">{resendError}</Alert> : null}

          <div className="border-line bg-surface-inset/70 flex items-start gap-3 rounded-xl border p-4">
            <MailCheck className="text-brand-600 mt-0.5 size-5 shrink-0" aria-hidden="true" />
            <div className="text-ink-muted space-y-1.5 text-[0.8125rem] leading-5">
              <p>Open the link on this device and browser so the reset can complete.</p>
              <p>
                Nothing in your inbox after a few minutes? Check your spam folder, make sure the
                email address has no typos, or sign up if you haven’t registered yet.
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant="secondary"
            size="lg"
            fullWidth
            isLoading={isResending}
            disabled={isCoolingDown}
            onClick={() => void handleResend()}
            className="rounded-full font-semibold"
          >
            {isCoolingDown ? `Resend link in ${secondsRemaining}s` : 'Resend reset link'}
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="lg"
            fullWidth
            onClick={() => {
              setSentTo(null)
              setResendError(null)
              resetCooldown()
            }}
            className="rounded-full font-semibold"
          >
            Try a different email
          </Button>
        </div>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout
      title="Reset your password"
      description="Enter the email you sign in with and we'll send you a reset link."
      fullScreenOnMobile
      footer={
        <Link to={paths.signIn} className="text-brand-700 font-medium hover:underline">
          Back to sign in
        </Link>
      }
    >
      <form onSubmit={(event) => void onSubmit(event)} className="space-y-4" noValidate>
        {formError ? <Alert tone="critical">{formError}</Alert> : null}

        <Field label="Email" error={errors.email?.message} required>
          <Input
            type="email"
            autoComplete="email"
            autoFocus
            placeholder="you@agency.com"
            {...register('email')}
          />
        </Field>

        <Button
          type="submit"
          variant="primary"
          size="lg"
          fullWidth
          isLoading={isSubmitting}
          className="rounded-full font-semibold"
        >
          Send reset link
        </Button>
      </form>
    </AuthLayout>
  )
}
