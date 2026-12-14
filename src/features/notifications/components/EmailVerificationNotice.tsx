import { MailCheck, MailWarning } from 'lucide-react'
import { type FormEvent, useState } from 'react'

import {
  Alert,
  Badge,
  Button,
  Dialog,
  DialogContent,
  Field,
  Input,
  useToast,
} from '@/components/ui'
import { sendAccountVerificationEmail, verifyAccountEmailCode } from '@/features/auth/api'
import { useResendCooldown } from '@/features/auth/use-resend-cooldown'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { toErrorMessage } from '@/lib/supabase/errors'

export interface EmailVerificationNotificationItemProps {
  email: string | null
  onVerifyClick: () => void
}

/**
 * Notification row shown when the signed-in user skipped email confirmation
 * during sign-up (because verification was disabled platform-wide).
 */
export function EmailVerificationNotificationItem({
  email,
  onVerifyClick,
}: EmailVerificationNotificationItemProps) {
  const { t } = useAppTranslation()
  return (
    <li className="bg-brand-50/40 relative flex min-w-0 items-start gap-3 px-4 py-3">
      <span
        aria-hidden="true"
        className="text-caution-700 bg-caution-50 mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md"
      >
        <MailWarning className="size-4" />
      </span>

      <div className="min-w-0 flex-1">
        <p className="text-[0.8125rem] leading-5 font-medium">
          {t('workspace.extra.calendarOverview.emailNotVerified')}
        </p>
        <p className="text-ink-subtle mt-0.5 text-[0.75rem] leading-4 break-words">
          {email
            ? t('workspace.extra.calendarOverview.emailNotVerifiedNamedDesc', { email })
            : t('workspace.extra.calendarOverview.emailNotVerifiedGenericDesc')}
        </p>

        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
          <Badge tone="caution">{t('workspace.extra.calendarOverview.notifNeedsAttention')}</Badge>
          <span className="text-brand-700 text-[0.75rem] font-medium">
            {t('workspace.extra.calendarOverview.emailAccountSecurity')}
          </span>
        </div>
      </div>

      <div className="flex shrink-0 items-center">
        <Button type="button" variant="secondary" size="sm" onClick={onVerifyClick}>
          {t('workspace.extra.calendarOverview.verifyEmailBtn')}
        </Button>
      </div>
    </li>
  )
}

export interface VerifyEmailDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  email: string | null
  onVerified: () => Promise<void> | void
}

export function VerifyEmailDialog({
  open,
  onOpenChange,
  email,
  onVerified,
}: VerifyEmailDialogProps) {
  const { t } = useAppTranslation()
  const toast = useToast()
  const [code, setCode] = useState('')
  const [sending, setSending] = useState(false)
  const [verifying, setVerifying] = useState(false)
  const [sentNotice, setSentNotice] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const { secondsRemaining, isCoolingDown, startCooldown } = useResendCooldown(60)

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setError(null)
    }
    onOpenChange(nextOpen)
  }

  const handleSend = async () => {
    if (!email) {
      setError(t('workspace.extra.calendarOverview.noEmailAttachedError'))
      return
    }
    if (sending || isCoolingDown) return
    setSending(true)
    setError(null)
    try {
      await sendAccountVerificationEmail(email)
      setSentNotice(true)
      startCooldown()
      toast.success(
        t('workspace.extra.calendarOverview.verificationEmailSent'),
        t('workspace.extra.calendarOverview.checkEmailForCode', { email }),
      )
    } catch (cause) {
      setError(toErrorMessage(cause))
    } finally {
      setSending(false)
    }
  }

  const handleVerifyCode = async (event: FormEvent) => {
    event.preventDefault()
    if (!email) {
      setError(t('workspace.extra.calendarOverview.noEmailAttachedError'))
      return
    }
    const trimmed = code.trim()
    if (trimmed.length < 6) {
      setError(t('workspace.extra.calendarOverview.enterVerificationCodeError'))
      return
    }
    setVerifying(true)
    setError(null)
    try {
      await verifyAccountEmailCode(email, trimmed)
      await onVerified()
      setCode('')
      setSentNotice(false)
      toast.success(t('workspace.extra.calendarOverview.emailVerifiedToast'))
      onOpenChange(false)
    } catch (cause) {
      setError(toErrorMessage(cause))
    } finally {
      setVerifying(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        title={t('workspace.extra.calendarOverview.verifyEmailDialogTitle')}
        description={
          email
            ? t('workspace.extra.calendarOverview.verifyEmailDialogDescNamed', { email })
            : t('workspace.extra.calendarOverview.verifyEmailDialogDescGeneric')
        }
        size="sm"
      >
        <div className="space-y-4">
          {error ? <Alert tone="critical">{error}</Alert> : null}

          {sentNotice ? (
            <Alert tone="info">
              <div className="flex items-start gap-2">
                <MailCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>
                  {t('workspace.extra.calendarOverview.verifyCodeHintBody', {
                    email: email ?? '',
                  })}
                </span>
              </div>
            </Alert>
          ) : null}

          <div className="flex flex-col gap-2">
            <Button
              type="button"
              variant="secondary"
              fullWidth
              isLoading={sending}
              disabled={!email || isCoolingDown}
              onClick={() => void handleSend()}
            >
              {isCoolingDown
                ? t('workspace.extra.calendarOverview.sendAgainIn', { seconds: secondsRemaining })
                : sentNotice
                  ? t('workspace.extra.calendarOverview.resendVerificationEmail')
                  : t('workspace.extra.calendarOverview.sendVerificationEmail')}
            </Button>
          </div>

          <form onSubmit={(event) => void handleVerifyCode(event)} className="space-y-3" noValidate>
            <Field
              label={t('workspace.extra.calendarOverview.verificationCodeLabel')}
              hint={t('workspace.extra.calendarOverview.verificationCodeHint')}
            >
              <Input
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="123456"
                value={code}
                onChange={(event) => setCode(event.target.value)}
              />
            </Field>
            <Button type="submit" variant="primary" fullWidth isLoading={verifying}>
              {t('workspace.extra.calendarOverview.verifyEmailBtn')}
            </Button>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  )
}
