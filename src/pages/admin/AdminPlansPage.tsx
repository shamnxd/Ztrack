import { useQueryClient } from '@tanstack/react-query'
import { Check, Plus, Sparkles, X } from 'lucide-react'
import { useState } from 'react'

import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  PageHeader,
  Select,
  SkeletonTable,
  Switch,
  Textarea,
  useToast,
} from '@/components/ui'
import {
  createPlatformPlan,
  setDefaultPlatformPlan,
  setPlatformPlanActive,
  updatePlatformPlan,
} from '@/features/platform/api'
import { usePlatformPlans } from '@/features/platform/queries'
import { priceLabel } from '@/features/subscription/domain'
import { getCurrencyFractionDigits } from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { BillingInterval, PlanLimits, PlatformPlanRow } from '@/types/database'

function parseFeaturesText(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .slice(0, 20)
}

function buildLimits(maxVehicles: string, maxTeamMembers: string): PlanLimits {
  const limits: PlanLimits = {}
  const vehicles = maxVehicles.trim()
  if (vehicles !== '') {
    const num = Number(vehicles)
    if (Number.isInteger(num) && num >= 1) limits.max_vehicles = num
  }
  const members = maxTeamMembers.trim()
  if (members !== '') {
    const num = Number(members)
    if (Number.isInteger(num) && num >= 1) limits.max_team_members = num
  }
  return limits
}

function limitsSummary(limits: PlanLimits): string {
  const parts: string[] = []
  parts.push(
    typeof limits.max_vehicles === 'number'
      ? `Up to ${limits.max_vehicles} vehicles`
      : 'Unlimited vehicles',
  )
  parts.push(
    typeof limits.max_team_members === 'number'
      ? `Up to ${limits.max_team_members} team seats`
      : 'Unlimited team seats',
  )
  return parts.join(' · ')
}

function PlanRow({ plan, onChanged }: { plan: PlatformPlanRow; onChanged: () => Promise<void> }) {
  const toast = useToast()
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(plan.name)
  const [description, setDescription] = useState(plan.description ?? '')
  const [sortOrder, setSortOrder] = useState(String(plan.sort_order))
  const [trialDays, setTrialDays] = useState(String(plan.trial_days))
  const [badgeText, setBadgeText] = useState(plan.badge_text ?? '')
  const [isHighlighted, setIsHighlighted] = useState(plan.is_highlighted)
  const [maxVehicles, setMaxVehicles] = useState(
    plan.limits.max_vehicles != null ? String(plan.limits.max_vehicles) : '',
  )
  const [maxTeamMembers, setMaxTeamMembers] = useState(
    plan.limits.max_team_members != null ? String(plan.limits.max_team_members) : '',
  )
  const [featuresText, setFeaturesText] = useState(plan.features.join('\n'))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = async (action: () => Promise<void>, done: string) => {
    setBusy(true)
    setError(null)
    try {
      await action()
      await onChanged()
      toast.success(done)
      setEditing(false)
    } catch (actionError) {
      setError(toErrorMessage(actionError))
    } finally {
      setBusy(false)
    }
  }

  const isFree = plan.amount_minor === 0

  return (
    <li className="space-y-3 px-5 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-[0.875rem] font-medium">
            <span>{plan.name}</span>
            {plan.is_default ? <Badge tone="brand">Default</Badge> : null}
            {plan.is_highlighted ? (
              <Badge tone="info">
                <Sparkles className="me-1 size-3" aria-hidden="true" />
                {plan.badge_text || 'Featured'}
              </Badge>
            ) : plan.badge_text ? (
              <Badge tone="info">{plan.badge_text}</Badge>
            ) : null}
            {plan.trial_days > 0 ? (
              <Badge tone="positive">{plan.trial_days}-day trial</Badge>
            ) : null}
            {plan.is_active ? null : <Badge tone="neutral">Hidden</Badge>}
          </div>

          <p className="text-ink-muted text-[0.8125rem]">
            {priceLabel(
              plan.amount_minor,
              plan.currency,
              plan.billing_interval,
              plan.interval_count,
            )}
            {' · '}
            {limitsSummary(plan.limits)}
            {' · '}
            {plan.subscriber_count === 1 ? '1 agency' : `${plan.subscriber_count} agencies`}
          </p>

          {plan.description ? (
            <p className="text-ink-subtle text-[0.75rem]">{plan.description}</p>
          ) : null}

          {plan.features.length > 0 ? (
            <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
              {plan.features.map((feature) => (
                <li
                  key={feature}
                  className="text-ink-muted flex items-center gap-1.5 text-[0.75rem]"
                >
                  <Check className="text-brand-600 size-3 shrink-0" aria-hidden="true" />
                  <span>{feature}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="ghost" onClick={() => setEditing((value) => !value)}>
            {editing ? 'Close' : 'Edit'}
          </Button>
          {isFree && plan.is_active && !plan.is_default ? (
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() =>
                void run(() => setDefaultPlatformPlan(plan.id), `${plan.name} is now the default`)
              }
            >
              Make default
            </Button>
          ) : null}
          {plan.is_default ? null : (
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() =>
                void run(
                  () => setPlatformPlanActive(plan.id, !plan.is_active),
                  plan.is_active ? `${plan.name} is hidden` : `${plan.name} is visible`,
                )
              }
            >
              {plan.is_active ? 'Hide' : 'Show'}
            </Button>
          )}
        </div>
      </div>

      {editing ? (
        <div className="border-line bg-surface-muted/40 space-y-4 rounded-md border p-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Name">
              <Input value={name} onChange={(event) => setName(event.target.value)} />
            </Field>
            <Field label="Badge label" hint="Optional (e.g. Most popular)">
              <Input
                maxLength={40}
                placeholder="Most popular"
                value={badgeText}
                onChange={(event) => setBadgeText(event.target.value)}
              />
            </Field>
            <Field label="Display order">
              <Input
                inputMode="numeric"
                value={sortOrder}
                onChange={(event) => setSortOrder(event.target.value.replace(/[^0-9]/g, ''))}
              />
            </Field>
            {!isFree ? (
              <Field label="Free trial (days)" hint="0 = charge immediately">
                <Input
                  inputMode="numeric"
                  value={trialDays}
                  onChange={(event) => setTrialDays(event.target.value.replace(/[^0-9]/g, ''))}
                />
              </Field>
            ) : null}
            <Field label="Description" className="sm:col-span-2 lg:col-span-2">
              <Input value={description} onChange={(event) => setDescription(event.target.value)} />
            </Field>
            <Field label="Vehicle limit" hint="Blank = unlimited">
              <Input
                inputMode="numeric"
                placeholder="Unlimited"
                value={maxVehicles}
                onChange={(event) => setMaxVehicles(event.target.value.replace(/[^0-9]/g, ''))}
              />
            </Field>
            <Field label="Team member limit" hint="Blank = unlimited">
              <Input
                inputMode="numeric"
                placeholder="Unlimited"
                value={maxTeamMembers}
                onChange={(event) => setMaxTeamMembers(event.target.value.replace(/[^0-9]/g, ''))}
              />
            </Field>
            <Field
              label="Feature bullets"
              hint="One line per feature shown on the Pricing & Billing cards."
              className="sm:col-span-2 lg:col-span-4"
            >
              <Textarea
                rows={4}
                value={featuresText}
                onChange={(event) => setFeaturesText(event.target.value)}
              />
            </Field>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2.5 text-[0.8125rem]">
              <Switch
                checked={isHighlighted}
                onChange={(event) => setIsHighlighted(event.target.checked)}
              />
              <span>Highlight this plan on the pricing page</span>
            </label>
            <Button
              variant="primary"
              isLoading={busy}
              onClick={() =>
                void run(
                  () =>
                    updatePlatformPlan({
                      planId: plan.id,
                      name: name.trim(),
                      description: description.trim() === '' ? null : description.trim(),
                      sortOrder: sortOrder === '' ? null : Number(sortOrder),
                      trialDays: isFree ? 0 : trialDays === '' ? 0 : Number(trialDays),
                      badgeText: badgeText.trim(),
                      isHighlighted,
                      features: parseFeaturesText(featuresText),
                      limits: buildLimits(maxVehicles, maxTeamMembers),
                    }),
                  'Plan saved',
                )
              }
            >
              Save changes
            </Button>
          </div>
        </div>
      ) : null}
      {error ? <p className="text-critical-700 text-[0.8125rem]">{error}</p> : null}
    </li>
  )
}

function CreatePlan({
  onCreated,
  onCancel,
}: {
  onCreated: () => Promise<void>
  onCancel: () => void
}) {
  const toast = useToast()
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [price, setPrice] = useState('')
  const [yearlyPrice, setYearlyPrice] = useState('')
  const [createPair, setCreatePair] = useState(false)
  const [currency, setCurrency] = useState('INR')
  const [interval, setBillingInterval] = useState<BillingInterval>('month')
  const [trialDays, setTrialDays] = useState('14')
  const [badgeText, setBadgeText] = useState('')
  const [isHighlighted, setIsHighlighted] = useState(false)
  const [maxVehicles, setMaxVehicles] = useState('')
  const [maxTeamMembers, setMaxTeamMembers] = useState('')
  const [featuresText, setFeaturesText] = useState(
    'Up to 30 vehicles and 10 team members\nAvailability calendar & conflict lock\nVehicle financing & expiry alerts',
  )
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const create = async () => {
    setError(null)
    const major = Number(price)
    if (price.trim() === '' || !Number.isFinite(major) || major < 0) {
      setError('Enter a price of zero or more.')
      return
    }
    const annualMajor = createPair ? Number(yearlyPrice) : 0
    if (
      createPair &&
      (yearlyPrice.trim() === '' || !Number.isFinite(annualMajor) || annualMajor <= 0)
    ) {
      setError('Enter a valid total annual price (for example, 10x or 12x with discount).')
      return
    }

    const trial = major === 0 ? 0 : trialDays.trim() === '' ? 0 : Number(trialDays)
    if (!Number.isInteger(trial) || trial < 0 || trial > 365) {
      setError('Trial days must be between 0 and 365.')
      return
    }

    setCreating(true)
    try {
      const code = currency.trim().toUpperCase()
      const factor = 10 ** getCurrencyFractionDigits(code)
      const shared = {
        description: description.trim() === '' ? null : description.trim(),
        currency: code,
        trialDays: trial,
        badgeText: badgeText.trim() === '' ? null : badgeText.trim(),
        isHighlighted,
        features: parseFeaturesText(featuresText),
        limits: buildLimits(maxVehicles, maxTeamMembers),
      }

      if (createPair && major > 0) {
        await createPlatformPlan({
          ...shared,
          name: name.trim(),
          amountMinor: Math.round(major * factor),
          interval: 'month',
        })
        await createPlatformPlan({
          ...shared,
          name: `${name.trim()} Annual`,
          amountMinor: Math.round(annualMajor * factor),
          interval: 'year',
        })
        toast.success('Monthly and annual plans created')
      } else {
        await createPlatformPlan({
          ...shared,
          name: name.trim(),
          amountMinor: Math.round(major * factor),
          interval,
        })
        toast.success('Plan created')
      }

      setName('')
      setDescription('')
      setPrice('')
      setYearlyPrice('')
      setBadgeText('')
      setIsHighlighted(false)
      await onCreated()
    } catch (createError) {
      setError(toErrorMessage(createError))
    } finally {
      setCreating(false)
    }
  }

  return (
    <Card>
      <CardHeader
        title="New plan"
        description="Configure recurring monthly or yearly billing, free trial days, fleet/team limits, and the features shown on your Pricing page. Price and interval stay fixed once created; names, trials, limits, and features remain editable."
        actions={
          <Button size="sm" variant="ghost" onClick={onCancel} disabled={creating}>
            <X className="me-1 size-3.5" aria-hidden="true" />
            Close
          </Button>
        }
      />
      <CardBody className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex cursor-pointer items-center gap-2.5 text-[0.8125rem]">
            <Switch
              checked={createPair}
              onChange={(event) => setCreatePair(event.target.checked)}
            />
            <span>Create both Monthly and Annual recurring plans together</span>
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Plan name" required>
            <Input
              placeholder="Growth"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          <Field label={createPair ? 'Monthly price' : 'Price'} required>
            <Input
              inputMode="decimal"
              placeholder="2499"
              value={price}
              onChange={(event) => setPrice(event.target.value)}
            />
          </Field>
          {createPair ? (
            <Field label="Total annual price" hint="Charged once per year" required>
              <Input
                inputMode="decimal"
                placeholder="23988"
                value={yearlyPrice}
                onChange={(event) => setYearlyPrice(event.target.value)}
              />
            </Field>
          ) : (
            <Field label="Billing cycle">
              <Select
                value={interval}
                options={[
                  { value: 'month', label: 'Monthly' },
                  { value: 'year', label: 'Yearly' },
                ]}
                onChange={(event) => setBillingInterval(event.target.value as BillingInterval)}
              />
            </Field>
          )}
          <Field label="Currency">
            <Input
              maxLength={3}
              value={currency}
              onChange={(event) => setCurrency(event.target.value.toUpperCase())}
            />
          </Field>

          <Field label="Free trial (days)" hint="0 = immediate charge">
            <Input
              inputMode="numeric"
              placeholder="14"
              value={trialDays}
              onChange={(event) => setTrialDays(event.target.value.replace(/[^0-9]/g, ''))}
            />
          </Field>
          <Field label="Badge label" hint="Optional card badge">
            <Input
              maxLength={40}
              placeholder="Most popular"
              value={badgeText}
              onChange={(event) => setBadgeText(event.target.value)}
            />
          </Field>
          <Field label="Max active vehicles" hint="Leave blank for unlimited">
            <Input
              inputMode="numeric"
              placeholder="Unlimited"
              value={maxVehicles}
              onChange={(event) => setMaxVehicles(event.target.value.replace(/[^0-9]/g, ''))}
            />
          </Field>
          <Field label="Max team members" hint="Leave blank for unlimited">
            <Input
              inputMode="numeric"
              placeholder="Unlimited"
              value={maxTeamMembers}
              onChange={(event) => setMaxTeamMembers(event.target.value.replace(/[^0-9]/g, ''))}
            />
          </Field>

          <Field label="Description" className="sm:col-span-2 lg:col-span-4">
            <Input
              placeholder="Operational and financial control for active fleets."
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </Field>

          <Field
            label="Plan features (one per line)"
            hint="Displayed as checkmarked lines on the landing pricing section and agency billing page."
            className="sm:col-span-2 lg:col-span-4"
          >
            <Textarea
              rows={4}
              value={featuresText}
              onChange={(event) => setFeaturesText(event.target.value)}
            />
          </Field>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-2.5 text-[0.8125rem]">
          <Switch
            checked={isHighlighted}
            onChange={(event) => setIsHighlighted(event.target.checked)}
          />
          <span>Highlight this plan on the public pricing page</span>
        </label>

        {error ? <p className="text-critical-700 text-[0.8125rem]">{error}</p> : null}
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" isLoading={creating} onClick={() => void create()}>
            {createPair ? 'Create monthly & annual plans' : 'Create plan'}
          </Button>
          <Button variant="ghost" disabled={creating} onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </CardBody>
    </Card>
  )
}

/** Dynamic plans shown across the landing page, /pricing, and every agency's Billing page. */
export function AdminPlansPage() {
  const client = useQueryClient()
  const plans = usePlatformPlans()
  const [showCreate, setShowCreate] = useState(false)
  const refresh = () => client.invalidateQueries({ queryKey: ['platform'] })

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow="Admin"
        title="Plans"
        description="Visible plans appear live on your public pricing section and every agency’s Billing page. Paid plans renew automatically via Razorpay Subscriptions."
        actions={
          !showCreate ? (
            <Button variant="primary" onClick={() => setShowCreate(true)}>
              <Plus className="me-1.5 size-4" aria-hidden="true" />
              New plan
            </Button>
          ) : null
        }
      />

      {showCreate ? (
        <CreatePlan
          onCreated={async () => {
            await refresh()
            setShowCreate(false)
          }}
          onCancel={() => setShowCreate(false)}
        />
      ) : null}

      <Card>
        <CardHeader title="All plans" />
        {plans.isLoading ? (
          <SkeletonTable rows={3} columns={3} />
        ) : plans.isError ? (
          <CardBody>
            <ErrorState error={plans.error} onRetry={() => void plans.refetch()} />
          </CardBody>
        ) : (
          <ul className="divide-line divide-y">
            {(plans.data ?? []).map((plan) => (
              <PlanRow
                key={`${plan.id}:${plan.name}:${plan.description ?? ''}:${plan.sort_order}:${plan.trial_days}:${plan.badge_text ?? ''}:${plan.is_highlighted}:${plan.features.join('|')}:${JSON.stringify(plan.limits)}`}
                plan={plan}
                onChanged={refresh}
              />
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
