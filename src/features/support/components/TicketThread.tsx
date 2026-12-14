import {
  ExternalLink,
  FileText,
  MessageSquare,
  Paperclip,
  Send,
  ShieldCheck,
  UserRound,
  X,
} from 'lucide-react'
import { useRef, useState } from 'react'

import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Select,
  Skeleton,
  Textarea,
} from '@/components/ui'
import { formatDateTime } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { toErrorMessage } from '@/lib/supabase/errors'
import { cn } from '@/lib/utils/cn'
import type {
  AgencySupportTicketRow,
  PlatformSupportTicketRow,
  SupportCommentRow,
  SupportTicketStatus,
} from '@/types/database'

import {
  CATEGORY_LABEL,
  PRIORITY_LABEL,
  PRIORITY_TONE,
  STATUS_TONE,
  SUPPORT_STATUSES,
  statusLabel,
} from '../domain'
import { signSupportAttachmentUrl } from '../storage'

export interface TicketThreadProps {
  viewer: 'agency' | 'admin'
  ticket: AgencySupportTicketRow | PlatformSupportTicketRow
  comments: SupportCommentRow[]
  isLoading: boolean
  isError: boolean
  error: unknown
  onRetry: () => void
  onReply: (input: { body: string; attachment?: File | null }) => Promise<void>
  isReplying: boolean
  onChangeStatus: (status: SupportTicketStatus) => Promise<void>
  isChangingStatus: boolean
  onClose?: () => void
  timeZone?: string
}

function isPlatformTicket(
  ticket: AgencySupportTicketRow | PlatformSupportTicketRow,
): ticket is PlatformSupportTicketRow {
  return 'organization_name' in ticket
}

function formatByteSize(bytes: number | null): string {
  if (!bytes || bytes <= 0) return ''
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function TicketThread({
  viewer,
  ticket,
  comments,
  isLoading,
  isError,
  error,
  onRetry,
  onReply,
  isReplying,
  onChangeStatus,
  isChangingStatus,
  onClose,
  timeZone = 'UTC',
}: TicketThreadProps) {
  const { t, locale: ticketLocale } = useAppTranslation()
  const [replyBody, setReplyBody] = useState('')
  const [attachment, setAttachment] = useState<File | null>(null)
  const [replyError, setReplyError] = useState<string | null>(null)
  const [openingAttachmentId, setOpeningAttachmentId] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    const trimmed = replyBody.trim()
    if (!trimmed && !attachment) {
      setReplyError(t('workspace.extra.workspaceOpsDeep.writeReplyOrAttachError'))
      return
    }
    setReplyError(null)
    try {
      await onReply({ body: trimmed, attachment })
      setReplyBody('')
      setAttachment(null)
      if (fileInputRef.current) fileInputRef.current.value = ''
    } catch (cause) {
      setReplyError(toErrorMessage(cause))
    }
  }

  const handleOpenAttachment = async (comment: SupportCommentRow) => {
    if (!comment.attachment_path) return
    setOpeningAttachmentId(comment.id)
    setReplyError(null)
    try {
      const signedUrl = await signSupportAttachmentUrl(comment.attachment_path)
      window.open(signedUrl, '_blank', 'noopener,noreferrer')
    } catch (cause) {
      setReplyError(toErrorMessage(cause))
    } finally {
      setOpeningAttachmentId(null)
    }
  }

  const canAgencyResolve = ticket.status !== 'resolved' && ticket.status !== 'closed'

  return (
    <Card className="flex flex-col">
      <CardHeader
        title={
          <span className="flex flex-wrap items-center gap-2">
            <span className="identifier text-ink-subtle text-[0.75rem] font-normal">
              {ticket.ticket_number}
            </span>
            <span>{ticket.subject}</span>
          </span>
        }
        description={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.75rem]">
            {isPlatformTicket(ticket) ? (
              <>
                <span className="text-ink font-medium">{ticket.organization_name}</span>
                <span>·</span>
              </>
            ) : null}
            <span>
              {t('workspace.extra.workspaceOpsDeep.openedByCreator', {
                name: ticket.creator_name,
              })}
              {ticket.creator_email ? ` (${ticket.creator_email})` : ''}
            </span>
            <span>·</span>
            <span>
              {formatDateTime(new Date(ticket.created_at), {
                locale: ticketLocale,
                timeZone,
              })}
            </span>
          </span>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {viewer === 'admin' ? (
              <div className="w-44">
                <Select
                  aria-label={t('workspace.extra.workspaceOpsDeep.ticketStatusAria')}
                  disabled={isChangingStatus}
                  value={ticket.status}
                  options={SUPPORT_STATUSES.map((option) => ({
                    value: option.value,
                    label: option.label,
                  }))}
                  onChange={(event) =>
                    void onChangeStatus(event.target.value as SupportTicketStatus)
                  }
                />
              </div>
            ) : (
              <Button
                size="sm"
                variant="secondary"
                isLoading={isChangingStatus}
                onClick={() => void onChangeStatus(canAgencyResolve ? 'resolved' : 'open')}
              >
                {canAgencyResolve
                  ? t('workspace.extra.workspaceOpsDeep.markResolvedBtn')
                  : t('workspace.extra.workspaceOpsDeep.reopenTicketBtn')}
              </Button>
            )}
            {onClose ? (
              <Button
                size="sm"
                variant="ghost"
                aria-label={t('workspace.extra.workspaceOpsDeep.closeTicketDetailsAria')}
                onClick={onClose}
              >
                <X className="size-4" aria-hidden="true" />
              </Button>
            ) : null}
          </div>
        }
      />

      <CardBody className="border-line flex flex-wrap items-center gap-2 border-b py-3">
        <Badge tone={STATUS_TONE[ticket.status]}>{statusLabel(ticket.status, viewer)}</Badge>
        <Badge tone={PRIORITY_TONE[ticket.priority]}>
          {t('workspace.extra.workspaceOpsDeep.priorityBadge', {
            priority: PRIORITY_LABEL[ticket.priority],
          })}
        </Badge>
        <Badge tone="neutral">{CATEGORY_LABEL[ticket.category]}</Badge>
      </CardBody>

      <CardBody className="space-y-3">
        {isLoading ? (
          <div className="space-y-3">
            <Skeleton className="h-20 rounded-lg" />
            <Skeleton className="h-20 rounded-lg" />
          </div>
        ) : isError ? (
          <ErrorState
            error={error}
            title={t('workspace.extra.workspaceOpsDeep.conversationLoadError')}
            onRetry={onRetry}
          />
        ) : comments.length === 0 ? (
          <p className="text-ink-subtle flex items-center gap-2 text-[0.8125rem]">
            <MessageSquare className="size-4" aria-hidden="true" />
            {t('workspace.extra.workspaceOpsDeep.noCommentsYet')}
          </p>
        ) : (
          <ol
            className="space-y-3"
            aria-label={t('workspace.extra.workspaceOpsDeep.ticketCommentsAria')}
          >
            {comments.map((comment) => {
              const isAdmin = comment.author_role === 'admin'
              return (
                <li
                  key={comment.id}
                  className={cn(
                    'rounded-lg border p-3.5',
                    isAdmin
                      ? 'border-brand-500/30 bg-brand-50/40'
                      : 'border-line bg-surface-muted/40',
                  )}
                >
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {isAdmin ? (
                        <ShieldCheck
                          className="text-brand-600 size-3.5 shrink-0"
                          aria-hidden="true"
                        />
                      ) : (
                        <UserRound
                          className="text-ink-subtle size-3.5 shrink-0"
                          aria-hidden="true"
                        />
                      )}
                      <span className="text-ink text-[0.8125rem] font-medium">
                        {comment.author_name}
                      </span>
                      <Badge tone={isAdmin ? 'brand' : 'neutral'}>
                        {isAdmin
                          ? t('workspace.extra.workspaceOpsDeep.adminRoleBadge')
                          : t('workspace.extra.workspaceOpsDeep.agencyRoleBadge')}
                      </Badge>
                    </div>
                    <time className="text-ink-subtle text-[0.75rem]">
                      {formatDateTime(new Date(comment.created_at), {
                        locale: ticketLocale,
                        timeZone,
                      })}
                    </time>
                  </div>

                  {comment.body ? (
                    <p className="text-ink text-[0.8125rem] leading-6 whitespace-pre-wrap">
                      {comment.body}
                    </p>
                  ) : null}

                  {comment.attachment_path && comment.attachment_name ? (
                    <div className="border-line bg-surface mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <FileText className="text-brand-600 size-4 shrink-0" aria-hidden="true" />
                        <span className="text-ink truncate text-[0.8125rem] font-medium">
                          {comment.attachment_name}
                        </span>
                        {comment.attachment_byte_size ? (
                          <span className="text-ink-subtle shrink-0 text-[0.75rem]">
                            {formatByteSize(comment.attachment_byte_size)}
                          </span>
                        ) : null}
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        isLoading={openingAttachmentId === comment.id}
                        trailingIcon={<ExternalLink className="size-3.5" aria-hidden="true" />}
                        onClick={() => void handleOpenAttachment(comment)}
                      >
                        {t('workspace.extra.workspaceOpsDeep.openAttachmentBtn')}
                      </Button>
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ol>
        )}
      </CardBody>

      <CardBody className="border-line border-t">
        <form onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
          <label
            htmlFor={`reply-${ticket.id}`}
            className="text-ink block text-[0.8125rem] font-medium"
          >
            {viewer === 'admin'
              ? t('workspace.extra.workspaceOpsDeep.commentReplyToAgencyLabel')
              : t('workspace.extra.workspaceOpsDeep.replyToSupportLabel')}
          </label>
          <Textarea
            id={`reply-${ticket.id}`}
            rows={3}
            maxLength={4000}
            placeholder={
              viewer === 'admin'
                ? t('workspace.extra.workspaceOpsDeep.adminReplyPlaceholder')
                : t('workspace.extra.workspaceOpsDeep.agencyReplyPlaceholder')
            }
            value={replyBody}
            onChange={(event) => {
              setReplyBody(event.target.value)
              if (replyError) setReplyError(null)
            }}
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                id={`reply-file-${ticket.id}`}
                type="file"
                accept="application/pdf,image/png,image/jpeg,image/webp"
                className="sr-only"
                onChange={(event) => {
                  const chosen = event.target.files?.[0] ?? null
                  setAttachment(chosen)
                  if (replyError) setReplyError(null)
                }}
              />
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
                  {t('workspace.extra.workspaceOpsDeep.pdfOrImage10MbHint')}
                </span>
              )}
            </div>

            <Button
              type="submit"
              variant="primary"
              size="sm"
              leadingIcon={<Send />}
              isLoading={isReplying}
            >
              {t('workspace.extra.workspaceOpsDeep.sendReplyBtn')}
            </Button>
          </div>

          {replyError ? <p className="text-critical-700 text-[0.8125rem]">{replyError}</p> : null}

          <p className="text-ink-subtle text-[0.75rem]">
            {viewer === 'agency' && (ticket.status === 'resolved' || ticket.status === 'closed')
              ? t('workspace.extra.workspaceOpsDeep.replyReopensTicketHint')
              : viewer === 'admin' && ticket.status === 'open'
                ? t('workspace.extra.workspaceOpsDeep.replyWaitingOnAgencyHint')
                : t('workspace.extra.workspaceOpsDeep.replyHistoryHint')}
          </p>
        </form>
      </CardBody>
    </Card>
  )
}
