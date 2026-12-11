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
import { useAppTranslation } from '@/lib/i18n/i18n'
import { useDocumentSeo } from '@/lib/seo/useDocumentSeo'
import { toErrorMessage } from '@/lib/supabase/errors'

export function ForgotPasswordPage() {
  const { t } = useAppTranslation()
  useDocumentSeo({ title: t('auth.forgotPassword.seoTitle'), noIndex: true })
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
      toast.success(
        t('auth.forgotPassword.toastTitle'),
        t('auth.forgotPassword.toastBody', { email: sentTo }),
      )
    } catch (error) {
      setResendError(toErrorMessage(error))
    } finally {
      setIsResending(false)
    }
  }

  if (sentTo) {
    return (
      <AuthLayout
        title={t('auth.forgotPassword.sentTitle')}
        fullScreenOnMobile
        description={
          <>
            {t('auth.forgotPassword.sentDescriptionPrefix')}{' '}
            <span className="text-ink font-medium">{sentTo}</span>
            {t('auth.forgotPassword.sentDescriptionSuffix')}
          </>
        }
        footer={
          <div className="space-y-1.5">
            <div>
              <Link to={paths.signIn} className="text-brand-700 font-medium hover:underline">
                {t('common.backToSignIn')}
              </Link>
            </div>
            <p className="text-ink-subtle text-[0.75rem]">
              {t('auth.forgotPassword.noAccountYet')}{' '}
              <Link to={paths.signUp} className="text-brand-700 font-medium hover:underline">
                {t('auth.signIn.createAccountLink')}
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
              <p>{t('auth.forgotPassword.sameBrowserHint')}</p>
              <p>{t('auth.forgotPassword.spamHint')}</p>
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
            {isCoolingDown
              ? t('auth.forgotPassword.resendIn', { seconds: secondsRemaining })
              : t('auth.forgotPassword.resendButton')}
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
            {t('auth.forgotPassword.tryDifferentEmail')}
          </Button>
        </div>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout
      title={t('auth.forgotPassword.title')}
      description={t('auth.forgotPassword.description')}
      fullScreenOnMobile
      footer={
        <Link to={paths.signIn} className="text-brand-700 font-medium hover:underline">
          {t('common.backToSignIn')}
        </Link>
      }
    >
      <form onSubmit={(event) => void onSubmit(event)} className="space-y-4" noValidate>
        {formError ? <Alert tone="critical">{formError}</Alert> : null}

        <Field label={t('auth.forgotPassword.emailLabel')} error={errors.email?.message} required>
          <Input
            type="email"
            autoComplete="email"
            dir="ltr"
            autoFocus
            placeholder={t('auth.signIn.emailPlaceholder')}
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
          {t('auth.forgotPassword.submit')}
        </Button>
      </form>
    </AuthLayout>
  )
}
