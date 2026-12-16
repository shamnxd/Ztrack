import { Check, Copy, KeyRound } from 'lucide-react'
import { useState } from 'react'

import { Alert, Button, Dialog, DialogContent, Field, Input, useToast } from '@/components/ui'
import { type CreatedPlatformDemoAccount, createPlatformDemoAccount } from '@/features/platform/api'
import {
  ALL_FEATURES,
  CUSTOM_AGENCY_FEATURES,
  PLAN_FEATURES,
  type PlanFeatureKey,
} from '@/features/subscription/features'
import { toErrorMessage } from '@/lib/supabase/errors'

export interface CreateDemoAccountDialogProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly onCreated: () => Promise<void> | void
}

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

function CreateDemoAccountDialogContent({
  onOpenChange,
  onCreated,
}: Omit<CreateDemoAccountDialogProps, 'open'>) {
  const toast = useToast()

  const [label, setLabel] = useState('Ztrack Live Demo')
  const [features, setFeatures] = useState<Record<PlanFeatureKey, boolean>>(DEFAULT_FEATURES)
  const [limits, setLimits] = useState<Record<QuotaKey, LimitDraft>>(DEFAULT_LIMITS)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [createdResult, setCreatedResult] = useState<CreatedPlatformDemoAccount | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)

  const toggleAll = (value: boolean) => {
    const next = {} as Record<PlanFeatureKey, boolean>
    for (const feature of ALL_FEATURES) {
      next[feature.key] = value
    }
    setFeatures(next)
  }

  const parseQuota = (draft: LimitDraft, maxAllowed: number, labelText: string): number | null => {
    if (draft.unlimited) return null
    const parsed = Number.parseInt(draft.value.trim(), 10)
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > maxAllowed) {
      throw new Error(`${labelText} must be between 1 and ${maxAllowed}, or set to Unlimited.`)
    }
    return parsed
  }

  const handleCreate = async () => {
    setError(null)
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
      setError(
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
      await onCreated()
      toast.success('Temporary demo ID created (valid for 1 hour)')
    } catch (createError) {
      setError(toErrorMessage(createError))
    } finally {
      setCreating(false)
    }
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

  if (createdResult) {
    const signInUrl = `${window.location.origin}/sign-in`
    const bundleText = [
      `Ztrack Demo Login (expires in 1 hour)`,
      `URL: ${signInUrl}`,
      `ID: ${createdResult.credentials.email}`,
      `Password: ${createdResult.credentials.password}`,
    ].join('\n')

    return (
      <DialogContent
        title="Temporary demo login ready"
        description="Share this temporary ID and password. The account and all records created with it will delete automatically after 1 hour."
        size="md"
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <Button
              type="button"
              variant="secondary"
              leadingIcon={
                copiedKey === 'bundle' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />
              }
              onClick={() => void handleCopy('bundle', bundleText)}
            >
              Copy ID & password
            </Button>
            <Button type="button" variant="primary" onClick={() => onOpenChange(false)}>
              Done
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Alert tone="info" title="Auto-expires in 1 hour">
            Every vehicle, customer, rental, quotation, uploaded file, and the demo account itself
            are deleted permanently 1 hour after creation.
          </Alert>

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
              <Input readOnly value={createdResult.credentials.password} className="font-mono" />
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
      </DialogContent>
    )
  }

  const quotaConfigs: ReadonlyArray<{
    readonly key: QuotaKey
    readonly label: string
    readonly max: number
  }> = [
    { key: 'max_vehicles', label: 'Vehicles limit', max: 100000 },
    { key: 'max_team_members', label: 'Team members limit', max: 10000 },
    { key: 'max_drivers', label: 'Drivers limit', max: 10000 },
  ]

  return (
    <DialogContent
      title="Create temporary demo ID"
      description="Automatically generates a login ID & password with your selected features and limits. Deletes itself and all created records after 1 hour."
      size="lg"
      footer={
        <div className="flex w-full items-center justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            isLoading={creating}
            leadingIcon={<KeyRound aria-hidden="true" />}
            onClick={() => void handleCreate()}
          >
            Create demo ID & pass
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        {error ? <Alert tone="critical">{error}</Alert> : null}

        <Field label="Demo label" hint="Shown inside the workspace header and admin demo list.">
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
            {quotaConfigs.map((cfg) => {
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
            <p className="text-ink text-[0.875rem] font-medium">Features & add-ons for this demo</p>
            <div className="flex items-center gap-2">
              <Button type="button" size="sm" variant="ghost" onClick={() => toggleAll(true)}>
                Select all
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => toggleAll(false)}>
                Clear all
              </Button>
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <p className="text-ink-subtle mb-1.5 text-[0.75rem] font-semibold tracking-wide uppercase">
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
              <p className="text-ink-subtle mb-1.5 text-[0.75rem] font-semibold tracking-wide uppercase">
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
      </div>
    </DialogContent>
  )
}

export function CreateDemoAccountDialog({
  open,
  onOpenChange,
  onCreated,
}: CreateDemoAccountDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <CreateDemoAccountDialogContent onOpenChange={onOpenChange} onCreated={onCreated} />
      ) : null}
    </Dialog>
  )
}
