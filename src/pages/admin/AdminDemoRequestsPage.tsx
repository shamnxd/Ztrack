import { useMutation, useQueryClient } from '@tanstack/react-query'
import { KeyRound } from 'lucide-react'
import { useState } from 'react'

import { paths } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Badge,
  type BadgeTone,
  ButtonLink,
  Card,
  CardBody,
  EmptyState,
  PageHeader,
  Select,
  SkeletonTable,
  useToast,
} from '@/components/ui'
import { updatePlatformDemoRequestStatus } from '@/features/platform/api'
import { usePlatformDemoRequests } from '@/features/platform/queries'
import { formatDateTime } from '@/lib/datetime/format'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { DemoRequestStatus } from '@/types/database'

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

/** Inbound demo leads submitted from the homepage booking form. */
export function AdminDemoRequestsPage() {
  const [statusFilter, setStatusFilter] = useState<'' | DemoRequestStatus>('')
  const queryClient = useQueryClient()
  const toast = useToast()

  const requests = usePlatformDemoRequests({
    status: statusFilter === '' ? null : statusFilter,
    limit: 200,
  })
  const rows = requests.data ?? []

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
        title="Demo requests"
        description="Inbound demo leads submitted from the homepage booking modal."
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="sm:w-52">
              <Select
                aria-label="Filter by request status"
                value={statusFilter}
                options={FILTER_OPTIONS.map((option) => ({
                  value: option.value,
                  label: option.label,
                }))}
                onChange={(event) => setStatusFilter(event.target.value as '' | DemoRequestStatus)}
              />
            </div>
            <ButtonLink
              to={paths.adminTempDemos}
              size="sm"
              variant="secondary"
              leadingIcon={<KeyRound className="size-4" aria-hidden="true" />}
            >
              Temporary demo IDs
            </ButtonLink>
          </div>
        }
      />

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
    </div>
  )
}
