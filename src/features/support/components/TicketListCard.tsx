import { MessageSquare } from 'lucide-react'

import { Badge, Card } from '@/components/ui'
import { PRIORITY_LABEL, PRIORITY_TONE, STATUS_TONE, statusLabel } from '@/features/support/domain'
import { formatDateTime } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { cn } from '@/lib/utils/cn'
import type { AgencySupportTicketRow, PlatformSupportTicketRow } from '@/types/database'

export type SupportTicketListItem = AgencySupportTicketRow | PlatformSupportTicketRow

export interface TicketListCardProps {
  ariaLabel: string
  viewer: 'agency' | 'admin'
  tickets: readonly SupportTicketListItem[]
  selectedId: string | null
  compact: boolean
  timeZone: string
  onSelect: (ticketId: string, hasUnread: boolean) => void
}

function isPlatformTicket(ticket: SupportTicketListItem): ticket is PlatformSupportTicketRow {
  return 'organization_name' in ticket
}

/**
 * Compact ticket list shared by the agency and platform support workspaces.
 * Renders single-line rows when full-width and tight two-line rows beside the thread pane.
 */
export function TicketListCard({
  ariaLabel,
  viewer,
  tickets,
  selectedId,
  compact,
  timeZone,
  onSelect,
}: TicketListCardProps) {
  const { locale } = useAppTranslation()
  return (
    <Card>
      <ul className="divide-line divide-y" aria-label={ariaLabel}>
        {tickets.map((ticket) => {
          const isSelected = selectedId === ticket.id
          const organizationName =
            viewer === 'admin' && isPlatformTicket(ticket) ? ticket.organization_name : null
          const needsReply =
            viewer === 'admin' &&
            ticket.last_reply_by_role === 'agency' &&
            ticket.status !== 'resolved' &&
            ticket.status !== 'closed'
          const unreadLabel = viewer === 'admin' ? 'Unread agency message' : 'Unread reply'
          const timestamp = formatDateTime(new Date(ticket.last_reply_at), {
            locale,
            timeZone,
          })

          return (
            <li key={ticket.id}>
              <button
                type="button"
                onClick={() => onSelect(ticket.id, ticket.has_unread)}
                className={cn(
                  'hover:bg-surface-muted/60 w-full text-start transition-colors',
                  compact
                    ? 'space-y-1.5 px-4 py-3'
                    : 'flex flex-col gap-1.5 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3',
                  isSelected && 'bg-brand-50/50 border-brand-600 border-s-2',
                )}
              >
                {compact ? (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 flex-1 items-center gap-2">
                        {ticket.has_unread ? (
                          <span
                            aria-label={unreadLabel}
                            className="bg-critical-600 size-2 shrink-0 rounded-full"
                          />
                        ) : null}
                        <span className="identifier text-ink-subtle shrink-0 text-[0.75rem]">
                          {ticket.ticket_number}
                        </span>
                        {organizationName ? (
                          <>
                            <span className="text-ink-subtle shrink-0 text-[0.75rem]">·</span>
                            <span className="text-ink shrink-0 text-[0.75rem] font-medium">
                              {organizationName}
                            </span>
                          </>
                        ) : null}
                        <span className="text-ink min-w-0 truncate text-[0.875rem] font-medium">
                          {ticket.subject}
                        </span>
                      </span>
                      <Badge className="shrink-0" tone={STATUS_TONE[ticket.status]}>
                        {statusLabel(ticket.status, viewer)}
                      </Badge>
                    </div>
                    <div className="text-ink-subtle flex flex-wrap items-center justify-between gap-2 text-[0.75rem]">
                      <span className="flex items-center gap-2">
                        <Badge tone={PRIORITY_TONE[ticket.priority]}>
                          {PRIORITY_LABEL[ticket.priority]}
                        </Badge>
                        <span className="inline-flex items-center gap-1">
                          <MessageSquare className="size-3" aria-hidden="true" />
                          {ticket.comment_count}
                        </span>
                        {needsReply ? <Badge tone="caution">Needs reply</Badge> : null}
                      </span>
                      <span>{timestamp}</span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      {ticket.has_unread ? (
                        <span
                          aria-label={unreadLabel}
                          className="bg-critical-600 size-2 shrink-0 rounded-full"
                        />
                      ) : null}
                      <span className="identifier text-ink-subtle shrink-0 text-[0.75rem]">
                        {ticket.ticket_number}
                      </span>
                      {organizationName ? (
                        <>
                          <span className="text-ink-subtle shrink-0 text-[0.75rem]">·</span>
                          <span className="text-ink shrink-0 text-[0.75rem] font-medium">
                            {organizationName}
                          </span>
                        </>
                      ) : null}
                      <span className="text-ink min-w-0 truncate text-[0.875rem] font-medium">
                        {ticket.subject}
                      </span>
                    </div>
                    <div className="text-ink-subtle flex shrink-0 flex-wrap items-center gap-2 text-[0.75rem]">
                      {needsReply ? <Badge tone="caution">Needs reply</Badge> : null}
                      <Badge tone={PRIORITY_TONE[ticket.priority]}>
                        {PRIORITY_LABEL[ticket.priority]}
                      </Badge>
                      <span className="inline-flex items-center gap-1">
                        <MessageSquare className="size-3" aria-hidden="true" />
                        {ticket.comment_count}
                      </span>
                      <Badge tone={STATUS_TONE[ticket.status]}>
                        {statusLabel(ticket.status, viewer)}
                      </Badge>
                      <span className="whitespace-nowrap">{timestamp}</span>
                    </div>
                  </>
                )}
              </button>
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
