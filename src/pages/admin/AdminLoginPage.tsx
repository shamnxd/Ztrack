import { zodResolver } from '@hookform/resolvers/zod'
import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { Alert, Button, Field, Input } from '@/components/ui'
import { signIn } from '@/features/auth/api'
import { AuthLayout } from '@/features/auth/components/AuthLayout'
import { type SignInInput, signInSchema } from '@/features/auth/schemas'
import { useAuth } from '@/features/auth/auth-context'
import { finishAdminSignIn } from '@/features/platform/api'
import { usePlatformOperator } from '@/features/platform/queries'
import { useDocumentSeo } from '@/lib/seo/useDocumentSeo'
import { toErrorMessage } from '@/lib/supabase/errors'

/**
 * Sign-in for an admin account.
 *
 * Accounts are created from the admin area, not from this page. An agency
 * password is refused and the session is ended.
 */
export function AdminLoginPage() {
  useDocumentSeo({ title: 'Admin sign in', noIndex: true })
  const navigate = useNavigate()
  const client = useQueryClient()
  const { status, user, signOut } = useAuth()
  const operator = usePlatformOperator()
  const handled = useRef(false)
  const [formError, setFormError] = useState<string | null>(null)

  useEffect(() => {
    if (status !== 'authenticated') {
      handled.current = false
      return
    }
    if (operator.isLoading) return
    if (operator.data) {
      handled.current = true
      void navigate(paths.admin, { replace: true })
      return
    }
    if (handled.current) return

    handled.current = true
    let cancelled = false
    void finishAdminSignIn()
      .then(async (result) => {
        if (cancelled) {
          handled.current = false
          return
        }
        if (result === 'admin') {
          client.setQueryData(['platform', 'operator', user?.id ?? null], true)
          void navigate(paths.admin, { replace: true })
          return
        }
        if (result === 'agency') {
          setFormError('Agency accounts sign in on the agency page.')
          await signOut()
          return
        }
        setFormError('This account does not have admin access.')
        await signOut()
      })
      .catch((error: unknown) => {
        if (!cancelled) setFormError(toErrorMessage(error))
      })
    return () => {
      cancelled = true
    }
  }, [client, navigate, operator.data, operator.isLoading, signOut, status, user?.id])

  const signInForm = useForm<SignInInput>({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: '', password: '' },
  })

  const submitSignIn = signInForm.handleSubmit(async (values) => {
    setFormError(null)
    try {
      await signIn(values)
    } catch (error) {
      setFormError(toErrorMessage(error))
    }
  })

  return (
    <AuthLayout
      title="Admin sign in"
      description="This account manages agencies and their subscriptions. It is not an agency login."
      fullScreenOnMobile
      footer={
        <Link to={paths.signIn} className="text-ink-muted hover:underline">
          Agency sign in
        </Link>
      }
    >
      {formError ? <Alert tone="critical">{formError}</Alert> : null}

      <form onSubmit={(event) => void submitSignIn(event)} className="mt-4 space-y-4" noValidate>
        <Field label="Email" error={signInForm.formState.errors.email?.message} required>
          <Input
            type="email"
            autoComplete="username"
            autoFocus
            placeholder="admin@company.com"
            {...signInForm.register('email')}
          />
        </Field>
        <Field label="Password" error={signInForm.formState.errors.password?.message} required>
          <Input
            type="password"
            autoComplete="current-password"
            {...signInForm.register('password')}
          />
        </Field>
        <Button
          type="submit"
          variant="primary"
          size="lg"
          fullWidth
          isLoading={signInForm.formState.isSubmitting}
          className="rounded-full font-semibold"
        >
          Sign in
        </Button>
      </form>
    </AuthLayout>
  )
}
