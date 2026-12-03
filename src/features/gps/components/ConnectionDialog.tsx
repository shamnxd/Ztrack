import { CheckCircle2, ShieldCheck } from 'lucide-react'
import { type FormEvent, useMemo, useState } from 'react'

import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  Field,
  Input,
  Select,
  useToast,
} from '@/components/ui'
import { useOrganization } from '@/features/workspace/workspace-context'
import { getAppName } from '@/lib/config/env'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { GpsProvider, GpsProviderConnection } from '@/types/database'

import type { ProviderAccountSummary } from '../api'
import { GPS_PROVIDERS, getGpsProviderMeta } from '../providers'
import { useSaveConnection, useTestConnection } from '../queries'

export interface ConnectionDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Present when replacing the credential on an existing connection. */
  connection?: GpsProviderConnection | null
}

/**
 * Links any supported GPS tracking provider or replaces the stored credential
 * on an existing connection. Secrets go once to Supabase Vault and are wiped
 * immediately from client memory.
 */
export function ConnectionDialog({ open, onOpenChange, connection }: ConnectionDialogProps) {
  const organization = useOrganization()
  const toast = useToast()
  const rotating = Boolean(connection)

  const initialProvider: GpsProvider = connection?.provider ?? 'wialon'
  const [provider, setProvider] = useState<GpsProvider>(initialProvider)
  const providerMeta = useMemo(() => getGpsProviderMeta(provider), [provider])

  const [label, setLabel] = useState(connection?.label ?? providerMeta.label)
  const [labelEdited, setLabelEdited] = useState(Boolean(connection))

  const [host, setHost] = useState<string>(() => {
    const current = connection?.base_url
    const hosts = getGpsProviderMeta(initialProvider).hosts
    if (!current) return hosts[0]?.value ?? 'custom'
    return hosts.some((entry) => entry.value === current) ? current : 'custom'
  })
  const [customUrl, setCustomUrl] = useState(() => {
    const current = connection?.base_url
    const hosts = getGpsProviderMeta(initialProvider).hosts
    return current && !hosts.some((entry) => entry.value === current) ? current : ''
  })

  const [token, setToken] = useState('')
  const [geotabDb, setGeotabDb] = useState('')
  const [geotabUser, setGeotabUser] = useState('')
  const [geotabPassword, setGeotabPassword] = useState('')
  const [verified, setVerified] = useState<ProviderAccountSummary | null>(null)

  const test = useTestConnection()
  const save = useSaveConnection()

  const baseUrl = host === 'custom' ? customUrl.trim() : host

  const effectiveToken = useMemo(() => {
    if (providerMeta.credentialMode === 'geotab') {
      const db = geotabDb.trim()
      const user = geotabUser.trim()
      const pass = geotabPassword
      if (!db || !user || !pass) return ''
      return JSON.stringify({ database: db, userName: user, password: pass })
    }
    return token.trim()
  }, [providerMeta.credentialMode, geotabDb, geotabUser, geotabPassword, token])

  function clearSecrets() {
    setToken('')
    setGeotabDb('')
    setGeotabUser('')
    setGeotabPassword('')
    setVerified(null)
  }

  function reset() {
    clearSecrets()
    test.reset()
    save.reset()
  }

  function handleProviderChange(nextId: GpsProvider) {
    const nextMeta = getGpsProviderMeta(nextId)
    setProvider(nextId)
    if (!labelEdited) setLabel(nextMeta.label)
    setHost(nextMeta.hosts[0]?.value ?? 'custom')
    setCustomUrl('')
    clearSecrets()
    test.reset()
    save.reset()
  }

  async function onTest() {
    setVerified(null)
    try {
      const account = await test.mutateAsync({
        organizationId: organization.id,
        provider,
        baseUrl: rotating && effectiveToken === '' && connection ? connection.base_url : baseUrl,
        ...(effectiveToken === '' ? {} : { token: effectiveToken }),
        ...(connection ? { connectionId: connection.id } : {}),
      })
      setVerified(account)
    } catch {
      // Handled inline by mutation error state.
    }
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    if (effectiveToken === '') return

    try {
      await save.mutateAsync({
        provider,
        label: label.trim() === '' ? providerMeta.label : label.trim(),
        baseUrl,
        token: effectiveToken,
        ...(connection ? { connectionId: connection.id } : {}),
      })
      clearSecrets()
      toast.success(
        rotating ? 'Credential replaced' : 'Provider connected',
        rotating
          ? 'The new credential is stored. Synchronise to confirm the provider accepts it.'
          : 'Synchronise devices to bring your trackers in.',
      )
      onOpenChange(false)
      reset()
    } catch {
      // Shown inline below.
    }
  }

  const hostOptions = [
    ...providerMeta.hosts.map((entry) => ({ value: entry.value, label: entry.label })),
    ...(providerMeta.allowCustomHost
      ? [{ value: 'custom', label: `Custom ${providerMeta.label} server URL` }]
      : []),
  ]

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset()
        onOpenChange(next)
      }}
    >
      <DialogContent
        title={rotating ? 'Replace provider credential' : 'Connect a tracking provider'}
        description={
          rotating
            ? 'The current token cannot be shown — it is stored encrypted and is not readable by anyone, including you. Paste the replacement.'
            : `${getAppName()} reads positions from your existing tracking account. Nothing is sent to your vehicles.`
        }
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => onOpenChange(false)} type="button">
              Cancel
            </Button>
            <Button
              variant="secondary"
              type="button"
              onClick={() => void onTest()}
              isLoading={test.isPending}
              disabled={baseUrl === '' || (effectiveToken === '' && !rotating)}
            >
              Test connection
            </Button>
            <Button
              type="submit"
              form="gps-connection-form"
              isLoading={save.isPending}
              disabled={effectiveToken === '' || baseUrl === ''}
            >
              {rotating ? 'Replace credential' : 'Connect'}
            </Button>
          </>
        }
      >
        <form
          id="gps-connection-form"
          onSubmit={(event) => void onSubmit(event)}
          className="space-y-4"
        >
          <Field label="Provider" hint={providerMeta.summary} required>
            <Select
              value={provider}
              disabled={rotating}
              options={GPS_PROVIDERS.map((entry) => ({
                value: entry.id,
                label: entry.label,
              }))}
              onChange={(event) => handleProviderChange(event.target.value as GpsProvider)}
            />
          </Field>

          <Field label="Name" hint="How this connection is referred to across the workspace.">
            <Input
              value={label}
              onChange={(event) => {
                setLabel(event.target.value)
                setLabelEdited(true)
              }}
              maxLength={80}
            />
          </Field>

          <Field label="Server" required>
            <Select
              value={host}
              onChange={(event) => {
                setHost(event.target.value)
                setVerified(null)
              }}
              options={hostOptions}
            />
          </Field>

          {host === 'custom' ? (
            <Field
              label="Server address"
              hint={`The https:// address of your ${providerMeta.label} server.`}
              required
              error={
                customUrl !== '' && !/^https:\/\//i.test(customUrl)
                  ? 'Must start with https://'
                  : undefined
              }
            >
              <Input
                value={customUrl}
                onChange={(event) => {
                  setCustomUrl(event.target.value)
                  setVerified(null)
                }}
                placeholder={providerMeta.customHostPlaceholder ?? 'https://gps.example.com'}
                inputMode="url"
                autoComplete="off"
              />
            </Field>
          ) : null}

          {providerMeta.credentialMode === 'geotab' ? (
            <div className="grid gap-4 sm:grid-cols-3">
              <Field label="Database" required>
                <Input
                  value={geotabDb}
                  onChange={(event) => {
                    setGeotabDb(event.target.value)
                    setVerified(null)
                  }}
                  placeholder="my_fleet_db"
                  autoComplete="off"
                  data-1p-ignore
                  data-lpignore="true"
                />
              </Field>
              <Field label="Username" required>
                <Input
                  value={geotabUser}
                  onChange={(event) => {
                    setGeotabUser(event.target.value)
                    setVerified(null)
                  }}
                  placeholder="reader@agency.com"
                  autoComplete="off"
                  data-1p-ignore
                  data-lpignore="true"
                />
              </Field>
              <Field label="Password" required>
                <Input
                  type="password"
                  value={geotabPassword}
                  onChange={(event) => {
                    setGeotabPassword(event.target.value)
                    setVerified(null)
                  }}
                  autoComplete="off"
                  data-1p-ignore
                  data-lpignore="true"
                />
              </Field>
            </div>
          ) : (
            <Field
              label={
                rotating ? `New ${providerMeta.tokenLabel.toLowerCase()}` : providerMeta.tokenLabel
              }
              hint={`${providerMeta.tokenHint} ${getAppName()} stores it encrypted and never shows it again.`}
              required
            >
              <Input
                type="password"
                value={token}
                onChange={(event) => {
                  setToken(event.target.value)
                  setVerified(null)
                }}
                autoComplete="off"
                spellCheck={false}
                data-1p-ignore
                data-lpignore="true"
              />
            </Field>
          )}

          <div className="border-line bg-surface-inset text-ink-muted flex gap-2.5 rounded-md border px-3 py-2.5 text-[0.75rem] leading-4">
            <ShieldCheck className="text-ink-subtle mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <p>
              This credential is sent once to {getAppName()}&rsquo;s server and stored in an
              encrypted vault that the browser cannot read. It is used only to read unit lists,
              positions and history. {getAppName()} sends no commands to your trackers.
            </p>
          </div>

          {test.isError ? <Alert tone="critical">{toErrorMessage(test.error)}</Alert> : null}
          {save.isError ? <Alert tone="critical">{toErrorMessage(save.error)}</Alert> : null}

          {verified ? (
            <Alert tone="positive" title="The provider answered">
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="size-3.5" aria-hidden="true" />
                  {verified.accountLabel ?? 'Account verified'}
                </span>
                <span>
                  {verified.unitCount} {verified.unitCount === 1 ? 'device' : 'devices'} visible
                </span>
                <span className="text-[0.75rem] opacity-80">{verified.host}</span>
              </span>
            </Alert>
          ) : null}
        </form>
      </DialogContent>
    </Dialog>
  )
}
