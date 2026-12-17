import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Check, Clock, Copy, KeyRound, Trash2, Users } from 'lucide-react'
import { useState } from 'react'

import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Field,
  Input,
  PageHeader,
  SkeletonTable,
  useToast,
} from '@/components/ui'
import {
  type CreatedPlatformDemoAccount,
  createPlatformDemoAccount,
  deletePlatformDemoAccount,
} from '@/features/platform/api'
import { usePlatformDemoAccounts } from '@/features/platform/queries'
import {
  ALL_FEATURES,
  CUSTOM_AGENCY_FEATURES,
  PLAN_FEATURES,
  type PlanFeatureKey,
} from '@/features/subscription/features'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { PlatformDemoAccountRow } from '@/types/database'

type QuotaKey = 'max_vehicles' | 'max_team_members' | 'max_drivers'

interface LimitDraft {
  readonly unlimited: boolean
  readonly value: string
}

const DEFAULT_FEATURES = (): Record<PlanFeatureKey, boolean> => {
  const next = {} as Record<PlanFeatureKey, boolean>
  for (const feature of ALL_FEATURES) {
    next[feature.key] = feature.category !== 'addon'
  }
  return next
}

const DEFAULT_LIMITS = (): Record<QuotaKey, LimitDraft> => ({
  max_vehicles: { unlimited: true, value: '10' },
  max_team_members: { unlimited: true, value: '5' },
  max_drivers: { unlimited: true, value: '10' },
})

const QUOTA_CONFIGS: ReadonlyArray<{
  readonly key: QuotaKey
  readonly label: string
  readonly max: number
}> = [
  { key: 'max_vehicles', label: 'Vehicles limit', max: 100000 },
  { key: 'max_team_members', label: 'Team members limit', max: 10000 },
  { key: 'max_drivers', label: 'Drivers limit', max: 10000 },
]

function formatRemainingTime(expiresAtIso: string): string {
  const diffMs = new Date(expiresAtIso).getTime() - Date.now()
  if (!Number.isFinite(diffMs) || diffMs <= 0) return 'Expired (cleaning up)'
  const minutes = Math.ceil(diffMs / 60_000)
  return `${minutes} min left`
}

function summarizeDemoLimits(limits: PlatformDemoAccountRow['limits_snapshot']): string {
  const parts = [
    limits.max_vehicles === null || limits.max_vehicles === undefined
      ? 'Unlimited vehicles'
      : `${limits.max_vehicles} vehicles`,
    limits.max_team_members === null || limits.max_team_members === undefined
      ? 'Unlimited team'
      : `${limits.max_team_members} team`,
    limits.max_drivers === null || limits.max_drivers === undefined
      ? 'Unlimited drivers'
      : `${limits.max_drivers} drivers`,
  ]
  return parts.join(' · ')
}

function parseQuota(draft: LimitDraft, maxAllowed: number, labelText: string): number | null {
  if (draft.unlimited) return null
  const parsed = Number.parseInt(draft.value.trim(), 10)
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > maxAllowed) {
    throw new Error(`${labelText} must be between 1 and ${maxAllowed}, or set to Unlimited.`)
  }
  return parsed
}

/** Dedicated workspace for creating and managing 1-hour self-destructing demo logins. */
export function AdminTemporaryDemosPage() {
  const queryClient = useQueryClient()
  const toast = useToast()

  const demoAccountsQuery = usePlatformDemoAccounts()
  const demoAccounts = demoAccountsQuery.data ?? []

  const [label, setLabel] = useState('Ztrack Live Demo')
  const [features, setFeatures] = useState<Record<PlanFeatureKey, boolean>>(DEFAULT_FEATURES)
  const [limits, setLimits] = useState<Record<QuotaKey, LimitDraft>>(DEFAULT_LIMITS)
  const [creating, setCreating] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [createdResult, setCreatedResult] = useState<CreatedPlatformDemoAccount | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const deleteDemo = useMutation({
    mutationFn: (demoId: string) => deletePlatformDemoAccount(demoId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['platform', 'demo-accounts'] })
      await queryClient.invalidateQueries({ queryKey: ['platform', 'agencies'] })
      toast.success('Temporary demo ID and all its records deleted')
    },
    onError: (error: unknown) => {
      toast.error('Could not delete demo ID', toErrorMessage(error))
    },
  })

  const selectedFeatureCount = Object.values(features).filter(Boolean).length

  const toggleAll = (value: boolean) => {
    const next = {} as Record<PlanFeatureKey, boolean>
    for (const feature of ALL_FEATURES) {
      next[feature.key] = value
    }
    setFeatures(next)
  }

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setCopiedKey(key)
      toast.success('Copied to clipboard')
    } catch {
      toast.error('Copy failed')
    }
  }

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault()
    setFormError(null)

    let parsedLimits: {
      max_vehicles: number | null
      max_team_members: number | null
      max_drivers: number | null
    }
    try {
      parsedLimits = {
        max_vehicles: parseQuota(limits.max_vehicles, 100000, 'Vehicle limit'),
        max_team_members: parseQuota(limits.max_team_members, 10000, 'Team member limit'),
        max_drivers: parseQuota(limits.max_drivers, 10000, 'Driver limit'),
      }
    } catch (validationError) {
      setFormError(
        validationError instanceof Error ? validationError.message : 'Enter valid quota limits.',
      )
      return
    }

    setCreating(true)
    try {
      const result = await createPlatformDemoAccount({
        label,
        features,
        limits: parsedLimits,
      })
      setCreatedResult(result)
      setCopiedKey(null)
      await queryClient.invalidateQueries({ queryKey: ['platform', 'demo-accounts'] })
      await queryClient.invalidateQueries({ queryKey: ['platform', 'agencies'] })
      toast.success('Temporary demo ID created (valid for 1 hour)')
    } catch (createError) {
      setFormError(toErrorMessage(createError))
    } finally {
      setCreating(false)
    }
  }

  const signInUrl = typeof window !== 'undefined' ? `${window.location.origin}/sign-in` : '/sign-in'
  const bundleText = createdResult
    ? [
        `Ztrack Demo Login (expires in 1 hour)`,
        `URL: ${signInUrl}`,
        `ID: ${createdResult.credentials.email}`,
        `Password: ${createdResult.credentials.password}`,
      ].join('\n')
    : ''

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Temporary demo IDs"
        description="Create temporary 1-hour demo accounts with tailored features and limits. Each login and all data created with it delete automatically after 1 hour."
      />

      {createdResult ? (
        <Card className="border-brand-500/40 bg-brand-50/30 dark:bg-brand-950/20">
          <CardHeader
            title="Temporary demo login ready"
            description="Share this temporary ID and password with the prospect. Both the account and every record created inside it delete automatically after 1 hour."
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="caution">
                  <Clock className="me-1 inline size-3" aria-hidden="true" />
                  Expires in 60 min
                </Badge>
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  leadingIcon={
                    copiedKey === 'bundle' ? (
                      <Check className="size-4" aria-hidden="true" />
                    ) : (
                      <Copy className="size-4" aria-hidden="true" />
                    )
                  }
                  onClick={() => void handleCopy('bundle', bundleText)}
                >
                  Copy ID &amp; password
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setCreatedResult(null)}
                >
                  Dismiss
                </Button>
              </div>
            }
          />
          <CardBody>
            <div className="grid gap-4 md:grid-cols-3">
              <Field label="Sign-in URL">
                <div className="flex gap-2">
                  <Input readOnly value={signInUrl} className="font-mono text-xs" />
                  <Button
                    type="button"
                    variant="secondary"
                    aria-label="Copy sign-in URL"
                    onClick={() => void handleCopy('url', signInUrl)}
                  >
                    {copiedKey === 'url' ? (
                      <Check className="size-4" aria-hidden="true" />
                    ) : (
                      <Copy className="size-4" aria-hidden="true" />
                    )}
                  </Button>
                </div>
              </Field>
              <Field label="Demo ID (login email)">
                <div className="flex gap-2">
                  <Input readOnly value={createdResult.credentials.email} className="font-mono" />
                  <Button
                    type="button"
                    variant="secondary"
                    aria-label="Copy demo ID"
                    onClick={() => void handleCopy('email', createdResult.credentials.email)}
                  >
                    {copiedKey === 'email' ? (
                      <Check className="size-4" aria-hidden="true" />
                    ) : (
                      <Copy className="size-4" aria-hidden="true" />
                    )}
                  </Button>
                </div>
              </Field>
              <Field label="Temporary password">
                <div className="flex gap-2">
                  <Input
                    readOnly
                    value={createdResult.credentials.password}
                    className="font-mono"
                  />
                  <Button
                    type="button"
                    variant="secondary"
                    aria-label="Copy demo password"
                    onClick={() => void handleCopy('password', createdResult.credentials.password)}
                  >
                    {copiedKey === 'password' ? (
                      <Check className="size-4" aria-hidden="true" />
                    ) : (
                      <Copy className="size-4" aria-hidden="true" />
                    )}
                  </Button>
                </div>
              </Field>
            </div>
          </CardBody>
        </Card>
      ) : null}

      <div className="grid items-start gap-6 xl:grid-cols-12">
        {/* Left: Generator Builder */}
        <Card className="xl:col-span-7">
          <CardHeader
            title="Create a new demo"
            description="Auto-generates an email ID and password scoped strictly to the selected features and limits."
          />
          <CardBody>
            <form onSubmit={(e) => void handleCreate(e)} className="space-y-6">
              {formError ? <Alert tone="critical">{formError}</Alert> : null}

              <Field
                label="Demo label"
                hint="Shown in the workspace header and in the active demo IDs list."
              >
                <Input
                  value={label}
                  maxLength={120}
                  placeholder="Ztrack Live Demo"
                  onChange={(event) => setLabel(event.target.value)}
                />
              </Field>

              <div className="space-y-2.5">
                <p className="text-ink text-[0.875rem] font-medium">Limits (Limit or Unlimited)</p>
                <div className="divide-line border-line divide-y rounded-md border">
                  {QUOTA_CONFIGS.map((cfg) => {
                    const draft = limits[cfg.key]
                    return (
                      <div
                        key={cfg.key}
                        className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5"
                      >
                        <span className="text-ink text-[0.8125rem] font-medium">{cfg.label}</span>
                        <div className="flex items-center gap-2">
                          <div
                            role="group"
                            aria-label={`${cfg.label} mode`}
                            className="border-line bg-surface-inset inline-flex rounded-md border p-0.5"
                          >
                            <button
                              type="button"
                              aria-pressed={draft.unlimited}
                              onClick={() =>
                                setLimits((prev) => ({
                                  ...prev,
                                  [cfg.key]: { ...prev[cfg.key], unlimited: true },
                                }))
                              }
                              className={
                                draft.unlimited
                                  ? 'bg-surface text-ink shadow-raised rounded px-2.5 py-1 text-xs font-medium'
                                  : 'text-ink-muted hover:text-ink rounded px-2.5 py-1 text-xs font-medium'
                              }
                            >
                              Unlimited
                            </button>
                            <button
                              type="button"
                              aria-pressed={!draft.unlimited}
                              onClick={() =>
                                setLimits((prev) => ({
                                  ...prev,
                                  [cfg.key]: { ...prev[cfg.key], unlimited: false },
                                }))
                              }
                              className={
                                !draft.unlimited
                                  ? 'bg-surface text-ink shadow-raised rounded px-2.5 py-1 text-xs font-medium'
                                  : 'text-ink-muted hover:text-ink rounded px-2.5 py-1 text-xs font-medium'
                              }
                            >
                              Limited
                            </button>
                          </div>
                          {!draft.unlimited ? (
                            <Input
                              type="number"
                              min={1}
                              max={cfg.max}
                              aria-label={`${cfg.label} value`}
                              value={draft.value}
                              onChange={(event) =>
                                setLimits((prev) => ({
                                  ...prev,
                                  [cfg.key]: { ...prev[cfg.key], value: event.target.value },
                                }))
                              }
                              className="w-24"
                            />
                          ) : null}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <p className="text-ink text-[0.875rem] font-medium">
                      Features &amp; add-ons for this demo
                    </p>
                    <Badge tone="neutral">
                      {selectedFeatureCount}/{ALL_FEATURES.length}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button type="button" size="sm" variant="ghost" onClick={() => toggleAll(true)}>
                      Select all
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => toggleAll(false)}
                    >
                      Clear all
                    </Button>
                  </div>
                </div>

                <div className="space-y-4">
                  <div>
                    <p className="text-ink-subtle mb-2 text-[0.75rem] font-semibold tracking-wide uppercase">
                      Custom add-ons
                    </p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {CUSTOM_AGENCY_FEATURES.map((feature) => (
                        <label
                          key={feature.key}
                          className="border-line hover:bg-surface-muted/40 flex cursor-pointer items-center gap-2.5 rounded-md border px-3 py-2 text-[0.8125rem]"
                        >
                          <input
                            type="checkbox"
                            checked={Boolean(features[feature.key])}
                            onChange={(event) =>
                              setFeatures((prev) => ({
                                ...prev,
                                [feature.key]: event.target.checked,
                              }))
                            }
                            className="size-4 accent-[var(--color-brand-600)]"
                          />
                          <span className="text-ink font-medium">{feature.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  <div>
                    <p className="text-ink-subtle mb-2 text-[0.75rem] font-semibold tracking-wide uppercase">
                      Core modules
                    </p>
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {PLAN_FEATURES.map((feature) => (
                        <label
                          key={feature.key}
                          className="border-line hover:bg-surface-muted/40 flex cursor-pointer items-center gap-2.5 rounded-md border px-3 py-2 text-[0.8125rem]"
                        >
                          <input
                            type="checkbox"
                            checked={Boolean(features[feature.key])}
                            onChange={(event) =>
                              setFeatures((prev) => ({
                                ...prev,
                                [feature.key]: event.target.checked,
                              }))
                            }
                            className="size-4 accent-[var(--color-brand-600)]"
                          />
                          <span className="text-ink font-medium">{feature.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              <div className="border-line flex flex-wrap items-center justify-between gap-3 border-t pt-4">
                <p className="text-ink-subtle text-xs">
                  Account &amp; created data auto-delete after 1 hour.
                </p>
                <Button
                  type="submit"
                  variant="primary"
                  isLoading={creating}
                  leadingIcon={<KeyRound aria-hidden="true" />}
                >
                  Create demo ID &amp; pass
                </Button>
              </div>
            </form>
          </CardBody>
        </Card>

        {/* Right: Active Demo IDs */}
        <Card className="xl:col-span-5">
          <CardHeader
            title="Active demo IDs"
            description="Currently running 1-hour demo workspaces."
            actions={<Badge tone="info">{demoAccounts.length} active</Badge>}
          />
          {demoAccountsQuery.isLoading ? (
            <SkeletonTable rows={3} columns={3} />
          ) : demoAccountsQuery.isError ? (
            <CardBody>
              <ErrorState
                error={demoAccountsQuery.error}
                onRetry={() => void demoAccountsQuery.refetch()}
              />
            </CardBody>
          ) : demoAccounts.length === 0 ? (
            <CardBody>
              <EmptyState
                size="sm"
                icon={Users}
                title="No active temporary demo IDs"
                description="Use the form on this page to generate a temporary ID and password with selected features and limits."
              />
            </CardBody>
          ) : (
            <div className="divide-line divide-y">
              {demoAccounts.map((demo) => {
                const enabledCount = Object.values(demo.features_snapshot ?? {}).filter(
                  Boolean,
                ).length
                return (
                  <div key={demo.id} className="space-y-2.5 px-5 py-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-ink text-[0.875rem] font-semibold">
                            {demo.demo_label}
                          </p>
                          <Badge tone="caution">
                            <Clock className="me-1 inline size-3" aria-hidden="true" />
                            {formatRemainingTime(demo.expires_at)}
                          </Badge>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[0.75rem]">
                          <code className="bg-surface-inset text-ink rounded px-1.5 py-0.5 font-mono">
                            {demo.demo_email}
                          </code>
                          <button
                            type="button"
                            onClick={() => void handleCopy(`list-${demo.id}`, demo.demo_email)}
                            className="text-ink-muted hover:text-ink inline-flex items-center gap-1"
                          >
                            <Copy className="size-3" aria-hidden="true" />
                            Copy ID
                          </button>
                        </div>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        isLoading={deleteDemo.isPending && deleteDemo.variables === demo.id}
                        leadingIcon={<Trash2 aria-hidden="true" />}
                        onClick={() => deleteDemo.mutate(demo.id)}
                      >
                        Delete now
                      </Button>
                    </div>
                    <p className="text-ink-muted text-[0.75rem]">
                      {enabledCount} features enabled · {summarizeDemoLimits(demo.limits_snapshot)}
                    </p>
                  </div>
                )
              })}
            </div>
          )}
        </Card>
      </div>
    </div>
  )
}
