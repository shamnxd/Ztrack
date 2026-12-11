import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { FullPageLoader } from '@/components/feedback/FullPageLoader'
import { Alert, Button, Field, Input, useToast } from '@/components/ui'
import { updatePassword } from '@/features/auth/api'
import { AuthLayout } from '@/features/auth/components/AuthLayout'
import { useAuth } from '@/features/auth/auth-context'
import { type ResetPasswordInput, resetPasswordSchema } from '@/features/auth/schemas'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { useDocumentSeo } from '@/lib/seo/useDocumentSeo'
import { toErrorMessage } from '@/lib/supabase/errors'

/**
 * Completes a password reset.
 *
 * The recovery link carries a code that the Supabase client exchanges for a
 * session as the page loads. Until that resolves the status is `loading`; if it
 * ends `unauthenticated`, the link was expired, already used, or opened in a
 * different browser from the one that requested it — the PKCE verifier lives in
 * that browser's storage.
 */
export function ResetPasswordPage() {
  const { t } = useAppTranslation()
  useDocumentSeo({ title: t('auth.resetPassword.seoTitle'), noIndex: true })
  const { status, isRecoverySession } = useAuth()
  const navigate = useNavigate()
  const toast = useToast()
  const [formError, setFormError] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordInput>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: '', confirmPassword: '' },
  })

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null)
    try {
      await updatePassword(values.password)
      toast.success(t('auth.resetPassword.toastTitle'), t('auth.resetPassword.toastBody'))
      void navigate(paths.overview, { replace: true })
    } catch (error) {
      setFormError(toErrorMessage(error))
    }
  })

  if (status === 'loading') {
    return <FullPageLoader label={t('auth.resetPassword.checking')} />
  }

  if (status === 'unauthenticated' || !isRecoverySession) {
    return (
      <AuthLayout
        title={t('auth.resetPassword.invalidTitle')}
        description={t('auth.resetPassword.invalidDescription')}
        fullScreenOnMobile
        footer={
          <Link
            to={status === 'authenticated' ? paths.overview : paths.signIn}
            className="text-brand-700 font-medium hover:underline"
          >
            {status === 'authenticated' ? t('common.backToApp') : t('common.backToSignIn')}
          </Link>
        }
      >
        <Alert tone="caution" title={t('auth.resetPassword.invalidAlertTitle')}>
          {t('auth.resetPassword.invalidAlertBody')}
        </Alert>
        <Button
          variant="primary"
          size="lg"
          fullWidth
          className="mt-4 rounded-full font-semibold"
          onClick={() => void navigate(paths.forgotPassword)}
        >
          {t('auth.resetPassword.requestNewLink')}
        </Button>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout
      title={t('auth.resetPassword.title')}
      description={t('auth.resetPassword.description')}
      fullScreenOnMobile
    >
      <form onSubmit={(event) => void onSubmit(event)} className="space-y-4" noValidate>
        {formError ? <Alert tone="critical">{formError}</Alert> : null}

        <Field
          label={t('auth.resetPassword.newPasswordLabel')}
          error={errors.password?.message}
          hint={t('auth.resetPassword.newPasswordHint')}
          required
        >
          <Input type="password" autoComplete="new-password" autoFocus {...register('password')} />
        </Field>

        <Field
          label={t('auth.resetPassword.confirmPasswordLabel')}
          error={errors.confirmPassword?.message}
          required
        >
          <Input type="password" autoComplete="new-password" {...register('confirmPassword')} />
        </Field>

        <Button
          type="submit"
          variant="primary"
          size="lg"
          fullWidth
          isLoading={isSubmitting}
          className="rounded-full font-semibold"
        >
          {t('auth.resetPassword.submit')}
        </Button>
      </form>
    </AuthLayout>
  )
}
