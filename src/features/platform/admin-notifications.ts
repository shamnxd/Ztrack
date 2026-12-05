import { useCallback, useMemo, useSyncExternalStore } from 'react'

import { useAuth } from '@/features/auth/auth-context'
import { usePlatformSupportTickets } from '@/features/support/queries'
import type {
  PlatformDemoRequestRow,
  PlatformPaymentRow,
  PlatformSupportTicketRow,
} from '@/types/database'

import { usePlatformDemoRequests, usePlatformPayments } from './queries'

const STORAGE_PREFIX = 'ztrack.admin.payments.ack.'
const DEFAULT_LOOKBACK_MS = 7 * 24 * 60 * 60 * 1000

const listeners = new Set<() => void>()

function emitChange() {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key?.startsWith(STORAGE_PREFIX)) listener()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

interface PaymentAckState {
  seenAt: number | null
  dismissedIds: string[]
}

function parseAckState(raw: string): PaymentAckState {
  if (!raw) return { seenAt: null, dismissedIds: [] }
  try {
    const parsed = JSON.parse(raw) as Partial<PaymentAckState>
    return {
      seenAt: typeof parsed.seenAt === 'number' ? parsed.seenAt : null,
      dismissedIds: Array.isArray(parsed.dismissedIds)
        ? parsed.dismissedIds.filter((id): id is string => typeof id === 'string')
        : [],
    }
  } catch {
    return { seenAt: null, dismissedIds: [] }
  }
}

function readAckState(userId: string | null): PaymentAckState {
  if (!userId) return { seenAt: null, dismissedIds: [] }
  try {
    return parseAckState(window.localStorage.getItem(`${STORAGE_PREFIX}${userId}`) ?? '')
  } catch {
    return { seenAt: null, dismissedIds: [] }
  }
}

function writeAckState(userId: string | null, next: PaymentAckState): void {
  if (!userId) return
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${userId}`, JSON.stringify(next))
  } catch {
    // Ignore storage quota failures cleanly.
  }
  emitChange()
}

function usePaymentAckRaw(userId: string | null): string {
  const getSnapshot = useCallback(() => {
    if (!userId) return ''
    try {
      return window.localStorage.getItem(`${STORAGE_PREFIX}${userId}`) ?? ''
    } catch {
      return ''
    }
  }, [userId])

  return useSyncExternalStore(subscribe, getSnapshot, () => '')
}

function paymentTimestamp(payment: PlatformPaymentRow): number {
  const ts = Date.parse(payment.paid_at ?? payment.created_at)
  return Number.isFinite(ts) ? ts : 0
}

export function paymentNeedsAdminAttention(
  payment: PlatformPaymentRow,
  ack: PaymentAckState,
  nowMs: number,
): boolean {
  if (ack.dismissedIds.includes(payment.id)) return false
  const isAttentionStatus =
    payment.status === 'failed' || payment.status === 'authorized' || payment.status === 'created'
  if (isAttentionStatus) return true

  const cutoff = ack.seenAt ?? nowMs - DEFAULT_LOOKBACK_MS
  return paymentTimestamp(payment) > cutoff
}

export interface AdminNotificationsResult {
  demoRequests: PlatformDemoRequestRow[]
  payments: PlatformPaymentRow[]
  supportTickets: PlatformSupportTicketRow[]
  demoCount: number
  paymentCount: number
  supportCount: number
  totalCount: number
  isLoading: boolean
  isError: boolean
  acknowledgePayment: (paymentId: string) => void
  acknowledgeAllPayments: () => void
  refetch: () => Promise<void>
}

export function useAdminNotifications(): AdminNotificationsResult {
  const { user } = useAuth()
  const userId = user?.id ?? null

  const ackRaw = usePaymentAckRaw(userId)
  const ack = useMemo<PaymentAckState>(() => parseAckState(ackRaw), [ackRaw])

  const demosQuery = usePlatformDemoRequests({ status: 'new', limit: 50 })
  const paymentsQuery = usePlatformPayments({ limit: 50 })
  const supportQuery = usePlatformSupportTickets()

  const demoRequests = useMemo(() => demosQuery.data ?? [], [demosQuery.data])
  const allPayments = useMemo(() => paymentsQuery.data ?? [], [paymentsQuery.data])
  const supportTickets = useMemo(
    () => (supportQuery.data ?? []).filter((ticket) => ticket.has_unread),
    [supportQuery.data],
  )

  const payments = useMemo(() => {
    const latestTimestamp = allPayments.reduce(
      (max, item) => Math.max(max, paymentTimestamp(item)),
      0,
    )
    const nowRef = Math.max(latestTimestamp, 0)
    return allPayments.filter((payment) => paymentNeedsAdminAttention(payment, ack, nowRef))
  }, [allPayments, ack])

  const acknowledgePayment = useCallback(
    (paymentId: string) => {
      const current = readAckState(userId)
      if (current.dismissedIds.includes(paymentId)) return
      writeAckState(userId, {
        ...current,
        dismissedIds: [...current.dismissedIds, paymentId].slice(-200),
      })
    },
    [userId],
  )

  const acknowledgeAllPayments = useCallback(() => {
    const newest = allPayments.reduce((max, item) => Math.max(max, paymentTimestamp(item)), 0)
    const ids = allPayments.map((item) => item.id).slice(-200)
    writeAckState(userId, {
      seenAt: newest > 0 ? newest : Date.now(),
      dismissedIds: ids,
    })
  }, [allPayments, userId])

  const refetch = useCallback(async () => {
    await Promise.all([demosQuery.refetch(), paymentsQuery.refetch(), supportQuery.refetch()])
  }, [demosQuery, paymentsQuery, supportQuery])

  return {
    demoRequests,
    payments,
    supportTickets,
    demoCount: demoRequests.length,
    paymentCount: payments.length,
    supportCount: supportTickets.length,
    totalCount: demoRequests.length + payments.length + supportTickets.length,
    isLoading: demosQuery.isLoading || paymentsQuery.isLoading || supportQuery.isLoading,
    isError: demosQuery.isError || paymentsQuery.isError || supportQuery.isError,
    acknowledgePayment,
    acknowledgeAllPayments,
    refetch,
  }
}
