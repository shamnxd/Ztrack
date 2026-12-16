import { useQueryClient } from '@tanstack/react-query'
import { Copy } from 'lucide-react'
import { useState } from 'react'

import { paths } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Alert,
  Badge,
  Button,
  ButtonLink,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  PageHeader,
  Skeleton,
  Switch,
  useToast,
} from '@/components/ui'
import { updatePlatformSettings } from '@/features/platform/api'
import { usePlatformSettings, useRazorpayStatus } from '@/features/platform/queries'
import { formatDateTime } from '@/lib/datetime/format'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { EmailVerificationMethod, PlatformSettingsRow } from '@/types/database'

function CompanyForm({ settings }: { settings: PlatformSettingsRow }) {
  const client = useQueryClient()
  const toast = useToast()
  const [companyName, setCompanyName] = useState(settings.company_name ?? '')
  const [supportEmail, setSupportEmail] = useState(settings.support_email ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      await updatePlatformSettings({
        companyName: companyName.trim() === '' ? null : companyName.trim(),
        supportEmail: supportEmail.trim() === '' ? null : supportEmail.trim(),
      })
      await client.invalidateQueries({ queryKey: ['platform', 'settings'] })
      toast.success('Settings saved')
    } catch (saveError) {
      setError(toErrorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  return (
    <CardBody className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label="Company name"
          hint="Shown in Razorpay Checkout and on the agency Billing page."
        >
          <Input value={companyName} onChange={(event) => setCompanyName(event.target.value)} />
        </Field>
        <Field label="Support email" hint="Agencies are told to write here about billing.">
          <Input
            type="email"
            value={supportEmail}
            onChange={(event) => setSupportEmail(event.target.value)}
          />
        </Field>
      </div>
      {error ? <p className="text-critical-700 text-[0.8125rem]">{error}</p> : null}
      <Button variant="primary" isLoading={saving} onClick={() => void save()}>
        Save
      </Button>
    </CardBody>
  )
}

function RazorpayCard({
  lastWebhookAt,
  lastWebhookEvent,
}: {
  lastWebhookAt: string | null
  lastWebhookEvent: string | null
}) {
  const status = useRazorpayStatus()
  const toast = useToast()

  return (
    <Card>
      <CardHeader
        title="Razorpay"
        description="Connect, test, update, or disconnect Razorpay credentials from the Integrations page."
        actions={
          <ButtonLink to={paths.adminIntegrations} size="sm" variant="secondary">
            Manage in Integrations
          </ButtonLink>
        }
      />
      <CardBody className="space-y-4">
        {status.isLoading ? (
          <Skeleton className="h-16 w-full" />
        ) : status.isError ? (
          <Alert tone="caution" title="Razorpay status is not available">
            The agency-subscription function did not answer. Deploy it to Supabase, then reload this
            page.
          </Alert>
        ) : status.data ? (
          <>
            <dl className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1">
                <dt className="text-ink-subtle text-[0.75rem]">API keys</dt>
                <dd>
                  {status.data.configured ? (
                    <Badge tone={status.data.mode === 'live' ? 'positive' : 'info'}>
                      {status.data.mode === 'live' ? 'Live mode' : 'Test mode'}
                    </Badge>
                  ) : (
                    <Badge tone="caution">Not set</Badge>
                  )}
                </dd>
              </div>
              <div className="space-y-1">
                <dt className="text-ink-subtle text-[0.75rem]">Webhook secret</dt>
                <dd>
                  <Badge tone={status.data.webhookSecretSet ? 'positive' : 'caution'}>
                    {status.data.webhookSecretSet ? 'Set' : 'Not set'}
                  </Badge>
                </dd>
              </div>
              <div className="space-y-1">
                <dt className="text-ink-subtle text-[0.75rem]">Last webhook</dt>
                <dd className="text-[0.8125rem]">
                  {lastWebhookAt
                    ? `${formatDateTime(new Date(lastWebhookAt), { locale: 'en', timeZone: 'UTC' })} UTC · ${lastWebhookEvent ?? ''}`
                    : 'None received yet'}
                </dd>
              </div>
            </dl>

            <Field
              label="Webhook address"
              hint="In the Razorpay dashboard, add this as a webhook with the subscription events and payment.failed, using the same secret as RAZORPAY_WEBHOOK_SECRET."
            >
              <div className="flex gap-2">
                <Input readOnly value={status.data.webhookUrl} className="font-mono" />
                <Button
                  variant="secondary"
                  leadingIcon={<Copy aria-hidden="true" />}
                  onClick={() => {
                    void navigator.clipboard
                      .writeText(status.data.webhookUrl)
                      .then(() => toast.success('Webhook address copied'))
                  }}
                >
                  Copy
                </Button>
              </div>
            </Field>

            {!status.data.configured ? (
              <Alert tone="info" title="Paid plans cannot be bought yet">
                Connect your Razorpay Key ID and Key Secret under{' '}
                <ButtonLink to={paths.adminIntegrations} size="sm" variant="ghost" className="px-1">
                  Admin → Integrations
                </ButtonLink>{' '}
                to enable automatic recurring payments and free trials.
              </Alert>
            ) : null}
          </>
        ) : null}
      </CardBody>
    </Card>
  )
}

function SignupVerificationCard({ settings }: { settings: PlatformSettingsRow }) {
  const client = useQueryClient()
  const toast = useToast()
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const requireVerification = settings.require_email_verification
  const verificationMethod: EmailVerificationMethod =
    settings.email_verification_method === 'link' ? 'link' : 'otp'

  const handleToggle = async (nextRequired: boolean) => {
    setSaving(true)
    setError(null)
    try {
      await updatePlatformSettings({
        companyName: settings.company_name,
        supportEmail: settings.support_email,
        requireEmailVerification: nextRequired,
      })
      await client.invalidateQueries({ queryKey: ['platform', 'settings'] })
      toast.success(
        nextRequired
          ? 'Email verification required for new sign-ups'
          : 'Email verification disabled for new sign-ups',
      )
    } catch (toggleError) {
      setError(toErrorMessage(toggleError))
    } finally {
      setSaving(false)
    }
  }

  const handleMethodChange = async (nextMethod: EmailVerificationMethod) => {
    if (nextMethod === verificationMethod || saving) return
    setSaving(true)
    setError(null)
    try {
      await updatePlatformSettings({
        companyName: settings.company_name,
        supportEmail: settings.support_email,
        requireEmailVerification: requireVerification,
        emailVerificationMethod: nextMethod,
      })
      await client.invalidateQueries({ queryKey: ['platform', 'settings'] })
      toast.success(
        nextMethod === 'otp'
          ? 'Email verification set to 6-digit OTP code'
          : 'Email verification set to confirmation link',
      )
    } catch (methodError) {
      setError(toErrorMessage(methodError))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader
        title="Sign-up & authentication"
        description="Control whether new agency sign-ups must verify their email address before signing in."
        actions={
          <Badge tone={requireVerification ? 'positive' : 'caution'}>
            {requireVerification ? 'Verification required' : 'Verification disabled'}
          </Badge>
        }
      />
      <CardBody className="space-y-4">
        <div className="flex items-start justify-between gap-6">
          <div className="min-w-0 flex-1 space-y-1">
            <label
              htmlFor="require-email-verification"
              className="text-ink text-[0.875rem] font-medium"
            >
              Require email verification on sign-up
            </label>
            <p className="text-ink-muted text-[0.8125rem] leading-5">
              When disabled, new users skip email confirmation and enter onboarding immediately.
              They will still see an in-app notification reminding them to verify their email.
            </p>
          </div>
          <Switch
            id="require-email-verification"
            checked={requireVerification}
            disabled={saving}
            onChange={(event) => void handleToggle(event.target.checked)}
          />
        </div>

        {requireVerification ? (
          <div className="border-line flex flex-wrap items-start justify-between gap-4 border-t pt-4">
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-ink text-[0.875rem] font-medium">Verification method</p>
              <p className="text-ink-muted text-[0.8125rem] leading-5">
                Choose whether new sign-ups enter an email OTP code or click a confirmation link.
                Make sure your Supabase Confirm Signup email template includes{' '}
                <code className="text-ink font-mono text-[0.75rem]">{'{{ .Token }}'}</code> for OTP
                codes.
              </p>
            </div>
            <div
              role="group"
              aria-label="Verification method"
              className="border-line bg-surface-inset inline-flex shrink-0 rounded-md border p-0.5"
            >
              <button
                type="button"
                disabled={saving}
                aria-pressed={verificationMethod === 'otp'}
                onClick={() => void handleMethodChange('otp')}
                className={
                  verificationMethod === 'otp'
                    ? 'bg-surface text-ink shadow-raised rounded px-3 py-1.5 text-[0.8125rem] font-medium'
                    : 'text-ink-muted hover:text-ink rounded px-3 py-1.5 text-[0.8125rem] font-medium'
                }
              >
                OTP code
              </button>
              <button
                type="button"
                disabled={saving}
                aria-pressed={verificationMethod === 'link'}
                onClick={() => void handleMethodChange('link')}
                className={
                  verificationMethod === 'link'
                    ? 'bg-surface text-ink shadow-raised rounded px-3 py-1.5 text-[0.8125rem] font-medium'
                    : 'text-ink-muted hover:text-ink rounded px-3 py-1.5 text-[0.8125rem] font-medium'
                }
              >
                Email link
              </button>
            </div>
          </div>
        ) : null}

        {error ? <p className="text-critical-700 text-[0.8125rem]">{error}</p> : null}
      </CardBody>
    </Card>
  )
}

/** Who is selling Ztrack, and whether Razorpay is connected. */
export function AdminSettingsPage() {
  const settings = usePlatformSettings()

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Settings"
        description="Your company details, sign-up rules, and payments."
      />

      <Card>
        <CardHeader title="Company" />
        {settings.isLoading ? (
          <CardBody>
            <Skeleton className="h-20 w-full" />
          </CardBody>
        ) : settings.isError ? (
          <CardBody>
            <ErrorState error={settings.error} onRetry={() => void settings.refetch()} />
          </CardBody>
        ) : settings.data ? (
          <CompanyForm
            key={`${settings.data.company_name ?? ''}:${settings.data.support_email ?? ''}`}
            settings={settings.data}
          />
        ) : null}
      </Card>

      {settings.data ? <SignupVerificationCard settings={settings.data} /> : null}

      <RazorpayCard
        lastWebhookAt={settings.data?.last_webhook_at ?? null}
        lastWebhookEvent={settings.data?.last_webhook_event ?? null}
      />
    </div>
  )
}
