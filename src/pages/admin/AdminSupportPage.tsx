import { LifeBuoy } from 'lucide-react'
import { useMemo, useState } from 'react'

import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Card,
  CardBody,
  EmptyState,
  PageHeader,
  Select,
  SkeletonTable,
  useToast,
} from '@/components/ui'
import { TicketListCard } from '@/features/support/components/TicketListCard'
import { TicketThread } from '@/features/support/components/TicketThread'
import { SUPPORT_STATUSES } from '@/features/support/domain'
import {
  useMarkPlatformSupportTicketRead,
  usePlatformSupportComments,
  usePlatformSupportTickets,
  useReplyPlatformSupportTicket,
  useUpdatePlatformSupportTicketStatus,
} from '@/features/support/queries'
import { toErrorMessage } from '@/lib/supabase/errors'
import { cn } from '@/lib/utils/cn'
import type { SupportTicketStatus } from '@/types/database'

export function AdminSupportPage() {
  const toast = useToast()
  const [statusFilter, setStatusFilter] = useState<'' | SupportTicketStatus>('')
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const ticketsQuery = usePlatformSupportTickets(statusFilter === '' ? null : statusFilter)
  const markRead = useMarkPlatformSupportTicketRead()
  const tickets = useMemo(() => ticketsQuery.data ?? [], [ticketsQuery.data])

  // Do not auto-open any ticket on initial load; only show details when clicked.
  const activeTicket = useMemo(
    () => (selectedId ? (tickets.find((t) => t.id === selectedId) ?? null) : null),
    [tickets, selectedId],
  )

  const commentsQuery = usePlatformSupportComments(activeTicket?.id ?? null)
  const replyMutation = useReplyPlatformSupportTicket(
    activeTicket?.organization_id ?? '',
    activeTicket?.id ?? '',
  )
  const statusMutation = useUpdatePlatformSupportTicketStatus()

  const openTicket = (ticketId: string, hasUnread: boolean) => {
    setSelectedId(ticketId)
    if (hasUnread) {
      markRead.mutate(ticketId)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Help & support"
        description="Review agency support tickets, comment or attach documents, and update status."
      />

      <div className="sm:w-64">
        <Select
          aria-label="Filter by ticket status"
          value={statusFilter}
          options={[
            { value: '', label: 'All tickets' },
            ...SUPPORT_STATUSES.map((option) => ({ value: option.value, label: option.label })),
          ]}
          onChange={(event) => setStatusFilter(event.target.value as '' | SupportTicketStatus)}
        />
      </div>

      {ticketsQuery.isLoading ? (
        <SkeletonTable rows={5} columns={4} />
      ) : ticketsQuery.isError ? (
        <Card>
          <CardBody>
            <ErrorState
              error={ticketsQuery.error}
              title="Support tickets could not be loaded"
              onRetry={() => void ticketsQuery.refetch()}
            />
          </CardBody>
        </Card>
      ) : tickets.length === 0 ? (
        <Card>
          <CardBody>
            <EmptyState
              icon={LifeBuoy}
              size="sm"
              title="No support tickets"
              description={
                statusFilter === ''
                  ? 'When an agency submits an issue or question, it appears here.'
                  : 'No support tickets currently have this status.'
              }
            />
          </CardBody>
        </Card>
      ) : (
        <div
          className={cn(
            'grid items-start gap-6',
            activeTicket ? 'lg:grid-cols-[minmax(0,0.42fr)_minmax(0,0.58fr)]' : 'grid-cols-1',
          )}
        >
          <TicketListCard
            ariaLabel="Platform support tickets"
            viewer="admin"
            tickets={tickets}
            selectedId={activeTicket?.id ?? null}
            compact={Boolean(activeTicket)}
            timeZone="UTC"
            onSelect={openTicket}
          />

          {activeTicket ? (
            <TicketThread
              viewer="admin"
              ticket={activeTicket}
              comments={commentsQuery.data ?? []}
              isLoading={commentsQuery.isLoading}
              isError={commentsQuery.isError}
              error={commentsQuery.error}
              onRetry={() => void commentsQuery.refetch()}
              onReply={async (input) => {
                await replyMutation.mutateAsync(input)
                toast.success('Reply sent to agency')
              }}
              isReplying={replyMutation.isPending}
              onChangeStatus={async (nextStatus) => {
                try {
                  await statusMutation.mutateAsync({
                    ticketId: activeTicket.id,
                    status: nextStatus,
                  })
                  toast.success('Ticket status updated')
                } catch (cause) {
                  toast.error('Could not update ticket status', toErrorMessage(cause))
                }
              }}
              isChangingStatus={statusMutation.isPending}
              onClose={() => setSelectedId(null)}
            />
          ) : null}
        </div>
      )}
    </div>
  )
}
