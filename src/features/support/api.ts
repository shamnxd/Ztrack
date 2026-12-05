import { getSupabaseClient } from '@/lib/supabase/client'
import { toAppError } from '@/lib/supabase/errors'
import type {
  AgencySupportTicketRow,
  AgencySupportUnreadRow,
  PlatformSupportTicketRow,
  PlatformSupportUnreadRow,
  SupportCommentRow,
  SupportTicketCategory,
  SupportTicketPriority,
  SupportTicketStatus,
} from '@/types/database'

import {
  type UploadedSupportAttachment,
  removeSupportAttachment,
  uploadSupportAttachment,
} from './storage'

export async function fetchAgencySupportTickets(
  organizationId: string,
): Promise<AgencySupportTicketRow[]> {
  const { data, error } = await getSupabaseClient().rpc('agency_list_support_tickets', {
    p_organization_id: organizationId,
  })
  if (error) throw toAppError(error)
  return data ?? []
}

export async function fetchAgencySupportComments(
  organizationId: string,
  ticketId: string,
): Promise<SupportCommentRow[]> {
  const { data, error } = await getSupabaseClient().rpc('agency_list_support_comments', {
    p_organization_id: organizationId,
    p_ticket_id: ticketId,
  })
  if (error) throw toAppError(error)
  return data ?? []
}

export async function createSupportTicket(input: {
  organizationId: string
  subject: string
  category: SupportTicketCategory
  priority: SupportTicketPriority
  message: string
  attachment?: File | null
}): Promise<string> {
  const ticketId = crypto.randomUUID()
  let uploaded: UploadedSupportAttachment | null = null

  if (input.attachment) {
    uploaded = await uploadSupportAttachment(input.organizationId, ticketId, input.attachment)
  }

  try {
    const { data, error } = await getSupabaseClient().rpc('agency_create_support_ticket', {
      p_organization_id: input.organizationId,
      p_subject: input.subject,
      p_category: input.category,
      p_priority: input.priority,
      p_message: input.message,
      p_ticket_id: ticketId,
      p_attachment_path: uploaded?.path ?? null,
      p_attachment_name: uploaded?.name ?? null,
      p_attachment_content_type: uploaded?.contentType ?? null,
      p_attachment_byte_size: uploaded?.byteSize ?? null,
    })
    if (error) throw toAppError(error)
    if (!data) throw toAppError(new Error('The ticket could not be created.'))
    return data
  } catch (cause) {
    if (uploaded) await removeSupportAttachment(uploaded.path)
    throw cause
  }
}

export async function replyAgencySupportTicket(input: {
  organizationId: string
  ticketId: string
  body: string
  attachment?: File | null
}): Promise<string> {
  let uploaded: UploadedSupportAttachment | null = null
  if (input.attachment) {
    uploaded = await uploadSupportAttachment(input.organizationId, input.ticketId, input.attachment)
  }

  try {
    const { data, error } = await getSupabaseClient().rpc('agency_reply_support_ticket', {
      p_organization_id: input.organizationId,
      p_ticket_id: input.ticketId,
      p_body: input.body,
      p_attachment_path: uploaded?.path ?? null,
      p_attachment_name: uploaded?.name ?? null,
      p_attachment_content_type: uploaded?.contentType ?? null,
      p_attachment_byte_size: uploaded?.byteSize ?? null,
    })
    if (error) throw toAppError(error)
    if (!data) throw toAppError(new Error('The reply could not be posted.'))
    return data
  } catch (cause) {
    if (uploaded) await removeSupportAttachment(uploaded.path)
    throw cause
  }
}

export async function markAgencySupportTicketRead(
  organizationId: string,
  ticketId: string,
): Promise<void> {
  const { error } = await getSupabaseClient().rpc('agency_mark_support_ticket_read', {
    p_organization_id: organizationId,
    p_ticket_id: ticketId,
  })
  if (error) throw toAppError(error)
}

export async function fetchAgencySupportUnreadSummary(
  organizationId: string,
): Promise<AgencySupportUnreadRow> {
  const { data, error } = await getSupabaseClient().rpc('agency_support_unread_summary', {
    p_organization_id: organizationId,
  })
  if (error) throw toAppError(error)
  return (
    (data ?? [])[0] ?? {
      unread_count: 0,
      latest_reply_at: null,
      latest_ticket: null,
      latest_subject: null,
      latest_author: null,
    }
  )
}

export async function setAgencySupportTicketStatus(input: {
  organizationId: string
  ticketId: string
  status: 'open' | 'resolved'
}): Promise<void> {
  const { error } = await getSupabaseClient().rpc('agency_set_support_ticket_status', {
    p_organization_id: input.organizationId,
    p_ticket_id: input.ticketId,
    p_status: input.status,
  })
  if (error) throw toAppError(error)
}

export async function fetchPlatformSupportTickets(
  filter: { status?: SupportTicketStatus | null; limit?: number } = {},
): Promise<PlatformSupportTicketRow[]> {
  const { data, error } = await getSupabaseClient().rpc('platform_list_support_tickets', {
    p_status: filter.status ?? null,
    p_limit: filter.limit ?? 100,
  })
  if (error) throw toAppError(error)
  return data ?? []
}

export async function fetchPlatformSupportComments(ticketId: string): Promise<SupportCommentRow[]> {
  const { data, error } = await getSupabaseClient().rpc('platform_list_support_comments', {
    p_ticket_id: ticketId,
  })
  if (error) throw toAppError(error)
  return data ?? []
}

export async function replyPlatformSupportTicket(input: {
  organizationId: string
  ticketId: string
  body: string
  status?: SupportTicketStatus | null
  attachment?: File | null
}): Promise<string> {
  let uploaded: UploadedSupportAttachment | null = null
  if (input.attachment) {
    uploaded = await uploadSupportAttachment(input.organizationId, input.ticketId, input.attachment)
  }

  try {
    const { data, error } = await getSupabaseClient().rpc('platform_reply_support_ticket', {
      p_ticket_id: input.ticketId,
      p_body: input.body,
      p_status: input.status ?? null,
      p_attachment_path: uploaded?.path ?? null,
      p_attachment_name: uploaded?.name ?? null,
      p_attachment_content_type: uploaded?.contentType ?? null,
      p_attachment_byte_size: uploaded?.byteSize ?? null,
    })
    if (error) throw toAppError(error)
    if (!data) throw toAppError(new Error('The reply could not be posted.'))
    return data
  } catch (cause) {
    if (uploaded) await removeSupportAttachment(uploaded.path)
    throw cause
  }
}

export async function markPlatformSupportTicketRead(ticketId: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('platform_mark_support_ticket_read', {
    p_ticket_id: ticketId,
  })
  if (error) throw toAppError(error)
}

export async function fetchPlatformSupportUnreadSummary(): Promise<PlatformSupportUnreadRow> {
  const { data, error } = await getSupabaseClient().rpc('platform_support_unread_summary')
  if (error) throw toAppError(error)
  return (
    (data ?? [])[0] ?? {
      unread_count: 0,
      latest_reply_at: null,
      latest_ticket: null,
      latest_subject: null,
      latest_agency: null,
    }
  )
}

export async function updatePlatformSupportTicketStatus(input: {
  ticketId: string
  status: SupportTicketStatus
}): Promise<void> {
  const { error } = await getSupabaseClient().rpc('platform_update_support_ticket_status', {
    p_ticket_id: input.ticketId,
    p_status: input.status,
  })
  if (error) throw toAppError(error)
}
