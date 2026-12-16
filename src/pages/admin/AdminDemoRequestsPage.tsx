import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Clock, Copy, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Badge,
  type BadgeTone,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  PageHeader,
  Select,
  SkeletonTable,
  useToast,
} from '@/components/ui'
import { deletePlatformDemoAccount, updatePlatformDemoRequestStatus } from '@/features/platform/api'
import { CreateDemoAccountDialog } from '@/features/platform/components/CreateDemoAccountDialog'
import { usePlatformDemoAccounts, usePlatformDemoRequests } from '@/features/platform/queries'
import { formatDateTime } from '@/lib/datetime/format'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { DemoRequestStatus, PlatformDemoAccountRow } from '@/types/database'

const STATUS_LABEL: Record<DemoRequestStatus, string> = {
  new: 'New',
  contacted: 'Contacted',
  scheduled: 'Scheduled',
  archived: 'Archived',
}

const STATUS_TONE: Record<DemoRequestStatus, BadgeTone> = {
  new: 'info',
  contacted: 'caution',
  scheduled: 'positive',
  archived: 'neutral',
}

const FILTER_OPTIONS: readonly { value: '' | DemoRequestStatus; label: string }[] = [
  { value: '', label: 'All requests' },
  { value: 'new', label: 'New' },
  { value: 'contacted', label: 'Contacted' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'archived', label: 'Archived' },
]

const STATUS_EDIT_OPTIONS: readonly { value: DemoRequestStatus; label: string }[] = [
  { value: 'new', label: 'New' },
  { value: 'contacted', label: 'Contacted' },
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'archived', label: 'Archived' },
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

/** Temporary 1-hour demo logins + inbound demo leads submitted from the homepage modal. */
export function AdminDemoRequestsPage() {
  const [statusFilter, setStatusFilter] = useState<'' | DemoRequestStatus>('')
  const [createOpen, setCreateOpen] = useState(false)
  const queryClient = useQueryClient()
  const toast = useToast()

  const demoAccountsQuery = usePlatformDemoAccounts()
  const demoAccounts = demoAccountsQuery.data ?? []

  const requests = usePlatformDemoRequests({
    status: statusFilter === '' ? null : statusFilter,
    limit: 200,
  })
  const rows = requests.data ?? []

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

  const updateStatus = useMutation({
    mutationFn: ({ requestId, status }: { requestId: string; status: DemoRequestStatus }) =>
      updatePlatformDemoRequestStatus(requestId, status),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['platform', 'demos'] })
      toast.success('Demo request updated')
    },
    onError: (error: unknown) => {
      toast.error('Could not update status', toErrorMessage(error))
    },
  })

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Demos & temporary IDs"
        description="Create temporary 1-hour demo logins with custom features and limits, or review inbound homepage requests."
        actions={
          <Button
            type="button"
            variant="primary"
            leadingIcon={<Plus aria-hidden="true" />}
            onClick={() => setCreateOpen(true)}
          >
            Create a new demo
          </Button>
        }
      />

      {/* Temporary Demo IDs (auto-deleted after 1 hour) */}
      <Card>
        <CardHeader
          title="Temporary demo IDs"
          description="Each demo login is valid for 1 hour. After 1 hour, the login and every record it created are deleted automatically."
          actions={<Badge tone="info">{demoAccounts.length} active</Badge>}
        />
        {demoAccountsQuery.isLoading ? (
          <SkeletonTable rows={2} columns={5} />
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
              title="No active temporary demo IDs"
              description='Click "Create a new demo" to generate a 1-hour ID & password with selected features and limits.'
            />
          </CardBody>
        ) : (
          <div className="divide-line divide-y">
            {demoAccounts.map((demo) => {
              const enabledCount = Object.values(demo.features_snapshot ?? {}).filter(
                Boolean,
              ).length
              return (
                <div
                  key={demo.id}
                  className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-ink text-[0.875rem] font-semibold">{demo.demo_label}</p>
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
                        onClick={() => {
                          void navigator.clipboard
                            .writeText(demo.demo_email)
                            .then(() => toast.success('Demo ID copied'))
                        }}
                        className="text-ink-muted hover:text-ink inline-flex items-center gap-1"
                      >
                        <Copy className="size-3" aria-hidden="true" />
                        Copy ID
                      </button>
                    </div>
                    <p className="text-ink-muted text-[0.75rem]">
                      {enabledCount} features enabled · {summarizeDemoLimits(demo.limits_snapshot)}
                    </p>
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
              )
            })}
          </div>
        )}
      </Card>

      {/* Inbound Demo Requests */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-ink text-[1rem] font-semibold">Demo requests</h2>
        <div className="sm:w-64">
          <Select
            aria-label="Filter by request status"
            value={statusFilter}
            options={FILTER_OPTIONS.map((option) => ({ value: option.value, label: option.label }))}
            onChange={(event) => setStatusFilter(event.target.value as '' | DemoRequestStatus)}
          />
        </div>
      </div>

      <Card>
        {requests.isLoading ? (
          <SkeletonTable rows={5} columns={6} />
        ) : requests.isError ? (
          <CardBody>
            <ErrorState error={requests.error} onRetry={() => void requests.refetch()} />
          </CardBody>
        ) : rows.length === 0 ? (
          <CardBody>
            <EmptyState
              size="sm"
              title="No demo requests"
              description={
                statusFilter === ''
                  ? 'When a visitor submits Book a demo on the homepage, their details appear here.'
                  : 'No demo requests currently have this status.'
              }
            />
          </CardBody>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[60rem] text-start text-[0.8125rem]">
              <thead className="text-ink-subtle text-[0.75rem]">
                <tr>
                  <th className="w-10 py-3 ps-5 pe-2 font-medium">#</th>
                  <th className="px-5 py-3 font-medium">Submitted</th>
                  <th className="px-5 py-3 font-medium">Client</th>
                  <th className="px-5 py-3 font-medium">Agency &amp; fleet</th>
                  <th className="px-5 py-3 font-medium">Notes</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium">Update</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((item, index) => (
                  <tr key={item.id} className="border-line border-t align-top">
                    <td className="text-ink-subtle py-3 ps-5 pe-2 tabular-nums" data-numeric="">
                      {index + 1}
                    </td>
                    <td className="text-ink-muted px-5 py-3 whitespace-nowrap">
                      {formatDateTime(new Date(item.created_at), {
                        locale: 'en',
                        timeZone: 'UTC',
                      })}
                    </td>
                    <td className="px-5 py-3">
                      <p className="text-ink font-medium">{item.full_name}</p>
                      <p className="text-ink-muted text-[0.75rem]">{item.email}</p>
                      <p className="text-ink-subtle text-[0.75rem] tabular-nums">{item.phone}</p>
                    </td>
                    <td className="px-5 py-3">
                      <p className="text-ink font-medium">{item.company_name}</p>
                      <p className="text-ink-subtle text-[0.75rem]">{item.fleet_size} vehicles</p>
                    </td>
                    <td className="text-ink-muted max-w-xs px-5 py-3 text-[0.75rem]">
                      {item.notes ? item.notes : '—'}
                    </td>
                    <td className="px-5 py-3">
                      <Badge tone={STATUS_TONE[item.status]}>{STATUS_LABEL[item.status]}</Badge>
                    </td>
                    <td className="px-5 py-3">
                      <div className="w-36">
                        <Select
                          aria-label={`Status for ${item.full_name}`}
                          value={item.status}
                          disabled={updateStatus.isPending}
                          options={STATUS_EDIT_OPTIONS.map((option) => ({
                            value: option.value,
                            label: option.label,
                          }))}
                          onChange={(event) => {
                            const nextStatus = event.target.value as DemoRequestStatus
                            updateStatus.mutate({ requestId: item.id, status: nextStatus })
                          }}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <CreateDemoAccountDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={async () => {
          await queryClient.invalidateQueries({ queryKey: ['platform', 'demo-accounts'] })
          await queryClient.invalidateQueries({ queryKey: ['platform', 'agencies'] })
        }}
      />
    </div>
  )
}
