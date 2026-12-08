import { useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Copy, CreditCard, Mail, Plug, Radio, Unplug } from 'lucide-react'
import { useState } from 'react'

import { paths } from '@/app/routes/paths'
import {
  Alert,
  Badge,
  Button,
  ButtonLink,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  Field,
  Input,
  PageHeader,
  Skeleton,
  useToast,
} from '@/components/ui'
import { connectRazorpayIntegration, disconnectRazorpayIntegration } from '@/features/platform/api'
import { usePlatformSettings, useRazorpayStatus } from '@/features/platform/queries'
import { formatDateTime } from '@/lib/datetime/format'
import { toErrorMessage } from '@/lib/supabase/errors'

const RECOMMENDED_WEBHOOK_EVENTS = [
  'subscription.authenticated',
  'subscription.activated',
  'subscription.charged',
  'subscription.pending',
  'subscription.halted',
  'subscription.paused',
  'subscription.resumed',
  'subscription.cancelled',
  'subscription.completed',
  'payment.failed',
] as const

export function AdminIntegrationsPage() {
  const client = useQueryClient()
  const toast = useToast()
  const status = useRazorpayStatus()
  const settings = usePlatformSettings()

  const [editing, setEditing] = useState(false)
  const [confirmDisconnect, setConfirmDisconnect] = useState(false)
  const [keyId, setKeyId] = useState('')
  const [keySecret, setKeySecret] = useState('')
  const [webhookSecret, setWebhookSecret] = useState('')
  const [saving, setSaving] = useState(false)
  const [disconnecting, setDisconnecting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const refresh = () => client.invalidateQueries({ queryKey: ['platform'] })

  const handleConnect = async (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)
    if (!keyId.trim().startsWith('rzp_test_') && !keyId.trim().startsWith('rzp_live_')) {
      setError('Key ID must start with rzp_test_ or rzp_live_.')
      return
    }
    if (keySecret.trim().length < 8) {
      setError('Enter your Razorpay Key Secret.')
      return
    }
    setSaving(true)
    try {
      await connectRazorpayIntegration({
        keyId: keyId.trim(),
        keySecret: keySecret.trim(),
        webhookSecret: webhookSecret.trim(),
      })
      setKeyId('')
      setKeySecret('')
      setWebhookSecret('')
      setEditing(false)
      await refresh()
      toast.success('Razorpay connected and verified')
    } catch (connectError) {
      setError(toErrorMessage(connectError))
    } finally {
      setSaving(false)
    }
  }

  const handleDisconnect = async () => {
    setDisconnecting(true)
    setError(null)
    try {
      await disconnectRazorpayIntegration()
      setConfirmDisconnect(false)
      setEditing(false)
      await refresh()
      toast.success('Razorpay disconnected')
    } catch (disconnectError) {
      setError(toErrorMessage(disconnectError))
    } finally {
      setDisconnecting(false)
    }
  }

  const data = status.data
  const isConnected = Boolean(data?.configured)
  const showForm = editing || (data !== undefined && !isConnected)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Integrations"
        description="Connect payment gateways and review platform services used across every agency workspace."
      />

      {/* Razorpay Subscriptions */}
      <Card>
        <CardHeader
          title={
            <span className="flex items-center gap-2">
              <CreditCard className="text-brand-700 size-4" aria-hidden="true" />
              Razorpay Subscriptions
            </span>
          }
          description="Automatic monthly and yearly recurring billing, free trials, UPI Autopay mandates, and card renewals for agency plans."
          actions={
            isConnected ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="secondary" onClick={() => setEditing((v) => !v)}>
                  {editing ? 'Cancel' : 'Update credentials'}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  leadingIcon={<Unplug className="size-3.5" aria-hidden="true" />}
                  onClick={() => setConfirmDisconnect(true)}
                >
                  Disconnect
                </Button>
              </div>
            ) : null
          }
        />

        <CardBody className="space-y-5">
          {status.isLoading ? (
            <Skeleton className="h-24 w-full" />
          ) : status.isError ? (
            <Alert tone="caution" title="Razorpay status unavailable">
              Could not reach the agency-subscription function. Verify Edge Functions are running
              and try again.
            </Alert>
          ) : data ? (
            <>
              <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1">
                  <dt className="text-ink-subtle text-[0.75rem]">Connection</dt>
                  <dd className="flex items-center gap-2">
                    {isConnected ? (
                      <Badge tone={data.mode === 'live' ? 'positive' : 'info'}>
                        <CheckCircle2 className="me-1 size-3" aria-hidden="true" />
                        Connected ({data.mode === 'live' ? 'Live' : 'Test'})
                      </Badge>
                    ) : (
                      <Badge tone="caution">Not connected</Badge>
                    )}
                  </dd>
                </div>

                <div className="space-y-1">
                  <dt className="text-ink-subtle text-[0.75rem]">Key ID</dt>
                  <dd className="font-mono text-[0.8125rem]">
                    {data.keyIdMasked ?? '—'}
                    {data.source === 'env' ? (
                      <span className="text-ink-subtle ms-1.5 font-sans text-[0.75rem]">(env)</span>
                    ) : null}
                  </dd>
                </div>

                <div className="space-y-1">
                  <dt className="text-ink-subtle text-[0.75rem]">Webhook secret</dt>
                  <dd>
                    <Badge tone={data.webhookSecretSet ? 'positive' : 'caution'}>
                      {data.webhookSecretSet ? 'Configured' : 'Not set'}
                    </Badge>
                  </dd>
                </div>

                <div className="space-y-1">
                  <dt className="text-ink-subtle text-[0.75rem]">Last webhook</dt>
                  <dd className="text-[0.8125rem]">
                    {settings.data?.last_webhook_at
                      ? `${formatDateTime(new Date(settings.data.last_webhook_at), { locale: 'en', timeZone: 'UTC' })} UTC`
                      : 'None received yet'}
                  </dd>
                </div>
              </dl>

              {showForm ? (
                <form
                  onSubmit={(event) => void handleConnect(event)}
                  className="border-line bg-surface-muted/40 space-y-4 rounded-lg border p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[0.875rem] font-semibold">
                      {isConnected
                        ? 'Update Razorpay credentials'
                        : 'Connect your Razorpay account'}
                    </p>
                    <Badge tone="neutral">Verified live on save</Badge>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field
                      label="Razorpay Key ID"
                      hint="Starts with rzp_test_ (sandbox) or rzp_live_ (production)."
                      required
                    >
                      <Input
                        placeholder="rzp_live_xxxxxxxxxxxxxx"
                        value={keyId}
                        onChange={(event) => setKeyId(event.target.value)}
                        autoComplete="off"
                      />
                    </Field>
                    <Field label="Razorpay Key Secret" hint="Stored server-side only." required>
                      <Input
                        type="password"
                        placeholder="••••••••••••••••"
                        value={keySecret}
                        onChange={(event) => setKeySecret(event.target.value)}
                        autoComplete="new-password"
                      />
                    </Field>
                    <Field
                      label="Webhook Secret"
                      hint="Recommended so recurring renewals and trial activations sync automatically."
                      className="sm:col-span-2"
                    >
                      <Input
                        type="password"
                        placeholder="Optional webhook signing secret"
                        value={webhookSecret}
                        onChange={(event) => setWebhookSecret(event.target.value)}
                        autoComplete="new-password"
                      />
                    </Field>
                  </div>

                  {error ? <p className="text-critical-700 text-[0.8125rem]">{error}</p> : null}

                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="submit"
                      variant="primary"
                      isLoading={saving}
                      leadingIcon={<Plug className="size-4" aria-hidden="true" />}
                    >
                      {isConnected ? 'Save & verify connection' : 'Connect Razorpay'}
                    </Button>
                    {editing ? (
                      <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
                        Cancel
                      </Button>
                    ) : null}
                  </div>
                </form>
              ) : null}

              <div className="border-line space-y-3 border-t pt-4">
                <Field
                  label="Webhook endpoint URL"
                  hint="Add this endpoint in Razorpay Dashboard → Account & Settings → Webhooks."
                >
                  <div className="flex gap-2">
                    <Input
                      readOnly
                      value={data.webhookUrl}
                      className="font-mono text-[0.8125rem]"
                    />
                    <Button
                      variant="secondary"
                      leadingIcon={<Copy className="size-4" aria-hidden="true" />}
                      onClick={() => {
                        void navigator.clipboard
                          .writeText(data.webhookUrl)
                          .then(() => toast.success('Webhook URL copied'))
                      }}
                    >
                      Copy
                    </Button>
                  </div>
                </Field>

                <div>
                  <p className="text-ink-subtle mb-1.5 text-[0.75rem]">
                    Enable these subscription events in Razorpay:
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {RECOMMENDED_WEBHOOK_EVENTS.map((ev) => (
                      <code
                        key={ev}
                        className="bg-surface-inset text-ink-muted rounded px-2 py-0.5 text-[0.75rem]"
                      >
                        {ev}
                      </code>
                    ))}
                  </div>
                </div>
              </div>
            </>
          ) : null}
        </CardBody>
      </Card>

      {/* Secondary platform service cards */}
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <Mail className="text-ink-subtle size-4" aria-hidden="true" />
                Transactional Email (SMTP)
              </span>
            }
            description="Sign-up verification, password resets, and team invitations send through your mail server."
            actions={
              <Badge
                tone={
                  settings.data && !settings.data.require_email_verification
                    ? 'caution'
                    : 'positive'
                }
              >
                {settings.data && !settings.data.require_email_verification
                  ? 'Sign-up verification disabled'
                  : 'Sign-up verification active'}
              </Badge>
            }
          />
          <CardBody className="space-y-3 text-[0.8125rem]">
            <p className="text-ink-muted">
              Managed at the server environment level (
              <code className="text-ink">mail.zkqy.in</code>
              ). Every agency workspace shares reliable transactional delivery.
            </p>
            <div>
              <ButtonLink to={paths.adminSettings} size="sm" variant="secondary">
                Configure sign-up verification in Settings
              </ButtonLink>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title={
              <span className="flex items-center gap-2">
                <Radio className="text-ink-subtle size-4" aria-hidden="true" />
                GPS Fleet Adapters
              </span>
            }
            description="Each agency connects its own GPS account inside its Fleet Tracking workspace."
            actions={<Badge tone="info">12 providers</Badge>}
          />
          <CardBody className="text-ink-muted text-[0.8125rem]">
            Supports Wialon, Traccar, Flespi, GPSWOX, Navixy, Tracksolid Pro, Samsara, Geotab, One
            Step GPS, LocoNav, Fleetx, and WheelsEye.
          </CardBody>
        </Card>
      </div>

      <ConfirmDialog
        open={confirmDisconnect}
        onOpenChange={setConfirmDisconnect}
        title="Disconnect Razorpay?"
        description="Stored Razorpay keys will be removed and agencies will not be able to purchase paid plans until you reconnect. Existing active records remain untouched."
        confirmLabel="Disconnect"
        tone="danger"
        isPending={disconnecting}
        onConfirm={() => void handleDisconnect()}
      />
    </div>
  )
}
