import { LifeBuoy, Paperclip, Plus, X } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'

import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Alert,
  Button,
  Card,
  CardBody,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  SkeletonTable,
  Textarea,
  useToast,
} from '@/components/ui'
import { TicketListCard } from '@/features/support/components/TicketListCard'
import { TicketThread } from '@/features/support/components/TicketThread'
import { SUPPORT_CATEGORIES, SUPPORT_PRIORITIES } from '@/features/support/domain'
import {
  useAgencySupportComments,
  useAgencySupportTickets,
  useCreateSupportTicket,
  useMarkAgencySupportTicketRead,
  useReplyAgencySupportTicket,
  useSetAgencySupportTicketStatus,
} from '@/features/support/queries'
import { useOrganization } from '@/features/workspace/workspace-context'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { toErrorMessage } from '@/lib/supabase/errors'
import { cn } from '@/lib/utils/cn'
import type { SupportTicketCategory, SupportTicketPriority } from '@/types/database'

type FilterGroup = 'all' | 'active' | 'resolved'

function NewTicketDialog({
  organizationId,
  onCreated,
  onClose,
}: {
  organizationId: string
  onCreated: (ticketId: string) => void
  onClose: () => void
}) {
  const { t } = useAppTranslation()
  const toast = useToast()
  const createTicket = useCreateSupportTicket(organizationId)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const [subject, setSubject] = useState('')
  const [category, setCategory] = useState<SupportTicketCategory>('general')
  const [priority, setPriority] = useState<SupportTicketPriority>('normal')
  const [message, setMessage] = useState('')
  const [attachment, setAttachment] = useState<File | null>(null)
  const [error, setError] = useState<string | null>(null)

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)
    if (subject.trim().length < 3) {
      setError(t('workspace.extra.workspaceOpsDeep.subjectMinLengthError'))
      return
    }
    if (message.trim().length === 0 && !attachment) {
      setError(t('workspace.extra.workspaceOpsDeep.describeOrAttachError'))
      return
    }
    try {
      const id = await createTicket.mutateAsync({
        organizationId,
        subject: subject.trim(),
        category,
        priority,
        message: message.trim(),
        attachment,
      })
      toast.success(
        t('workspace.extra.workspaceOpsDeep.ticketSubmittedToast'),
        t('workspace.extra.workspaceOpsDeep.adminWillRespondDesc'),
      )
      onCreated(id)
    } catch (cause) {
      setError(toErrorMessage(cause))
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        title={t('workspace.extra.peopleAndSettingsUi.newSupportTicket')}
        description={t('workspace.extra.workspaceOpsDeep.newTicketDialogDesc')}
      >
        <form onSubmit={(event) => void submit(event)} className="space-y-4">
          {error ? <Alert tone="critical">{error}</Alert> : null}

          <Field label={t('workspace.extra.peopleAndSettingsUi.subjectLabel')} required>
            <Input
              autoFocus
              maxLength={160}
              placeholder={t('workspace.extra.workspaceOpsDeep.ticketSubjectPlaceholder')}
              value={subject}
              onChange={(event) => setSubject(event.target.value)}
            />
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('workspace.extra.peopleAndSettingsUi.categoryLabel')}>
              <Select
                value={category}
                options={SUPPORT_CATEGORIES.map((c) => ({ value: c.value, label: c.label }))}
                onChange={(event) => setCategory(event.target.value as SupportTicketCategory)}
              />
            </Field>
            <Field label={t('workspace.extra.workspaceOpsDeep.priorityLabel')}>
              <Select
                value={priority}
                options={SUPPORT_PRIORITIES.map((p) => ({ value: p.value, label: p.label }))}
                onChange={(event) => setPriority(event.target.value as SupportTicketPriority)}
              />
            </Field>
          </div>

          <Field label={t('workspace.extra.workspaceOpsDeep.detailsLabel')} required>
            <Textarea
              rows={4}
              maxLength={4000}
              placeholder={t('workspace.extra.workspaceOpsDeep.ticketDetailsPlaceholder')}
              value={message}
              onChange={(event) => setMessage(event.target.value)}
            />
          </Field>

          <div className="space-y-1.5">
            <input
              ref={fileInputRef}
              id="new-ticket-attachment"
              type="file"
              accept="application/pdf,image/png,image/jpeg,image/webp"
              className="sr-only"
              onChange={(event) => setAttachment(event.target.files?.[0] ?? null)}
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                leadingIcon={<Paperclip />}
                onClick={() => fileInputRef.current?.click()}
              >
                {t('workspace.extra.workspaceOpsDeep.attachDocumentBtn')}
              </Button>
              {attachment ? (
                <span className="border-line bg-surface-muted inline-flex max-w-xs items-center gap-1.5 rounded-full border px-2.5 py-1 text-[0.75rem]">
                  <span className="truncate">{attachment.name}</span>
                  <button
                    type="button"
                    aria-label={t('workspace.extra.workspaceOpsDeep.removeAttachmentAria')}
                    className="text-ink-subtle hover:text-ink"
                    onClick={() => {
                      setAttachment(null)
                      if (fileInputRef.current) fileInputRef.current.value = ''
                    }}
                  >
                    <X className="size-3.5" aria-hidden="true" />
                  </button>
                </span>
              ) : (
                <span className="text-ink-subtle text-[0.75rem]">
                  {t('workspace.extra.workspaceOpsDeep.ticketAttachmentHint')}
                </span>
              )}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="primary" isLoading={createTicket.isPending}>
              {t('workspace.extra.workspaceOpsDeep.submitTicketBtn')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function SupportPage() {
  const { t } = useAppTranslation()
  const organization = useOrganization()
  const toast = useToast()

  const ticketsQuery = useAgencySupportTickets(organization.id)
  const markRead = useMarkAgencySupportTicketRead(organization.id)
  const [filter, setFilter] = useState<FilterGroup>('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [showNew, setShowNew] = useState(false)

  const tickets = useMemo(() => ticketsQuery.data ?? [], [ticketsQuery.data])
  const filteredTickets = useMemo(() => {
    if (filter === 'active') {
      return tickets.filter((t) => t.status !== 'resolved' && t.status !== 'closed')
    }
    if (filter === 'resolved') {
      return tickets.filter((t) => t.status === 'resolved' || t.status === 'closed')
    }
    return tickets
  }, [tickets, filter])

  // Do not auto-open any ticket when the page loads; only show details when clicked.
  const activeTicket = useMemo(
    () => (selectedId ? (filteredTickets.find((t) => t.id === selectedId) ?? null) : null),
    [filteredTickets, selectedId],
  )

  const commentsQuery = useAgencySupportComments(organization.id, activeTicket?.id ?? null)
  const replyMutation = useReplyAgencySupportTicket(organization.id, activeTicket?.id ?? '')
  const statusMutation = useSetAgencySupportTicketStatus(organization.id)

  const openTicket = (ticketId: string, hasUnread: boolean) => {
    setSelectedId(ticketId)
    if (hasUnread) {
      markRead.mutate(ticketId)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('workspace.pages.supportTitle')}
        description={t('workspace.pages.supportDesc')}
        actions={
          <Button variant="primary" leadingIcon={<Plus />} onClick={() => setShowNew(true)}>
            {t('workspace.extra.workspaceOpsDeep.newTicketBtn')}
          </Button>
        }
      />

      {showNew ? (
        <NewTicketDialog
          organizationId={organization.id}
          onCreated={(ticketId) => {
            setSelectedId(ticketId)
            setFilter('all')
            setShowNew(false)
          }}
          onClose={() => setShowNew(false)}
        />
      ) : null}

      <div className="sm:w-56">
        <Select
          aria-label={t('workspace.extra.workspaceOpsDeep.filterTicketsAria')}
          value={filter}
          options={[
            { value: 'all', label: t('workspace.extra.workspaceOpsDeep.allTicketsOption') },
            { value: 'active', label: t('workspace.extra.workspaceOpsDeep.openActiveOption') },
            {
              value: 'resolved',
              label: t('workspace.extra.workspaceOpsDeep.resolvedClosedOption'),
            },
          ]}
          onChange={(event) => setFilter(event.target.value as FilterGroup)}
        />
      </div>

      {ticketsQuery.isLoading ? (
        <SkeletonTable rows={4} columns={3} />
      ) : ticketsQuery.isError ? (
        <Card>
          <CardBody>
            <ErrorState
              error={ticketsQuery.error}
              title={t('workspace.extra.workspaceOpsDeep.supportTicketsLoadError')}
              onRetry={() => void ticketsQuery.refetch()}
            />
          </CardBody>
        </Card>
      ) : filteredTickets.length === 0 ? (
        <Card>
          <CardBody>
            <EmptyState
              icon={LifeBuoy}
              title={
                tickets.length === 0
                  ? t('workspace.extra.workspaceOpsDeep.noTicketsYetTitle')
                  : t('workspace.extra.workspaceOpsDeep.noTicketsMatchTitle')
              }
              description={
                tickets.length === 0
                  ? t('workspace.extra.workspaceOpsDeep.noTicketsYetDesc')
                  : t('workspace.extra.workspaceOpsDeep.noTicketsMatchDesc')
              }
              action={
                tickets.length === 0 ? (
                  <Button variant="primary" size="sm" onClick={() => setShowNew(true)}>
                    {t('workspace.extra.workspaceOpsDeep.submitFirstTicketBtn')}
                  </Button>
                ) : undefined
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
            ariaLabel={t('workspace.extra.workspaceOpsDeep.supportTicketsAria')}
            viewer="agency"
            tickets={filteredTickets}
            selectedId={activeTicket?.id ?? null}
            compact={Boolean(activeTicket)}
            timeZone={organization.time_zone}
            onSelect={openTicket}
          />

          {activeTicket ? (
            <TicketThread
              viewer="agency"
              ticket={activeTicket}
              comments={commentsQuery.data ?? []}
              isLoading={commentsQuery.isLoading}
              isError={commentsQuery.isError}
              error={commentsQuery.error}
              onRetry={() => void commentsQuery.refetch()}
              onReply={async (input) => {
                await replyMutation.mutateAsync(input)
                toast.success(t('workspace.extra.workspaceOpsDeep.replySentToast'))
              }}
              isReplying={replyMutation.isPending}
              onChangeStatus={async (nextStatus) => {
                if (nextStatus !== 'open' && nextStatus !== 'resolved') return
                try {
                  await statusMutation.mutateAsync({
                    ticketId: activeTicket.id,
                    status: nextStatus,
                  })
                  toast.success(
                    nextStatus === 'resolved'
                      ? t('workspace.extra.workspaceOpsDeep.ticketResolvedToast')
                      : t('workspace.extra.workspaceOpsDeep.ticketReopenedToast'),
                  )
                } catch (cause) {
                  toast.error(
                    t('workspace.extra.workspaceOpsDeep.couldNotUpdateTicketToast'),
                    toErrorMessage(cause),
                  )
                }
              }}
              isChangingStatus={statusMutation.isPending}
              onClose={() => setSelectedId(null)}
              timeZone={organization.time_zone}
            />
          ) : null}
        </div>
      )}
    </div>
  )
}
