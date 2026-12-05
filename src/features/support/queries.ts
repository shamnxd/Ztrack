import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import type { SupportTicketStatus } from '@/types/database'

import {
  createSupportTicket,
  fetchAgencySupportComments,
  fetchAgencySupportTickets,
  fetchAgencySupportUnreadSummary,
  fetchPlatformSupportComments,
  fetchPlatformSupportTickets,
  fetchPlatformSupportUnreadSummary,
  markAgencySupportTicketRead,
  markPlatformSupportTicketRead,
  replyAgencySupportTicket,
  replyPlatformSupportTicket,
  setAgencySupportTicketStatus,
  updatePlatformSupportTicketStatus,
} from './api'

const LIVE_POLL_INTERVAL_MS = 5_000

export const supportKeys = {
  agencyList: (organizationId: string) => ['organization', organizationId, 'support'] as const,
  agencyUnread: (organizationId: string) =>
    ['organization', organizationId, 'support', 'unread'] as const,
  agencyComments: (organizationId: string, ticketId: string) =>
    ['organization', organizationId, 'support', ticketId, 'comments'] as const,
  platformList: (status: SupportTicketStatus | null) =>
    ['platform', 'support', status ?? 'all'] as const,
  platformUnread: ['platform', 'support', 'unread'] as const,
  platformComments: (ticketId: string) => ['platform', 'support', ticketId, 'comments'] as const,
}

export function useAgencySupportTickets(organizationId: string) {
  return useQuery({
    queryKey: supportKeys.agencyList(organizationId),
    queryFn: () => fetchAgencySupportTickets(organizationId),
    refetchInterval: LIVE_POLL_INTERVAL_MS,
  })
}

export function useAgencySupportUnreadSummary(organizationId: string | null, enabled = true) {
  return useQuery({
    queryKey: supportKeys.agencyUnread(organizationId ?? 'none'),
    queryFn: () => fetchAgencySupportUnreadSummary(organizationId!),
    enabled: Boolean(organizationId) && enabled,
    refetchInterval: LIVE_POLL_INTERVAL_MS,
  })
}

export function useAgencySupportComments(organizationId: string, ticketId: string | null) {
  return useQuery({
    queryKey: supportKeys.agencyComments(organizationId, ticketId ?? 'none'),
    queryFn: () => fetchAgencySupportComments(organizationId, ticketId!),
    enabled: ticketId !== null,
    refetchInterval: ticketId !== null ? LIVE_POLL_INTERVAL_MS : false,
  })
}

export function useCreateSupportTicket(organizationId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: createSupportTicket,
    onSuccess: () => client.invalidateQueries({ queryKey: supportKeys.agencyList(organizationId) }),
  })
}

export function useReplyAgencySupportTicket(organizationId: string, ticketId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: { body: string; attachment?: File | null }) =>
      replyAgencySupportTicket({ organizationId, ticketId, ...input }),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: supportKeys.agencyList(organizationId) }),
        client.invalidateQueries({ queryKey: supportKeys.agencyUnread(organizationId) }),
        client.invalidateQueries({
          queryKey: supportKeys.agencyComments(organizationId, ticketId),
        }),
      ])
    },
  })
}

export function useMarkAgencySupportTicketRead(organizationId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (ticketId: string) => markAgencySupportTicketRead(organizationId, ticketId),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: supportKeys.agencyList(organizationId) }),
        client.invalidateQueries({ queryKey: supportKeys.agencyUnread(organizationId) }),
      ])
    },
  })
}

export function useSetAgencySupportTicketStatus(organizationId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: { ticketId: string; status: 'open' | 'resolved' }) =>
      setAgencySupportTicketStatus({ organizationId, ...input }),
    onSuccess: (_data, variables) =>
      Promise.all([
        client.invalidateQueries({ queryKey: supportKeys.agencyList(organizationId) }),
        client.invalidateQueries({
          queryKey: supportKeys.agencyComments(organizationId, variables.ticketId),
        }),
      ]),
  })
}

export function usePlatformSupportTickets(status: SupportTicketStatus | null = null) {
  return useQuery({
    queryKey: supportKeys.platformList(status),
    queryFn: () => fetchPlatformSupportTickets({ status, limit: 150 }),
    refetchInterval: LIVE_POLL_INTERVAL_MS,
  })
}

export function usePlatformSupportUnreadSummary() {
  return useQuery({
    queryKey: supportKeys.platformUnread,
    queryFn: fetchPlatformSupportUnreadSummary,
    refetchInterval: LIVE_POLL_INTERVAL_MS,
  })
}

export function usePlatformSupportComments(ticketId: string | null) {
  return useQuery({
    queryKey: supportKeys.platformComments(ticketId ?? 'none'),
    queryFn: () => fetchPlatformSupportComments(ticketId!),
    enabled: ticketId !== null,
    refetchInterval: ticketId !== null ? LIVE_POLL_INTERVAL_MS : false,
  })
}

export function useReplyPlatformSupportTicket(organizationId: string, ticketId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: {
      body: string
      status?: SupportTicketStatus | null
      attachment?: File | null
    }) => replyPlatformSupportTicket({ organizationId, ticketId, ...input }),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['platform', 'support'] }),
        client.invalidateQueries({ queryKey: supportKeys.platformComments(ticketId) }),
      ])
    },
  })
}

export function useMarkPlatformSupportTicketRead() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (ticketId: string) => markPlatformSupportTicketRead(ticketId),
    onSuccess: () => client.invalidateQueries({ queryKey: ['platform', 'support'] }),
  })
}

export function useUpdatePlatformSupportTicketStatus() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: updatePlatformSupportTicketStatus,
    onSuccess: () => client.invalidateQueries({ queryKey: ['platform', 'support'] }),
  })
}
