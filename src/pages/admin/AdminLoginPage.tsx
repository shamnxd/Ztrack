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
import { useAppTranslation } from '@/lib/i18n/i18n'
import { useDocumentSeo } from '@/lib/seo/useDocumentSeo'
import { toErrorMessage } from '@/lib/supabase/errors'

/**
 * Sign-in for an admin account.
 *
 * Accounts are created from the admin area, not from this page. An agency
 * password is refused and the session is ended.
 */
export function AdminLoginPage() {
  const { t } = useAppTranslation()
  useDocumentSeo({ title: t('auth.adminLogin.seoTitle'), noIndex: true })
  const navigate = useNavigate()
  const client = useQueryClient()
  const { status, user, signOut } = useAuth()
  const operator = usePlatformOperator()
  const submittingRef = useRef(false)
  const latestUserIdRef = useRef<string | null>(user?.id ?? null)
  const [formError, setFormError] = useState<string | null>(null)

  useEffect(() => {
    latestUserIdRef.current = user?.id ?? null
  }, [user?.id])

  useEffect(() => {
    // Only passively forward a session that already exists or came from another
    // tab; never call signOut() from a passive effect (it would revoke another
    // tab's active agency login).
    if (status !== 'authenticated' || submittingRef.current) return
    if (operator.isLoading || operator.isError || operator.data === undefined) return
    void navigate(operator.data ? paths.admin : paths.overview, { replace: true })
  }, [navigate, operator.data, operator.isError, operator.isLoading, status])

  const signInForm = useForm<SignInInput>({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: '', password: '' },
  })

  const onSubmit = async (values: SignInInput) => {
    setFormError(null)
    submittingRef.current = true
    let sessionStarted = false
    try {
      await signIn(values)
      sessionStarted = true
      const result = await finishAdminSignIn()
      if (result === 'admin') {
        if (latestUserIdRef.current) {
          client.setQueryData(['platform', 'operator', latestUserIdRef.current], true)
        } else {
          await client.invalidateQueries({ queryKey: ['platform', 'operator'] })
        }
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
    } catch (error) {
      if (sessionStarted) await signOut()
      setFormError(toErrorMessage(error))
    } finally {
      submittingRef.current = false
    }
  }

  return (
    <AuthLayout
      title={t('auth.adminLogin.title')}
      description={t('auth.adminLogin.description')}
      fullScreenOnMobile
      footer={
        <Link to={paths.signIn} className="text-ink-muted hover:underline">
          {t('auth.signIn.title')}
        </Link>
      }
    >
      {formError ? <Alert tone="critical">{formError}</Alert> : null}

      <form
        onSubmit={(event) => {
          void signInForm.handleSubmit(onSubmit)(event)
        }}
        className="mt-4 space-y-4"
        noValidate
      >
        <Field
          label={t('auth.signIn.emailLabel')}
          error={signInForm.formState.errors.email?.message}
          required
        >
          <Input
            type="email"
            autoComplete="username"
            dir="ltr"
            autoFocus
            placeholder="admin@company.com"
            {...signInForm.register('email')}
          />
        </Field>
        <Field
          label={t('auth.signIn.passwordLabel')}
          error={signInForm.formState.errors.password?.message}
          required
        >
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
          {t('auth.signIn.submit')}
        </Button>
      </form>
    </AuthLayout>
  )
}
