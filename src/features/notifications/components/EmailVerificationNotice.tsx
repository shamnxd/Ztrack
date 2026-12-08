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
  return (
    <li className="bg-brand-50/40 relative flex min-w-0 items-start gap-3 px-4 py-3">
      <span
        aria-hidden="true"
        className="text-caution-700 bg-caution-50 mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md"
      >
        <MailWarning className="size-4" />
      </span>

      <div className="min-w-0 flex-1">
        <p className="text-[0.8125rem] leading-5 font-medium">Email not verified</p>
        <p className="text-ink-subtle mt-0.5 text-[0.75rem] leading-4 break-words">
          {email
            ? `${email} is not verified yet. Verify your email address to secure your account.`
            : 'Your email address is not verified yet. Verify it to secure your account.'}
        </p>

        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1">
          <Badge tone="caution">Needs attention</Badge>
          <span className="text-brand-700 text-[0.75rem] font-medium">Account security</span>
        </div>
      </div>

      <div className="flex shrink-0 items-center">
        <Button type="button" variant="secondary" size="sm" onClick={onVerifyClick}>
          Verify email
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
      setError('No email address is attached to this account.')
      return
    }
    if (sending || isCoolingDown) return
    setSending(true)
    setError(null)
    try {
      await sendAccountVerificationEmail(email)
      setSentNotice(true)
      startCooldown()
      toast.success('Verification email sent', `Check ${email} for your code or link.`)
    } catch (cause) {
      setError(toErrorMessage(cause))
    } finally {
      setSending(false)
    }
  }

  const handleVerifyCode = async (event: FormEvent) => {
    event.preventDefault()
    if (!email) {
      setError('No email address is attached to this account.')
      return
    }
    const trimmed = code.trim()
    if (trimmed.length < 6) {
      setError('Enter the verification code from your email.')
      return
    }
    setVerifying(true)
    setError(null)
    try {
      await verifyAccountEmailCode(email, trimmed)
      await onVerified()
      setCode('')
      setSentNotice(false)
      toast.success('Email address verified')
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
        title="Verify your email address"
        description={
          email
            ? `Send a verification code or link to ${email}.`
            : 'Verify your account email address.'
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
                  We emailed a 6-digit code and confirmation link to <strong>{email}</strong>. Enter
                  the code below or open the link from your inbox.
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
                ? `Send again in ${secondsRemaining}s`
                : sentNotice
                  ? 'Resend verification email'
                  : 'Send verification email'}
            </Button>
          </div>

          <form onSubmit={(event) => void handleVerifyCode(event)} className="space-y-3" noValidate>
            <Field label="Verification code" hint="6-digit code from the email we sent you.">
              <Input
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="123456"
                value={code}
                onChange={(event) => setCode(event.target.value)}
              />
            </Field>
            <Button type="submit" variant="primary" fullWidth isLoading={verifying}>
              Verify email
            </Button>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  )
}
