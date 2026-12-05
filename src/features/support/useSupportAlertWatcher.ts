import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'

import { useToast } from '@/components/ui'

import {
  supportKeys,
  useAgencySupportUnreadSummary,
  usePlatformSupportUnreadSummary,
} from './queries'

/**
 * Polls unread support messages for the active agency, pops an instant toast
 * whenever a new admin reply arrives, and returns the unread count for the
 * sidebar indicator.
 */
export function useAgencySupportAlert(organizationId: string | null, enabled = true): number {
  const toast = useToast()
  const queryClient = useQueryClient()
  const summaryQuery = useAgencySupportUnreadSummary(organizationId, enabled)

  const summary = summaryQuery.data
  const count = summary?.unread_count ?? 0
  const latestAt = summary?.latest_reply_at ?? null
  const seenKeyRef = useRef<string | null>(null)
  const initializedRef = useRef(false)

  useEffect(() => {
    seenKeyRef.current = null
    initializedRef.current = false
  }, [organizationId])

  useEffect(() => {
    if (!organizationId || !summary) return
    const key = latestAt ? `${count}:${latestAt}` : `0`

    if (!initializedRef.current) {
      initializedRef.current = true
      seenKeyRef.current = key
      return
    }

    if (count > 0 && latestAt && key !== seenKeyRef.current) {
      seenKeyRef.current = key
      const author = summary.latest_author || 'Admin'
      const ticketPrefix = summary.latest_ticket ? `${summary.latest_ticket}: ` : ''
      toast.toast({
        tone: 'info',
        title: `New reply from ${author}`,
        description: `${ticketPrefix}${summary.latest_subject ?? 'Open Help & support to reply.'}`,
      })
      void queryClient.invalidateQueries({ queryKey: supportKeys.agencyList(organizationId) })
    } else if (count === 0) {
      seenKeyRef.current = key
    }
  }, [organizationId, summary, count, latestAt, toast, queryClient])

  return count
}

/**
 * Polls unread agency tickets/replies for the platform admin, pops an instant
 * toast when a new message arrives, and returns the unread count for the
 * admin sidebar indicator.
 */
export function usePlatformSupportAlert(): number {
  const toast = useToast()
  const queryClient = useQueryClient()
  const summaryQuery = usePlatformSupportUnreadSummary()

  const summary = summaryQuery.data
  const count = summary?.unread_count ?? 0
  const latestAt = summary?.latest_reply_at ?? null
  const seenKeyRef = useRef<string | null>(null)
  const initializedRef = useRef(false)

  useEffect(() => {
    if (!summary) return
    const key = latestAt ? `${count}:${latestAt}` : `0`

    if (!initializedRef.current) {
      initializedRef.current = true
      seenKeyRef.current = key
      return
    }

    if (count > 0 && latestAt && key !== seenKeyRef.current) {
      seenKeyRef.current = key
      const agency = summary.latest_agency || 'An agency'
      const ticketPrefix = summary.latest_ticket ? `${summary.latest_ticket}: ` : ''
      toast.toast({
        tone: 'info',
        title: `New support message from ${agency}`,
        description: `${ticketPrefix}${summary.latest_subject ?? 'Open Help & support to respond.'}`,
      })
      void queryClient.invalidateQueries({ queryKey: ['platform', 'support'] })
    } else if (count === 0) {
      seenKeyRef.current = key
    }
  }, [summary, count, latestAt, toast, queryClient])

  return count
}
