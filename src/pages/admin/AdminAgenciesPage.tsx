import { useQueryClient } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import { adminAgencyDetailPath } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Badge,
  Button,
  Card,
  CardBody,
  EmptyState,
  Input,
  PageHeader,
  Select,
  SkeletonTable,
} from '@/components/ui'
import { setAgencyPlan } from '@/features/platform/api'
import { usePlatformDirectory, usePlatformPlans } from '@/features/platform/queries'
import {
  ASSIGNABLE_STATUSES,
  PROVIDER_LABEL,
  STATUS_LABEL,
  priceLabel,
  statusTone,
} from '@/features/subscription/domain'
import { formatDate } from '@/lib/datetime/format'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { PlatformAgencyRow, PlatformPlanRow, SubscriptionStatus } from '@/types/database'

type Filter = 'all' | 'free' | 'paid' | 'attention' | 'canceled'

const FILTERS: readonly { value: Filter; label: string }[] = [
  { value: 'all', label: 'All agencies' },
  { value: 'paid', label: 'Paid plans' },
  { value: 'free', label: 'Free plan' },
  { value: 'attention', label: 'Payment failed or unpaid' },
  { value: 'canceled', label: 'Canceled' },
]

function matchesFilter(agency: PlatformAgencyRow, filter: Filter): boolean {
  const paid = (agency.amount_minor ?? 0) > 0
  switch (filter) {
    case 'all':
      return true
    case 'free':
      return !paid
    case 'paid':
      return paid && agency.status !== 'canceled'
    case 'attention':
      return agency.status === 'past_due' || agency.status === 'unpaid'
    case 'canceled':
      return agency.status === 'canceled'
  }
}

function AgencyRow({
  agency,
  plans,
  serialNumber,
  onSaved,
}: {
  agency: PlatformAgencyRow
  plans: readonly PlatformPlanRow[]
  serialNumber: number
  onSaved: () => Promise<void>
}) {
  const [planId, setPlanId] = useState(agency.plan_id ?? '')
  const [status, setStatus] = useState<SubscriptionStatus>(
    agency.status && ASSIGNABLE_STATUSES.includes(agency.status) ? agency.status : 'active',
  )
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const options = plans.filter((plan) => plan.is_active || plan.id === agency.plan_id)
  const changed = planId !== (agency.plan_id ?? '') || status !== agency.status

  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      await setAgencyPlan(agency.organization_id, planId === '' ? null : planId, status)
      await onSaved()
    } catch (saveError) {
      setError(toErrorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  return (
    <tr className="border-line border-t align-top">
      <td className="text-ink-subtle py-3 ps-5 pe-2 tabular-nums" data-numeric="">
        {serialNumber}
      </td>
      <td className="px-5 py-3">
        <Link
          to={adminAgencyDetailPath(agency.organization_id)}
          className="font-medium hover:underline"
        >
          {agency.name}
        </Link>
        <p className="text-ink-subtle text-[0.75rem]">{agency.owner_email ?? 'No owner'}</p>
      </td>
      <td className="text-ink-muted px-5 py-3">
        {formatDate(new Date(agency.signed_up_at), { locale: 'en', timeZone: 'UTC' })}
      </td>
      <td className="px-5 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone={statusTone(agency.status)}>
            {agency.status ? STATUS_LABEL[agency.status] : 'No plan'}
          </Badge>
          {agency.provider ? (
            <span className="text-ink-subtle text-[0.75rem]">
              {PROVIDER_LABEL[agency.provider]}
            </span>
          ) : null}
        </div>
      </td>
      <td className="px-5 py-3">
        <Select
          aria-label={`Plan for ${agency.name}`}
          value={planId}
          options={options.map((plan) => ({
            value: plan.id,
            label: `${plan.name} · ${priceLabel(plan.amount_minor, plan.currency, plan.billing_interval, plan.interval_count)}`,
          }))}
          onChange={(event) => setPlanId(event.target.value)}
        />
      </td>
      <td className="px-5 py-3">
        <Select
          aria-label={`Status for ${agency.name}`}
          value={status}
          options={ASSIGNABLE_STATUSES.map((value) => ({ value, label: STATUS_LABEL[value] }))}
          onChange={(event) => setStatus(event.target.value as SubscriptionStatus)}
        />
      </td>
      <td className="px-5 py-3">
        <div className="flex flex-col items-start gap-1">
          <Button
            size="sm"
            variant="secondary"
            disabled={!changed}
            isLoading={saving}
            onClick={() => void save()}
          >
            Save
          </Button>
          {error ? <span className="text-critical-700 text-[0.75rem]">{error}</span> : null}
        </div>
      </td>
    </tr>
  )
}

/** Every agency, its plan and status, with a plan change for each one. */
export function AdminAgenciesPage() {
  const client = useQueryClient()
  const directory = usePlatformDirectory()
  const plans = usePlatformPlans()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')

  const refresh = () => client.invalidateQueries({ queryKey: ['platform'] })

  const agencies = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return (directory.data ?? []).filter(
      (agency) =>
        matchesFilter(agency, filter) &&
        (needle === '' ||
          agency.name.toLowerCase().includes(needle) ||
          (agency.owner_email ?? '').toLowerCase().includes(needle)),
    )
  }, [directory.data, filter, query])

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Agencies"
        description="Every agency that signed up, the plan it is on, and its subscription status. Changing a plan here cancels any Razorpay subscription the agency had."
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative sm:w-80">
          <Search
            className="text-ink-subtle pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2"
            aria-hidden="true"
          />
          <Input
            aria-label="Search agencies"
            placeholder="Search by agency or owner email"
            className="ps-9"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div className="sm:w-64">
          <Select
            aria-label="Filter by status"
            value={filter}
            options={FILTERS.map((option) => ({ value: option.value, label: option.label }))}
            onChange={(event) => setFilter(event.target.value as Filter)}
          />
        </div>
      </div>

      <Card>
        {directory.isLoading ? (
          <SkeletonTable rows={5} columns={6} />
        ) : directory.isError ? (
          <CardBody>
            <ErrorState error={directory.error} onRetry={() => void directory.refetch()} />
          </CardBody>
        ) : agencies.length === 0 ? (
          <CardBody>
            <EmptyState
              size="sm"
              title={(directory.data ?? []).length === 0 ? 'No agencies yet' : 'No agency matches'}
              description={
                (directory.data ?? []).length === 0
                  ? 'When a rental agency signs up, it appears in this list.'
                  : 'Try another search or filter.'
              }
            />
          </CardBody>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[60rem] text-left text-[0.8125rem]">
              <thead className="text-ink-subtle text-[0.75rem]">
                <tr>
                  <th className="w-10 py-3 ps-5 pe-2 font-medium">#</th>
                  <th className="px-5 py-3 font-medium">Agency</th>
                  <th className="px-5 py-3 font-medium">Signed up</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium">Plan</th>
                  <th className="px-5 py-3 font-medium">Set status</th>
                  <th className="px-5 py-3 font-medium">
                    <span className="sr-only">Save</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {agencies.map((agency, index) => (
                  <AgencyRow
                    key={`${agency.organization_id}:${agency.plan_id ?? ''}:${agency.status ?? ''}`}
                    agency={agency}
                    plans={plans.data ?? []}
                    serialNumber={index + 1}
                    onSaved={refresh}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}
