import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Check, Eye, Trash2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useParams } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  Dialog,
  DialogContent,
  Field,
  Input,
  PageHeader,
  Select,
  Skeleton,
  useToast,
} from '@/components/ui'
import {
  type AgencyFeatureOverridesMap,
  setAgencyContractTemplate,
  setAgencyFeatureOverrides,
  setAgencyPlan,
  toAdminPlanSelectOptions,
  wipeAgencyData,
} from '@/features/platform/api'
import {
  useAgencyContractTemplate,
  useAgencyFeatureOverrides,
  usePlatformAgency,
  usePlatformPayments,
  usePlatformPlans,
} from '@/features/platform/queries'
import { PRIVATE_CONTRACT_TEMPLATES } from '@/features/rentals/contract-templates'
import { renderContractPdf } from '@/features/rentals/contract-pdf'
import {
  CUSTOM_AGENCY_FEATURES,
  PLAN_FEATURES,
  type PlanFeatureDefinition,
  type PlanFeatureKey,
  isPlanFeatureEnabled,
} from '@/features/subscription/features'
import {
  ASSIGNABLE_STATUSES,
  PAYMENT_STATUS_LABEL,
  PROVIDER_LABEL,
  STATUS_LABEL,
  paymentTone,
  priceLabel,
  statusTone,
} from '@/features/subscription/domain'
import { formatDate } from '@/lib/datetime/format'
import { formatMoney } from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import type {
  AgreementTemplateId,
  ContractSnapshot,
  PlatformAgencyDetailRow,
  SubscriptionStatus,
} from '@/types/database'

function shortDate(value: string | null): string {
  return value ? formatDate(new Date(value), { locale: 'en', timeZone: 'UTC' }) : '—'
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-0.5">
      <dt className="text-ink-subtle text-[0.75rem]">{label}</dt>
      <dd className="text-[0.875rem]">{children}</dd>
    </div>
  )
}

function ChangePlan({ agency }: { agency: PlatformAgencyDetailRow }) {
  const client = useQueryClient()
  const toast = useToast()
  const plans = usePlatformPlans()
  const [planId, setPlanId] = useState(agency.plan_id ?? '')
  const [status, setStatus] = useState<SubscriptionStatus>(
    agency.status && ASSIGNABLE_STATUSES.includes(agency.status) ? agency.status : 'active',
  )
  const [periodEndDate, setPeriodEndDate] = useState(
    agency.current_period_end ? agency.current_period_end.slice(0, 10) : '',
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmFree, setConfirmFree] = useState(false)

  const allPlans = plans.data ?? []
  const planOptions = toAdminPlanSelectOptions(allPlans)
  const hasActiveDefaultFree = allPlans.some((plan) => plan.is_default && plan.is_active)
  const isOnRazorpay = agency.provider === 'razorpay' || agency.pending_plan_name !== null

  const apply = async (
    nextPlan: string | null,
    nextStatus: SubscriptionStatus,
    nextPeriodEnd: string | null = null,
  ) => {
    setSaving(true)
    setError(null)
    try {
      await setAgencyPlan(agency.organization_id, nextPlan, nextStatus, nextPeriodEnd)
      await client.invalidateQueries({ queryKey: ['platform'] })
      toast.success('Plan updated')
      setConfirmFree(false)
    } catch (applyError) {
      setError(toErrorMessage(applyError))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader
        title="Change plan"
        description={
          isOnRazorpay
            ? 'Changing the plan cancels the agency’s Razorpay subscription at once. Razorpay stops charging it.'
            : 'Assign a plan the agency pays for outside Ztrack, or a free plan.'
        }
      />
      <CardBody className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Plan" hint="Includes visible plans as well as hidden / archived plans.">
            <Select
              value={planId}
              options={planOptions}
              onChange={(event) => setPlanId(event.target.value)}
            />
          </Field>
          <Field label="Status">
            <Select
              value={status}
              options={ASSIGNABLE_STATUSES.map((value) => ({ value, label: STATUS_LABEL[value] }))}
              onChange={(event) => setStatus(event.target.value as SubscriptionStatus)}
            />
          </Field>
          <Field
            label="Period / access ends"
            hint="Optional; manual access expires after this date"
          >
            <Input
              type="date"
              value={periodEndDate}
              onChange={(event) => setPeriodEndDate(event.target.value)}
            />
          </Field>
        </div>
        {error ? <p className="text-critical-700 text-[0.8125rem]">{error}</p> : null}
        <div className="flex flex-wrap gap-2">
          <Button
            variant="primary"
            isLoading={saving && !confirmFree}
            disabled={planId === ''}
            onClick={() =>
              void apply(planId, status, periodEndDate ? `${periodEndDate}T23:59:59.000Z` : null)
            }
          >
            Save plan
          </Button>
          {hasActiveDefaultFree ? (
            <Button variant="secondary" onClick={() => setConfirmFree(true)}>
              Cancel and move to Free
            </Button>
          ) : agency.status !== 'canceled' ? (
            <Button
              variant="secondary"
              disabled={saving || !agency.plan_id}
              onClick={() => void apply(agency.plan_id, 'canceled', null)}
            >
              Cancel subscription
            </Button>
          ) : null}
        </div>
      </CardBody>
      <ConfirmDialog
        open={confirmFree}
        onOpenChange={setConfirmFree}
        title="Move this agency to Free?"
        description="Any Razorpay subscription is cancelled now, and the agency moves to the default free plan. Nothing in the agency is deleted."
        confirmLabel="Move to Free"
        isPending={saving}
        onConfirm={() => void apply(null, 'active')}
      />
    </Card>
  )
}

type QuotaConfig = {
  readonly label: string
  readonly maxKey: 'max_vehicles' | 'max_team_members' | 'max_drivers'
  readonly extraKey: 'extra_vehicles' | 'extra_team_members' | 'extra_drivers'
  readonly used?: number
}

function effectiveQuotaLabel(
  baseValue: number | null | undefined,
  extraValue: number | undefined,
  overrideMaxValue: number | null | undefined,
  hasOverrideMax: boolean,
): string {
  if (hasOverrideMax) {
    return typeof overrideMaxValue === 'number' ? String(overrideMaxValue) : 'Unlimited'
  }
  if (typeof baseValue !== 'number') return 'Unlimited'
  const extra = typeof extraValue === 'number' && extraValue > 0 ? extraValue : 0
  return String(baseValue + extra)
}

function CustomQuotasCard({ agency }: { agency: PlatformAgencyDetailRow }) {
  const client = useQueryClient()
  const toast = useToast()
  const overridesQuery = useAgencyFeatureOverrides(agency.organization_id)
  const plansQuery = usePlatformPlans()

  const basePlan = (plansQuery.data ?? []).find((p) => p.id === agency.plan_id)
  const baseLimits = basePlan?.limits ?? {}
  const overrides = overridesQuery.data ?? {}

  const [draftExtras, setDraftExtras] = useState<Partial<Record<QuotaConfig['extraKey'], string>>>(
    {},
  )
  const [draftUnlimited, setDraftUnlimited] = useState<
    Partial<Record<QuotaConfig['maxKey'], boolean>>
  >({})
  const [saving, setSaving] = useState(false)

  const quotaRows: readonly QuotaConfig[] = [
    {
      label: 'Active vehicles',
      maxKey: 'max_vehicles',
      extraKey: 'extra_vehicles',
      used: agency.vehicle_count,
    },
    {
      label: 'Team members',
      maxKey: 'max_team_members',
      extraKey: 'extra_team_members',
      used: agency.member_count,
    },
    {
      label: 'Active drivers',
      maxKey: 'max_drivers',
      extraKey: 'extra_drivers',
    },
  ]

  const saveQuotas = async (nextOverrides: AgencyFeatureOverridesMap) => {
    setSaving(true)
    try {
      await setAgencyFeatureOverrides(agency.organization_id, nextOverrides)
      await client.invalidateQueries({
        queryKey: ['platform', 'agency-features', agency.organization_id],
      })
      setDraftExtras({})
      setDraftUnlimited({})
      toast.success('Agency quota limits saved')
    } catch (error) {
      toast.error(toErrorMessage(error))
    } finally {
      setSaving(false)
    }
  }

  const handleSave = () => {
    const next: AgencyFeatureOverridesMap = { ...overrides }
    for (const row of quotaRows) {
      const isUnlimited =
        row.maxKey in draftUnlimited
          ? Boolean(draftUnlimited[row.maxKey])
          : row.maxKey in overrides && overrides[row.maxKey] === null

      if (isUnlimited) {
        next[row.maxKey] = null
        delete next[row.extraKey]
        continue
      }

      delete next[row.maxKey]
      const raw =
        row.extraKey in draftExtras
          ? (draftExtras[row.extraKey] ?? '')
          : overrides[row.extraKey] != null
            ? String(overrides[row.extraKey])
            : ''
      const trimmed = raw.trim()
      if (trimmed === '' || Number(trimmed) === 0) {
        delete next[row.extraKey]
      } else {
        const parsed = Number(trimmed)
        if (!Number.isInteger(parsed) || parsed < 1) {
          toast.error(
            `${row.label}: enter a whole number of extra slots (1 or more), or leave blank.`,
          )
          return
        }
        next[row.extraKey] = parsed
      }
    }
    void saveQuotas(next)
  }

  const hasAnyOverride = quotaRows.some(
    (row) => row.extraKey in overrides || row.maxKey in overrides,
  )

  return (
    <Card>
      <CardHeader
        title="Extra limits & quotas"
        description={`Add extra vehicle, team seat, or driver slots on top of ${
          agency.plan_name ?? 'the current plan'
        }, or grant unlimited capacity without changing plans.`}
      />
      <CardBody className="space-y-4">
        {overridesQuery.isError ? (
          <ErrorState error={overridesQuery.error} onRetry={() => void overridesQuery.refetch()} />
        ) : overridesQuery.isLoading ? (
          <Skeleton className="h-32 w-full" />
        ) : (
          <>
            <div className="divide-line divide-y">
              {quotaRows.map((row) => {
                const baseVal = baseLimits[row.maxKey]
                const extraStr =
                  row.extraKey in draftExtras
                    ? (draftExtras[row.extraKey] ?? '')
                    : overrides[row.extraKey] != null
                      ? String(overrides[row.extraKey])
                      : ''
                const extraNum = /^\d+$/.test(extraStr.trim()) ? Number(extraStr.trim()) : 0
                const isUnlimitedOverride =
                  row.maxKey in draftUnlimited
                    ? Boolean(draftUnlimited[row.maxKey])
                    : row.maxKey in overrides && overrides[row.maxKey] === null

                const effective = effectiveQuotaLabel(
                  baseVal,
                  extraNum > 0 ? extraNum : undefined,
                  isUnlimitedOverride ? null : overrides[row.maxKey],
                  isUnlimitedOverride || (row.maxKey in overrides && !isUnlimitedOverride),
                )

                return (
                  <div
                    key={row.maxKey}
                    className="flex flex-wrap items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-ink text-[0.875rem] font-medium">{row.label}</p>
                        <Badge tone={extraNum > 0 || isUnlimitedOverride ? 'brand' : 'neutral'}>
                          Effective: {effective}
                        </Badge>
                      </div>
                      <p className="text-ink-subtle text-[0.75rem]">
                        Plan base: {typeof baseVal === 'number' ? baseVal : 'Unlimited'}
                        {typeof row.used === 'number' ? ` · Currently using ${row.used}` : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {typeof baseVal === 'number' && !isUnlimitedOverride ? (
                        <>
                          <div className="flex items-center gap-1.5">
                            <span className="text-ink-subtle text-[0.75rem]">Extra +</span>
                            <Input
                              aria-label={`Extra ${row.label}`}
                              inputMode="numeric"
                              placeholder="0"
                              value={extraStr}
                              onChange={(event) => {
                                const cleaned = event.target.value.replace(/[^0-9]/g, '')
                                setDraftExtras((prev) => ({ ...prev, [row.extraKey]: cleaned }))
                              }}
                              className="w-20"
                            />
                          </div>
                          {[5, 10].map((step) => (
                            <Button
                              key={step}
                              type="button"
                              size="sm"
                              variant="ghost"
                              disabled={saving}
                              onClick={() =>
                                setDraftExtras((prev) => ({
                                  ...prev,
                                  [row.extraKey]: String(extraNum + step),
                                }))
                              }
                            >
                              +{step}
                            </Button>
                          ))}
                        </>
                      ) : null}

                      <Button
                        type="button"
                        size="sm"
                        variant={isUnlimitedOverride ? 'primary' : 'secondary'}
                        disabled={saving}
                        onClick={() =>
                          setDraftUnlimited((prev) => ({
                            ...prev,
                            [row.maxKey]: !isUnlimitedOverride,
                          }))
                        }
                      >
                        {isUnlimitedOverride ? 'Unlimited (on)' : 'Make unlimited'}
                      </Button>
                    </div>
                  </div>
                )
              })}
            </div>

            <div className="border-line flex flex-wrap items-center gap-2 border-t pt-3">
              <Button type="button" variant="primary" isLoading={saving} onClick={handleSave}>
                Save limits
              </Button>
              {hasAnyOverride ? (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={saving}
                  onClick={() => {
                    const next: AgencyFeatureOverridesMap = { ...overrides }
                    for (const row of quotaRows) {
                      delete next[row.extraKey]
                      delete next[row.maxKey]
                    }
                    void saveQuotas(next)
                  }}
                >
                  Reset to plan defaults
                </Button>
              ) : null}
            </div>
          </>
        )}
      </CardBody>
    </Card>
  )
}

function FeatureOverrideList({
  title,
  features,
  overrides,
  baseLimits,
  savingKey,
  onToggle,
  onReset,
}: {
  title: string
  features: readonly PlanFeatureDefinition[]
  overrides: AgencyFeatureOverridesMap
  baseLimits: AgencyFeatureOverridesMap | undefined
  savingKey: PlanFeatureKey | null
  onToggle: (key: PlanFeatureKey, nextValue: boolean) => void
  onReset: (key: PlanFeatureKey) => void
}) {
  return (
    <div className="space-y-2">
      <h3 className="text-ink-subtle text-[0.75rem] font-semibold tracking-wide uppercase">
        {title}
      </h3>
      <div className="divide-line border-line divide-y rounded-md border px-3">
        {features.map((feature) => {
          const overrideValue = overrides[feature.key]
          const isOverridden = typeof overrideValue === 'boolean'
          const planEnabled = isPlanFeatureEnabled(baseLimits, feature.key)
          const enabled = isOverridden ? overrideValue : planEnabled
          const busy = savingKey === feature.key

          return (
            <div
              key={feature.key}
              className="flex flex-wrap items-center justify-between gap-4 py-3"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-ink text-[0.875rem] font-medium">{feature.label}</p>
                  <Badge tone={enabled ? 'positive' : 'neutral'}>
                    {enabled ? 'Enabled' : 'Disabled'}
                  </Badge>
                  {isOverridden ? (
                    <Badge tone="brand">Overridden</Badge>
                  ) : (
                    <Badge tone="neutral">From plan</Badge>
                  )}
                </div>
                <p className="text-ink-subtle text-[0.8125rem]">{feature.description}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {isOverridden ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={savingKey !== null}
                    onClick={() => onReset(feature.key)}
                  >
                    Reset
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant={enabled ? 'secondary' : 'primary'}
                  size="sm"
                  isLoading={busy}
                  disabled={savingKey !== null && !busy}
                  onClick={() => onToggle(feature.key, !enabled)}
                >
                  {enabled ? 'Disable' : 'Enable'}
                </Button>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function CustomFeaturesCard({ agency }: { agency: PlatformAgencyDetailRow }) {
  const client = useQueryClient()
  const toast = useToast()
  const overridesQuery = useAgencyFeatureOverrides(agency.organization_id)
  const plansQuery = usePlatformPlans()
  const [savingKey, setSavingKey] = useState<PlanFeatureKey | null>(null)

  const basePlan = (plansQuery.data ?? []).find((p) => p.id === agency.plan_id)

  async function saveOverrides(
    key: PlanFeatureKey,
    nextValue: boolean | null,
    successMessage: string,
  ) {
    setSavingKey(key)
    try {
      const current: AgencyFeatureOverridesMap = { ...(overridesQuery.data ?? {}) }
      if (nextValue === null) {
        delete current[key]
      } else {
        current[key] = nextValue
      }
      await setAgencyFeatureOverrides(agency.organization_id, current)
      await client.invalidateQueries({
        queryKey: ['platform', 'agency-features', agency.organization_id],
      })
      await client.invalidateQueries({
        queryKey: ['platform', 'agency-contract-template', agency.organization_id],
      })
      toast.success(successMessage)
    } catch (error) {
      toast.error(toErrorMessage(error))
    } finally {
      setSavingKey(null)
    }
  }

  return (
    <Card>
      <CardHeader
        title="Custom features & modules (for current plan)"
        description="Enable additional modules, capabilities, or add-ons for this agency without changing their subscription plan."
      />
      <CardBody className="space-y-6">
        {overridesQuery.isError ? (
          <ErrorState error={overridesQuery.error} onRetry={() => void overridesQuery.refetch()} />
        ) : overridesQuery.isLoading ? (
          <Skeleton className="h-28 w-full" />
        ) : (
          <>
            <FeatureOverrideList
              title="Custom add-ons"
              features={CUSTOM_AGENCY_FEATURES.filter((f) => f.key !== 'versioned_contracts')}
              overrides={overridesQuery.data ?? {}}
              baseLimits={basePlan?.limits}
              savingKey={savingKey}
              onToggle={(key, nextValue) =>
                void saveOverrides(
                  key,
                  nextValue,
                  nextValue
                    ? 'Feature enabled for this agency'
                    : 'Feature disabled for this agency',
                )
              }
              onReset={(key) => void saveOverrides(key, null, 'Feature reverted to plan default')}
            />
            <FeatureOverrideList
              title="Plan modules & capabilities"
              features={PLAN_FEATURES}
              overrides={overridesQuery.data ?? {}}
              baseLimits={basePlan?.limits}
              savingKey={savingKey}
              onToggle={(key, nextValue) =>
                void saveOverrides(
                  key,
                  nextValue,
                  nextValue ? 'Module enabled for this agency' : 'Module disabled for this agency',
                )
              }
              onReset={(key) => void saveOverrides(key, null, 'Module reverted to plan default')}
            />
          </>
        )}
      </CardBody>
    </Card>
  )
}

function AgreementModeCard({ agency }: { agency: PlatformAgencyDetailRow }) {
  const client = useQueryClient()
  const toast = useToast()
  const overridesQuery = useAgencyFeatureOverrides(agency.organization_id)
  const plansQuery = usePlatformPlans()
  const [savingMode, setSavingMode] = useState<'live' | 'versioned' | null>(null)

  const basePlan = (plansQuery.data ?? []).find((p) => p.id === agency.plan_id)
  const overrides = overridesQuery.data ?? {}
  const isVersioned =
    typeof overrides.versioned_contracts === 'boolean'
      ? overrides.versioned_contracts
      : isPlanFeatureEnabled(basePlan?.limits, 'versioned_contracts')

  const selectMode = async (mode: 'live' | 'versioned') => {
    setSavingMode(mode)
    try {
      const next: AgencyFeatureOverridesMap = {
        ...overrides,
        versioned_contracts: mode === 'versioned',
      }
      await setAgencyFeatureOverrides(agency.organization_id, next)
      await client.invalidateQueries({
        queryKey: ['platform', 'agency-features', agency.organization_id],
      })
      toast.success(
        mode === 'versioned'
          ? 'Versioned contracts enabled for this agency'
          : 'Auto-generated agreements enabled for this agency',
      )
    } catch (error) {
      toast.error('Could not update agreement workflow', toErrorMessage(error))
    } finally {
      setSavingMode(null)
    }
  }

  return (
    <Card>
      <CardHeader
        title="Rental agreement workflow"
        description="Choose one agreement mode for this agency. Only the selected workflow and statuses are shown in their workspace."
      />
      <CardBody>
        {overridesQuery.isError ? (
          <ErrorState error={overridesQuery.error} onRetry={() => void overridesQuery.refetch()} />
        ) : overridesQuery.isLoading ? (
          <Skeleton className="h-32 w-full" />
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {(
              [
                {
                  id: 'live' as const,
                  title: 'Auto-generated agreements',
                  badge: 'Default',
                  description:
                    'Automatically generates an Open agreement when a rental is created and keeps it updated on edits. Moves to Closed on return/completion or Cancelled when cancelled, with Reopen for closed rentals.',
                  active: !isVersioned,
                },
                {
                  id: 'versioned' as const,
                  title: 'Versioned contracts',
                  badge: 'Legacy versioning',
                  description:
                    'Manual Issue / Reissue with frozen snapshot versions (v1, v2) and Signed, Issued, Superseded, and Voided statuses and filters.',
                  active: isVersioned,
                },
              ] as const
            ).map((option) => (
              <div
                key={option.id}
                className={`flex flex-col justify-between gap-3 rounded-lg border p-4 ${
                  option.active ? 'border-brand-500 bg-brand-50/40' : 'border-line bg-surface'
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-ink text-[0.875rem] font-semibold">{option.title}</p>
                    <Badge tone={option.active ? 'positive' : 'neutral'}>{option.badge}</Badge>
                    {option.active ? (
                      <Badge tone="brand">
                        <Check className="me-1 inline size-3" aria-hidden="true" />
                        Active
                      </Badge>
                    ) : null}
                  </div>
                  <p className="text-ink-subtle text-[0.8125rem]">{option.description}</p>
                </div>
                <div>
                  <Button
                    type="button"
                    size="sm"
                    variant={option.active ? 'secondary' : 'primary'}
                    disabled={option.active || savingMode !== null}
                    isLoading={savingMode === option.id}
                    onClick={() => void selectMode(option.id)}
                  >
                    {option.active ? 'Currently active' : `Use ${option.title.toLowerCase()}`}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardBody>
    </Card>
  )
}

function buildSampleTemplateSnapshot(
  agency: PlatformAgencyDetailRow,
  template: AgreementTemplateId,
): ContractSnapshot {
  const currency = agency.currency || 'OMR'
  return {
    issued_at: '2026-12-13T09:00:00Z',
    version: 1,
    contract_number: 'SAMPLE-0001',
    agency: {
      name: agency.name,
      name_ar: null,
      legal_name: agency.name,
      tax_identifier: null,
      commercial_registration_no: null,
      email: agency.owner_email,
      phone: null,
      website: null,
      address_line1: null,
      address_line2: null,
      address_ar: null,
      city: null,
      region: null,
      postal_code: null,
      country_code: null,
      logo_path: null,
      time_zone: 'UTC',
      locale: 'en',
      agreement_template: template,
      bilingual_agreement_enabled: template === 'bilingual_om',
    },
    vehicle: {
      id: 'sample-veh',
      make: 'Toyota',
      model: 'Camry',
      model_year: 2025,
      registration_plate: '1234-AA',
      vin: null,
      color: 'White',
      fuel_type: 'petrol',
      transmission: 'automatic',
      seats: 5,
    },
    renter: {
      id: 'sample-renter',
      display_name: 'Sample Customer',
      name_ar: 'عميل تجريبي',
      customer_type: 'individual',
      email: 'customer@example.com',
      phone: '+968 9000 0000',
      date_of_birth: '1990-01-15',
      nationality_country_code: 'OM',
      address_line1: '100 Main Street',
      address_line2: null,
      city: 'Muscat',
      region: null,
      postal_code: null,
      country_code: 'OM',
      identity_documents: [
        {
          document_type: 'national_id',
          document_number: 'ID-987654',
          issuing_country: 'OM',
          expires_on: '2030-01-01',
        },
      ],
    },
    drivers: [
      {
        customer_id: 'sample-renter',
        display_name: 'Sample Customer',
        name_ar: 'عميل تجريبي',
        nationality_country_code: 'OM',
        role: 'primary',
        license_number: 'DL-445566',
        license_country: 'OM',
        license_expires_on: '2030-06-01',
        license_classes: ['B'],
      },
    ],
    rental: {
      starts_at: '2026-12-13T09:00:00Z',
      ends_at: '2026-12-20T09:00:00Z',
      original_ends_at: '2026-12-20T09:00:00Z',
      pickup_location: 'Main Office',
      return_location: 'Main Office',
      billable_days: 7,
      daily_rate_minor: 10_000,
      rate_plan: 'weekly',
      kms_allowed: 1400,
      excess_km_rate_minor: 50,
      cdw_accepted: true,
      pai_accepted: false,
      documents_deposited: 'ID Copy',
      documents_deposited_expiry: null,
      delivered_by: 'Staff',
      collected_by: null,
      notes: 'Sample preview generated by platform admin.',
    },
    pricing: {
      currency,
      subtotal_minor: 70_000,
      discount_minor: 0,
      tax_minor: 0,
      tax_rate_bps: 0,
      tax_label: null,
      total_minor: 70_000,
      deposit_minor: 50_000,
      amount_paid_minor: 70_000,
      balance_due_minor: 0,
      refunded_minor: 0,
      last_payment_method: 'cash',
      last_payment_receipt_number: 'RCP-0001',
      last_payment_reference: null,
      last_payment_paid_at: '2026-12-13T09:00:00Z',
      line_items: [
        {
          kind: 'base_rental',
          description: '7 days of hire',
          quantity: 7,
          unit_amount_minor: 10_000,
          amount_minor: 70_000,
          is_taxable: true,
        },
      ],
    },
    handover: {
      picked_up_at: '2026-12-13T09:00:00Z',
      pickup_odometer: 12_500,
      pickup_fuel_percent: 100,
      pickup_condition_notes: null,
      returned_at: null,
      return_odometer: null,
      return_fuel_percent: null,
      return_condition_notes: null,
      total_driven_km: null,
    },
    terms: {
      version: 1,
      contract_terms: 'Standard rental agreement terms apply.',
      contract_terms_ar: null,
      accident_excess_minor: 150_000,
      fuel_policy: 'Return with the same fuel level as at collection.',
      mileage_policy: '200 km/day included; excess mileage charged per km.',
      late_return_policy: null,
      damage_policy: null,
      deposit_policy: null,
      footer: null,
    },
    units: { distance: 'km', volume: 'litre' },
  }
}

function PrivateContractTemplateCard({ agency }: { agency: PlatformAgencyDetailRow }) {
  const client = useQueryClient()
  const toast = useToast()
  const templateQuery = useAgencyContractTemplate(agency.organization_id)
  const [savingId, setSavingId] = useState<AgreementTemplateId | null>(null)
  const [previewingId, setPreviewingId] = useState<AgreementTemplateId | null>(null)

  const assignTemplate = async (templateId: AgreementTemplateId) => {
    setSavingId(templateId)
    try {
      await setAgencyContractTemplate(agency.organization_id, templateId)
      await Promise.all([
        client.invalidateQueries({
          queryKey: ['platform', 'agency-contract-template', agency.organization_id],
        }),
        client.invalidateQueries({
          queryKey: ['platform', 'agency-features', agency.organization_id],
        }),
      ])
      toast.success('Contract template assigned to agency')
    } catch (error) {
      toast.error('Could not assign template', toErrorMessage(error))
    } finally {
      setSavingId(null)
    }
  }

  const previewTemplate = async (templateId: AgreementTemplateId) => {
    setPreviewingId(templateId)
    try {
      const blob = await renderContractPdf(buildSampleTemplateSnapshot(agency, templateId))
      const url = URL.createObjectURL(blob)
      window.open(url, '_blank', 'noopener,noreferrer')
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (error) {
      toast.error('Could not preview PDF', toErrorMessage(error))
    } finally {
      setPreviewingId(null)
    }
  }

  const currentTemplate = templateQuery.data ?? 'standard'

  return (
    <Card>
      <CardHeader
        title="Private contract template"
        description="Select which private agreement layout is assigned to this agency. Agencies cannot view or switch between private templates in their own settings."
      />
      <CardBody>
        {templateQuery.isError ? (
          <ErrorState error={templateQuery.error} onRetry={() => void templateQuery.refetch()} />
        ) : templateQuery.isLoading ? (
          <Skeleton className="h-36 w-full" />
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {PRIVATE_CONTRACT_TEMPLATES.map((tpl) => {
              const isAssigned = currentTemplate === tpl.id
              const isSaving = savingId === tpl.id
              const isPreviewing = previewingId === tpl.id
              return (
                <div
                  key={tpl.id}
                  className={`flex flex-col justify-between gap-3 rounded-lg border p-4 ${
                    isAssigned ? 'border-brand-500 bg-brand-50/40' : 'border-line bg-surface'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-ink text-[0.875rem] font-semibold">{tpl.name}</p>
                      <Badge tone={isAssigned ? 'positive' : 'neutral'}>{tpl.badge}</Badge>
                      {isAssigned ? (
                        <Badge tone="brand">
                          <Check className="me-1 inline size-3" aria-hidden="true" />
                          Assigned
                        </Badge>
                      ) : null}
                    </div>
                    <p className="text-ink-subtle text-[0.8125rem]">{tpl.summary}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <Button
                      variant={isAssigned ? 'secondary' : 'primary'}
                      size="sm"
                      disabled={isAssigned || (savingId !== null && !isSaving)}
                      isLoading={isSaving}
                      onClick={() => void assignTemplate(tpl.id)}
                    >
                      {isAssigned ? 'Currently assigned' : 'Assign template'}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      leadingIcon={<Eye className="size-3.5" aria-hidden="true" />}
                      isLoading={isPreviewing}
                      disabled={previewingId !== null && !isPreviewing}
                      onClick={() => void previewTemplate(tpl.id)}
                    >
                      Preview PDF
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </CardBody>
    </Card>
  )
}

function WipeAgencyDataCard({ agency }: { agency: PlatformAgencyDetailRow }) {
  const client = useQueryClient()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [confirmText, setConfirmText] = useState('')
  const [wiping, setWiping] = useState(false)

  const expectedName = agency.name.trim()
  const isConfirmed = confirmText.trim() === expectedName

  const handleOpenChange = (nextOpen: boolean) => {
    if (wiping) return
    setOpen(nextOpen)
    if (!nextOpen) {
      setConfirmText('')
    }
  }

  const handleWipe = async () => {
    if (!isConfirmed || wiping) return
    setWiping(true)
    try {
      const summary = await wipeAgencyData(agency.organization_id)
      await client.invalidateQueries({ queryKey: ['platform'] })
      setOpen(false)
      setConfirmText('')

      const details = [
        `${summary.vehicles_deleted} vehicles`,
        `${summary.customers_deleted} customers`,
        `${summary.rentals_deleted} rentals`,
        `${summary.invoices_deleted} invoices`,
        `${summary.payments_deleted} payments`,
      ].join(', ')
      toast.success(`Operational data cleared for ${agency.name}`, details)
    } catch (error) {
      toast.error('Could not wipe agency data', toErrorMessage(error))
    } finally {
      setWiping(false)
    }
  }

  return (
    <>
      <Card className="border-danger-200/80">
        <CardHeader
          title="Reset operational data"
          description="Clear old or test records so this agency can start fresh. Cannot be undone."
        />
        <CardBody className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="border-line bg-surface rounded-md border p-3.5 text-[0.8125rem]">
              <p className="text-ink font-semibold">Deleted automatically</p>
              <p className="text-ink-subtle mt-1 leading-relaxed">
                Vehicles, vehicle photos and documents, maintenance records, vehicle movements,
                customers, drivers, rentals, contracts, payments and receipts, invoices, expenses,
                AP bills, tolls and fines, financing records, GPS devices and logs, notifications,
                and team activity logs. Reference counters reset to 1.
              </p>
            </div>
            <div className="border-line bg-surface rounded-md border p-3.5 text-[0.8125rem]">
              <p className="text-ink font-semibold">Kept intact</p>
              <p className="text-ink-subtle mt-1 leading-relaxed">
                Agency details, logo and branding, regional/date/time/currency settings, contract
                terms and assigned private template, expense categories, team members and pending
                invites, custom quotas and features, and all billing and subscription history.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-ink-subtle text-[0.75rem]">
              Active agency settings and subscription access remain unchanged.
            </p>
            <Button
              type="button"
              variant="danger"
              leadingIcon={<Trash2 className="size-4" aria-hidden="true" />}
              onClick={() => handleOpenChange(true)}
            >
              Clear agency data
            </Button>
          </div>
        </CardBody>
      </Card>

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent
          title={`Clear data for ${agency.name}?`}
          description="This permanently removes every vehicle, customer, driver, rental, payment, invoice, expense, maintenance log, movement, GPS log, notification, and team audit log for this agency. Settings, team members, and billing history are preserved."
          size="md"
          footer={
            <>
              <Button
                type="button"
                variant="ghost"
                onClick={() => handleOpenChange(false)}
                disabled={wiping}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="danger"
                disabled={!isConfirmed || wiping}
                isLoading={wiping}
                onClick={() => void handleWipe()}
              >
                Wipe agency data
              </Button>
            </>
          }
        >
          <div className="space-y-4">
            <div className="border-danger-200 bg-danger-50/60 text-ink rounded-md border p-3 text-[0.8125rem] leading-relaxed">
              Once wiped, deleted rentals, receipts, invoices, files, and logs cannot be recovered.
            </div>
            <Field
              label={
                <>
                  Type <span className="font-mono font-semibold">{expectedName}</span> to confirm
                </>
              }
              required
            >
              <Input
                id="wipe-agency-confirm-input"
                value={confirmText}
                onChange={(event) => setConfirmText(event.target.value)}
                placeholder={expectedName}
                autoComplete="off"
                disabled={wiping}
              />
            </Field>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

/** One agency's account and subscription. Its renters, contracts and vehicles stay hidden. */
export function AdminAgencyDetailPage() {
  const { organizationId = '' } = useParams<{ organizationId: string }>()
  const agency = usePlatformAgency(organizationId)
  const payments = usePlatformPayments({ organizationId, limit: 50 })

  const back = (
    <ButtonLink
      to={paths.adminAgencies}
      variant="ghost"
      size="sm"
      leadingIcon={<ArrowLeft aria-hidden="true" />}
    >
      Agencies
    </ButtonLink>
  )

  if (agency.isLoading) {
    return (
      <div className="flex flex-col gap-6">
        {back}
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-40 w-full" />
      </div>
    )
  }

  if (agency.isError || !agency.data) {
    return (
      <div className="flex flex-col gap-6">
        {back}
        <ErrorState error={agency.error} onRetry={() => void agency.refetch()} />
      </div>
    )
  }

  const row = agency.data

  return (
    <div className="flex flex-col gap-6">
      {back}
      <PageHeader
        title={row.name}
        description={`Signed up ${shortDate(row.signed_up_at)}`}
        actions={
          <Badge tone={statusTone(row.status)}>
            {row.status ? STATUS_LABEL[row.status] : 'No plan'}
          </Badge>
        }
      />

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Account" />
          <CardBody>
            <dl className="grid gap-4 sm:grid-cols-2">
              <Fact label="Owner">{row.owner_name || '—'}</Fact>
              <Fact label="Owner email">{row.owner_email ?? '—'}</Fact>
              <Fact label="Team members">{row.member_count}</Fact>
              <Fact label="Vehicles">{row.vehicle_count}</Fact>
            </dl>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Subscription" />
          <CardBody>
            <dl className="grid gap-4 sm:grid-cols-2">
              <Fact label="Plan">{row.plan_name ?? 'No plan'}</Fact>
              <Fact label="Price">
                {priceLabel(row.amount_minor, row.currency, row.billing_interval)}
              </Fact>
              <Fact label="Paid through">{row.provider ? PROVIDER_LABEL[row.provider] : '—'}</Fact>
              <Fact label={row.cancel_at_period_end ? 'Access ends' : 'Next charge'}>
                {shortDate(row.current_period_end)}
                {row.cancel_at_period_end ? ' (auto-renewal off)' : ''}
              </Fact>
              <Fact label="Razorpay subscription">
                <span className="font-mono text-[0.8125rem]">
                  {row.razorpay_subscription_id ?? '—'}
                </span>
              </Fact>
              {row.pending_plan_name ? (
                <Fact label="Awaiting payment for">{row.pending_plan_name}</Fact>
              ) : null}
            </dl>
          </CardBody>
        </Card>
      </div>

      <ChangePlan
        key={`${row.plan_id ?? ''}:${row.status ?? ''}:${row.current_period_end ?? ''}`}
        agency={row}
      />

      <CustomQuotasCard agency={row} />

      <CustomFeaturesCard agency={row} />

      <AgreementModeCard agency={row} />

      <PrivateContractTemplateCard agency={row} />

      <WipeAgencyDataCard agency={row} />

      <Card>
        <CardHeader title="Payments" description="Razorpay charges for this agency." />
        {payments.isError ? (
          <CardBody>
            <ErrorState error={payments.error} onRetry={() => void payments.refetch()} />
          </CardBody>
        ) : (payments.data ?? []).length === 0 ? (
          <CardBody>
            <p className="text-ink-subtle text-[0.8125rem]">
              {payments.isLoading ? 'Loading payments…' : 'No payments yet.'}
            </p>
          </CardBody>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] text-start text-[0.8125rem]">
              <thead className="text-ink-subtle text-[0.75rem]">
                <tr>
                  <th className="w-10 py-3 ps-5 pe-2 font-medium">#</th>
                  <th className="px-5 py-3 font-medium">Date</th>
                  <th className="px-5 py-3 font-medium">Plan</th>
                  <th className="px-5 py-3 font-medium">Amount</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium">Razorpay payment</th>
                </tr>
              </thead>
              <tbody>
                {(payments.data ?? []).map((payment, index) => (
                  <tr key={payment.id} className="border-line border-t">
                    <td className="text-ink-subtle py-3 ps-5 pe-2 tabular-nums" data-numeric="">
                      {index + 1}
                    </td>
                    <td className="px-5 py-3">
                      {shortDate(payment.paid_at ?? payment.created_at)}
                    </td>
                    <td className="px-5 py-3">{payment.plan_name ?? '—'}</td>
                    <td className="px-5 py-3 tabular-nums" data-numeric="">
                      {formatMoney(payment.amount_minor, payment.currency, { locale: 'en' })}
                    </td>
                    <td className="px-5 py-3">
                      <Badge tone={paymentTone(payment.status)}>
                        {PAYMENT_STATUS_LABEL[payment.status]}
                      </Badge>
                      {payment.failure_reason ? (
                        <p className="text-ink-subtle mt-1 text-[0.75rem]">
                          {payment.failure_reason}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-5 py-3 font-mono text-[0.75rem]">
                      {payment.razorpay_payment_id}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}
