import * as Dialog from '@radix-ui/react-dialog'
import { Bell, CalendarCheck, CheckCheck, CreditCard, LifeBuoy, X } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import { Badge, Button, EmptyState, Skeleton } from '@/components/ui'
import { PAYMENT_STATUS_LABEL, paymentTone } from '@/features/subscription/domain'
import { formatDateTime } from '@/lib/datetime/format'
import { formatMoney } from '@/lib/money/money'
import { cn } from '@/lib/utils/cn'

import { useAdminNotifications } from '../admin-notifications'

export interface AdminNotificationBellProps {
  className?: string
}

/**
 * Admin notification bell surfacing new inbound demo requests and agency
 * subscription payments requiring review.
 */
export function AdminNotificationBell({ className }: AdminNotificationBellProps) {
  const [isOpen, setIsOpen] = useState(false)
  const navigate = useNavigate()

  const {
    demoRequests,
    payments,
    supportTickets,
    demoCount,
    paymentCount,
    supportCount,
    totalCount,
    isLoading,
    isError,
    acknowledgePayment,
    acknowledgeAllPayments,
    refetch,
  } = useAdminNotifications()

  const badge = totalCount > 99 ? '99+' : String(totalCount)
  const label =
    totalCount === 0
      ? 'Admin notifications'
      : `Admin notifications, ${totalCount} unread item${totalCount === 1 ? '' : 's'}`

  return (
    <Dialog.Root open={isOpen} onOpenChange={setIsOpen}>
      <Dialog.Trigger asChild>
        <button
          type="button"
          aria-label={label}
          className={cn(
            'text-ink-muted hover:bg-surface-inset hover:text-ink relative flex size-8 shrink-0',
            'items-center justify-center rounded-md transition-colors outline-none',
            'focus-visible:ring-brand-500 focus-visible:ring-2',
            className,
          )}
        >
          <Bell className="size-4" aria-hidden="true" />
          {totalCount > 0 ? (
            <span
              aria-hidden="true"
              className="bg-critical-600 absolute -end-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[0.625rem] leading-none font-semibold text-white"
            >
              {badge}
            </span>
          ) : null}
        </button>
      </Dialog.Trigger>

      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/30 backdrop-blur-sm" />
        <Dialog.Content
          className="bg-surface border-line shadow-overlay fixed inset-y-0 end-0 z-50 flex w-full flex-col border-s outline-none sm:max-w-[26rem]"
          aria-label="Admin notifications"
        >
          <div className="border-line flex shrink-0 items-center justify-between gap-3 border-b px-4 py-3">
            <div className="min-w-0">
              <Dialog.Title className="text-[0.9375rem] leading-5 font-semibold">
                Notifications
              </Dialog.Title>
              <Dialog.Description className="text-ink-subtle truncate text-[0.75rem]">
                Support tickets, demo requests &amp; payments
              </Dialog.Description>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {paymentCount > 0 ? (
                <Button variant="ghost" size="sm" onClick={acknowledgeAllPayments}>
                  <CheckCheck className="size-3.5" aria-hidden="true" />
                  Clear payments
                </Button>
              ) : null}
              <Dialog.Close
                className="text-ink-subtle hover:bg-surface-inset hover:text-ink rounded-md p-1.5 transition-colors"
                aria-label="Close notifications"
              >
                <X className="size-4" aria-hidden="true" />
              </Dialog.Close>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {isLoading ? (
              <div className="space-y-3 p-4">
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            ) : isError ? (
              <div className="p-4">
                <ErrorState
                  error={new Error('Could not load notifications')}
                  onRetry={() => void refetch()}
                />
              </div>
            ) : totalCount === 0 ? (
              <div className="p-6">
                <EmptyState
                  size="sm"
                  title="All caught up"
                  description="New support tickets, demo requests, and agency payments requiring attention appear here."
                />
              </div>
            ) : (
              <div className="divide-line divide-y">
                {supportCount > 0 ? (
                  <section aria-label="Support tickets">
                    <div className="bg-surface-muted/70 border-line flex items-center justify-between border-b px-4 py-2">
                      <span className="eyebrow">Support tickets ({supportCount})</span>
                      <Link
                        to={paths.adminSupport}
                        onClick={() => setIsOpen(false)}
                        className="text-brand-700 text-[0.75rem] font-medium hover:underline"
                      >
                        Open inbox
                      </Link>
                    </div>
                    <ul className="divide-line divide-y">
                      {supportTickets.map((ticket) => (
                        <li key={ticket.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setIsOpen(false)
                              void navigate(paths.adminSupport)
                            }}
                            className="hover:bg-surface-muted/60 flex w-full items-start gap-3 px-4 py-3 text-start transition-colors"
                          >
                            <span className="bg-critical-50 text-critical-700 mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md">
                              <LifeBuoy className="size-3.5" aria-hidden="true" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <p className="text-ink truncate text-[0.8125rem] font-medium">
                                  {ticket.organization_name}
                                </p>
                                <Badge tone="critical">{ticket.ticket_number}</Badge>
                              </div>
                              <p className="text-ink-muted truncate text-[0.75rem]">
                                {ticket.subject}
                              </p>
                              <p className="text-ink-subtle mt-0.5 truncate text-[0.6875rem]">
                                {ticket.creator_name} ·{' '}
                                {formatDateTime(new Date(ticket.last_reply_at), {
                                  locale: 'en',
                                  timeZone: 'UTC',
                                })}
                              </p>
                            </div>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}

                {demoCount > 0 ? (
                  <section aria-label="Demo requests">
                    <div className="bg-surface-muted/70 border-line flex items-center justify-between border-b px-4 py-2">
                      <span className="eyebrow">Demo requests ({demoCount})</span>
                      <Link
                        to={paths.adminDemos}
                        onClick={() => setIsOpen(false)}
                        className="text-brand-700 text-[0.75rem] font-medium hover:underline"
                      >
                        Review all
                      </Link>
                    </div>
                    <ul className="divide-line divide-y">
                      {demoRequests.map((demo) => (
                        <li key={demo.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setIsOpen(false)
                              void navigate(paths.adminDemos)
                            }}
                            className="hover:bg-surface-muted/60 flex w-full items-start gap-3 px-4 py-3 text-start transition-colors"
                          >
                            <span className="bg-brand-50 text-brand-700 mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md">
                              <CalendarCheck className="size-3.5" aria-hidden="true" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <p className="text-ink truncate text-[0.8125rem] font-medium">
                                  {demo.full_name}
                                </p>
                                <Badge tone="info">New demo</Badge>
                              </div>
                              <p className="text-ink-muted truncate text-[0.75rem]">
                                {demo.company_name} · {demo.fleet_size} vehicles
                              </p>
                              <p className="text-ink-subtle mt-0.5 truncate text-[0.6875rem]">
                                {demo.phone} ·{' '}
                                {formatDateTime(new Date(demo.created_at), {
                                  locale: 'en',
                                  timeZone: 'UTC',
                                })}
                              </p>
                            </div>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}

                {paymentCount > 0 ? (
                  <section aria-label="Payments">
                    <div className="bg-surface-muted/70 border-line flex items-center justify-between border-b px-4 py-2">
                      <span className="eyebrow">User payments ({paymentCount})</span>
                      <Link
                        to={paths.adminPayments}
                        onClick={() => setIsOpen(false)}
                        className="text-brand-700 text-[0.75rem] font-medium hover:underline"
                      >
                        View payments
                      </Link>
                    </div>
                    <ul className="divide-line divide-y">
                      {payments.map((payment) => (
                        <li key={payment.id}>
                          <button
                            type="button"
                            onClick={() => {
                              acknowledgePayment(payment.id)
                              setIsOpen(false)
                              void navigate(paths.adminPayments)
                            }}
                            className="hover:bg-surface-muted/60 flex w-full items-start gap-3 px-4 py-3 text-start transition-colors"
                          >
                            <span className="bg-surface-inset text-ink-muted mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md">
                              <CreditCard className="size-3.5" aria-hidden="true" />
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <p className="text-ink truncate text-[0.8125rem] font-medium">
                                  {payment.organization_name}
                                </p>
                                <Badge tone={paymentTone(payment.status)}>
                                  {PAYMENT_STATUS_LABEL[payment.status]}
                                </Badge>
                              </div>
                              <p className="text-ink-muted truncate text-[0.75rem] tabular-nums">
                                {formatMoney(payment.amount_minor, payment.currency, {
                                  locale: 'en',
                                })}
                                {payment.plan_name ? ` · ${payment.plan_name}` : ''}
                              </p>
                              <p className="text-ink-subtle mt-0.5 truncate text-[0.6875rem]">
                                {formatDateTime(new Date(payment.paid_at ?? payment.created_at), {
                                  locale: 'en',
                                  timeZone: 'UTC',
                                })}
                              </p>
                            </div>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}
              </div>
            )}
          </div>

          <div className="border-line bg-surface-muted flex shrink-0 items-center justify-around border-t px-4 py-2.5 text-[0.8125rem] font-medium">
            <Link
              to={paths.adminSupport}
              onClick={() => setIsOpen(false)}
              className="text-brand-700 hover:underline"
            >
              Support
            </Link>
            <span className="text-line-strong" aria-hidden="true">
              ·
            </span>
            <Link
              to={paths.adminDemos}
              onClick={() => setIsOpen(false)}
              className="text-brand-700 hover:underline"
            >
              Demo requests
            </Link>
            <span className="text-line-strong" aria-hidden="true">
              ·
            </span>
            <Link
              to={paths.adminPayments}
              onClick={() => setIsOpen(false)}
              className="text-brand-700 hover:underline"
            >
              Payments
            </Link>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
