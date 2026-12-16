import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { Alert, Button, Field, Input } from '@/components/ui'
import { signUp } from '@/features/auth/api'
import { rememberPendingConfirmEmail } from '@/features/auth/confirm-email'
import { AuthLayout } from '@/features/auth/components/AuthLayout'
import { type SignUpInput, signUpSchema } from '@/features/auth/schemas'
import { rememberPreferredPlan } from '@/features/subscription/preferred-plan'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { useDocumentSeo } from '@/lib/seo/useDocumentSeo'
import { toAppError } from '@/lib/supabase/errors'

/**
 * Step 1 of registration: creates the user account only.
 *
 * Agency name, country, currency, and time zone are collected right after
 * sign-up on `/welcome`, followed by mandatory plan selection on `/select-plan`.
 */
export function SignUpPage() {
  const { t } = useAppTranslation()
  useDocumentSeo({ title: t('auth.signUp.seoTitle'), noIndex: true })
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [formError, setFormError] = useState<string | null>(null)

  const planFromQuery = searchParams.get('plan')
  useEffect(() => {
    if (planFromQuery) {
      rememberPreferredPlan(planFromQuery)
    }
  }, [planFromQuery])

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<SignUpInput>({
    resolver: zodResolver(signUpSchema),
    defaultValues: {
      fullName: '',
      email: '',
      password: '',
      confirmPassword: '',
    },
  })

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null)
    try {
      const result = await signUp(values)
      if (result.hasSession) {
        void navigate(paths.createAgency, { replace: true })
      } else {
        rememberPendingConfirmEmail(result.email)
        void navigate(`${paths.confirmEmail}?email=${encodeURIComponent(result.email)}`, {
          replace: true,
          state: {
            email: result.email,
            verificationMethod: result.emailVerificationMethod,
          },
        })
      }
    } catch (error) {
      const appError = toAppError(error)
      if (/password/i.test(appError.message)) {
        setError('password', { type: 'server', message: appError.message })
      }
      setFormError(appError.message)
    }
  })

  return (
    <AuthLayout
      title={t('auth.signUp.title')}
      description={t('auth.signUp.description')}
      fullScreenOnMobile
      footer={
        <>
          {t('auth.signUp.haveAccount')}{' '}
          <Link to={paths.signIn} className="text-brand-700 font-medium hover:underline">
            {t('auth.signUp.signInLink')}
          </Link>
        </>
      }
    >
      <form onSubmit={(event) => void onSubmit(event)} className="space-y-4" noValidate>
        {formError ? <Alert tone="critical">{formError}</Alert> : null}

        <Field label={t('auth.signUp.nameLabel')} error={errors.fullName?.message} required>
          <Input
            autoComplete="name"
            autoFocus
            placeholder={t('auth.signUp.namePlaceholder')}
            {...register('fullName')}
          />
        </Field>

        <Field label={t('auth.signUp.emailLabel')} error={errors.email?.message} required>
          <Input
            type="email"
            autoComplete="email"
            dir="ltr"
            placeholder={t('auth.signUp.emailPlaceholder')}
            {...register('email')}
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label={t('auth.signUp.passwordLabel')}
            error={errors.password?.message}
            hint={t('auth.signUp.passwordHint')}
            required
          >
            <Input type="password" autoComplete="new-password" {...register('password')} />
          </Field>

          <Field
            label={t('auth.signUp.confirmPasswordLabel')}
            error={errors.confirmPassword?.message}
            required
          >
            <Input type="password" autoComplete="new-password" {...register('confirmPassword')} />
          </Field>
        </div>

        <Button
          type="submit"
          variant="primary"
          size="lg"
          fullWidth
          isLoading={isSubmitting}
          className="rounded-full font-semibold"
        >
          {t('auth.signUp.submit')}
        </Button>
      </form>
    </AuthLayout>
  )
}
