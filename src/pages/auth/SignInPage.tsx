import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useLocation, useNavigate } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { Alert, Button, Field, Input } from '@/components/ui'
import { signIn } from '@/features/auth/api'
import { useAuth } from '@/features/auth/auth-context'
import { AuthLayout } from '@/features/auth/components/AuthLayout'
import { rememberPendingConfirmEmail } from '@/features/auth/confirm-email'
import { type SignInInput, signInSchema } from '@/features/auth/schemas'
import { setSignInGate } from '@/features/auth/sign-in-gate'
import { resolvePlatformOperator } from '@/features/platform/api'
import { useDocumentSeo } from '@/lib/seo/useDocumentSeo'
import { AppError, toAppError } from '@/lib/supabase/errors'

export function SignInPage() {
  useDocumentSeo({ title: 'Sign in', noIndex: true })
  const navigate = useNavigate()
  const location = useLocation()
  const { signOut } = useAuth()
  const [formError, setFormError] = useState<string | null>(null)
  const [unconfirmedEmail, setUnconfirmedEmail] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignInInput>({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: '', password: '' },
  })

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null)
    setUnconfirmedEmail(null)
    setSignInGate('agency')
    let sessionStarted = false
    try {
      await signIn(values)
      sessionStarted = true
      if (await resolvePlatformOperator()) {
        setFormError('Admin accounts sign in on the admin page.')
        await signOut()
        return
      }
      // Return the user to wherever they were headed before the redirect.
      const state = location.state as { from?: string } | null
      void navigate(state?.from ?? paths.overview, { replace: true })
    } catch (error) {
      if (sessionStarted) await signOut()
      const appError = error instanceof AppError ? error : toAppError(error)
      if (/confirm your email/i.test(appError.message)) {
        rememberPendingConfirmEmail(values.email)
        setUnconfirmedEmail(values.email)
      }
      setFormError(appError.message)
    } finally {
      setSignInGate(null)
    }
  })

  return (
    <AuthLayout
      title="Sign in"
      description="Access your agency's fleet, contracts and finances."
      fullScreenOnMobile
      footer={
        <>
          New to the platform?{' '}
          <Link to={paths.signUp} className="text-brand-700 font-medium hover:underline">
            Create an agency account
          </Link>
        </>
      }
    >
      <form onSubmit={(event) => void onSubmit(event)} className="space-y-4" noValidate>
        {formError ? (
          <Alert tone="critical">
            <div className="space-y-2">
              <p>{formError}</p>
              {unconfirmedEmail ? (
                <Link
                  to={`${paths.confirmEmail}?email=${encodeURIComponent(unconfirmedEmail)}`}
                  state={{ email: unconfirmedEmail }}
                  className="inline-block font-medium underline"
                >
                  Resend confirmation email
                </Link>
              ) : null}
            </div>
          </Alert>
        ) : null}

        <Field label="Email" error={errors.email?.message} required>
          <Input
            type="email"
            autoComplete="email"
            autoFocus
            placeholder="you@agency.com"
            {...register('email')}
          />
        </Field>

        <Field label="Password" error={errors.password?.message} required>
          <Input type="password" autoComplete="current-password" {...register('password')} />
        </Field>

        <div className="flex justify-end">
          <Link
            to={paths.forgotPassword}
            className="text-ink-muted hover:text-ink text-[0.8125rem]"
          >
            Forgot your password?
          </Link>
        </div>

        <Button
          type="submit"
          variant="primary"
          size="lg"
          fullWidth
          isLoading={isSubmitting}
          className="rounded-full font-semibold"
        >
          Sign in
        </Button>
      </form>
    </AuthLayout>
  )
}
