import { BellOff, ChevronLeft } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import { Button, Card, CardBody, CardHeader, PageHeader, Skeleton } from '@/components/ui'
import { useEmailVerificationStatus } from '@/features/auth/verification-queries'
import {
  EmailVerificationNotificationItem,
  VerifyEmailDialog,
} from '@/features/notifications/components/EmailVerificationNotice'
import { NotificationIcon } from '@/features/notifications/components/NotificationIcon'
import { NotificationList } from '@/features/notifications/components/NotificationList'
import { describe, isDismissable } from '@/features/notifications/domain'
import {
  NOTIFICATIONS_PAGE_SIZE,
  useDismissNotification,
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotifications,
  useSnoozeNotification,
  useUnreadCount,
} from '@/features/notifications/queries'
import { useOrganization } from '@/features/workspace/workspace-context'
import { formatDate, formatDateTime, parseIsoDate } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatMoney } from '@/lib/money/money'
import { cn } from '@/lib/utils/cn'
import { useIsMobileV2 } from '@/lib/utils/use-is-desktop'
import type { NotificationRow, NotificationScope } from '@/types/database'

/**
 * The full inbox.
 *
 * Three views and a page control, which is the whole of it. Notifications are
 * not a database to browse: there is no search, no faceting and no date range,
 * because an inbox that needs a query builder is an inbox nobody is reading.
 *
 * "All" includes what has been dismissed, so putting something away is
 * recoverable rather than final. Nothing is retained here for its own sake —
 * conditions are derived, so history is whatever is still true plus the events
 * that actually happened.
 */

export function NotificationsPage() {
  const { t, locale: activeLocale } = useAppTranslation()
  const isMobileV2 = useIsMobileV2()
  const organization = useOrganization()
  const locale = activeLocale || organization.locale
  const [scope, setScope] = useState<NotificationScope>('active')
  const [page, setPage] = useState(0)
  const [verifyDialogOpen, setVerifyDialogOpen] = useState(false)

  const feed = useNotifications(scope, page)
  const unread = useUnreadCount()
  const emailVerification = useEmailVerificationStatus()
  const markRead = useMarkNotificationRead()
  const markAllRead = useMarkAllNotificationsRead()
  const dismiss = useDismissNotification()
  const snooze = useSnoozeNotification()

  const showEmailNotice =
    emailVerification.needsVerification &&
    (scope === 'active' || scope === 'unread' || scope === 'attention')

  const tabs: ReadonlyArray<{ scope: NotificationScope; label: string; empty: [string, string] }> =
    [
      {
        scope: 'active',
        label: t('workspace.extra.calendarOverview.notifTabAll'),
        empty: [
          t('workspace.extra.calendarOverview.notifNothingNeedsAttention'),
          t('workspace.extra.calendarOverview.notifEmptyDesc'),
        ],
      },
      {
        scope: 'unread',
        label: t('workspace.extra.calendarOverview.notifTabUnread'),
        empty: [
          t('workspace.extra.calendarOverview.notifTabUnreadEmptyTitle'),
          t('workspace.extra.calendarOverview.notifTabUnreadEmptyDesc'),
        ],
      },
      {
        scope: 'attention',
        label: t('workspace.extra.calendarOverview.notifTabAttention'),
        empty: [
          t('workspace.extra.calendarOverview.notifTabAttentionEmptyTitle'),
          t('workspace.extra.calendarOverview.notifTabAttentionEmptyDesc'),
        ],
      },
      {
        scope: 'all',
        label: t('workspace.extra.calendarOverview.notifTabHistory'),
        empty: [
          t('workspace.extra.calendarOverview.notifTabHistoryEmptyTitle'),
          t('workspace.extra.calendarOverview.notifTabHistoryEmptyDesc'),
        ],
      },
    ]

  const rows = useMemo(() => feed.data ?? [], [feed.data])
  const total = (rows[0]?.total_count ?? 0) + (showEmailNotice ? 1 : 0)
  const tab = tabs.find((entry) => entry.scope === scope) ?? tabs[0]!
  const count = unread.data ?? 0
  const timeZone = organization.time_zone

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), [])
  const groupedMobile = useMemo(() => {
    const todayRows: NotificationRow[] = []
    const earlierRows: NotificationRow[] = []
    for (const item of rows) {
      const dateStr = (item.occurred_at ?? item.due_on ?? '').slice(0, 10)
      if (dateStr === todayIso) todayRows.push(item)
      else earlierRows.push(item)
    }
    return { todayRows, earlierRows }
  }, [rows, todayIso])

  const busy =
    (markRead.isPending && markRead.variables) ||
    (dismiss.isPending && dismiss.variables) ||
    (snooze.isPending && snooze.variables?.fingerprint) ||
    null

  const renderMobileGroup = (groupTitle: string, groupRows: readonly NotificationRow[]) => {
    if (groupRows.length === 0) return null
    return (
      <section className="space-y-2">
        <p className="text-ink-subtle px-1 text-[12px] font-semibold tracking-wider uppercase">
          {groupTitle}
        </p>
        <div className="mobile-v2-card divide-line divide-y overflow-hidden">
          {groupRows.map((notification) => {
            const copy = describe(notification)
            const isUnread = notification.read_at === null
            const amount =
              notification.amount_minor !== null && notification.currency
                ? formatMoney(notification.amount_minor, notification.currency, { locale })
                : null
            const whenLabel = notification.due_on
              ? formatDate(
                  parseIsoDate(notification.due_on, timeZone) ?? new Date(notification.due_on),
                  {
                    locale,
                    timeZone,
                  },
                )
              : notification.occurred_at
                ? formatDateTime(new Date(notification.occurred_at), { locale, timeZone })
                : null
            const isBusy = busy === notification.fingerprint

            return (
              <div key={notification.fingerprint} className="flex items-start gap-3 px-4 py-3.5">
                <NotificationIcon
                  kind={notification.kind}
                  severity={notification.severity}
                  currency={notification.currency}
                  locale={locale}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <Link
                      to={notification.action_path ?? '#'}
                      onClick={() => {
                        if (isUnread) markRead.mutate(notification.fingerprint)
                      }}
                      className="text-ink min-w-0 flex-1 truncate text-[15.5px] font-semibold"
                    >
                      {copy.title}
                    </Link>
                    {whenLabel ? (
                      <span className="text-ink-subtle shrink-0 text-[12px]">{whenLabel}</span>
                    ) : null}
                    {isUnread ? (
                      <span
                        aria-hidden="true"
                        className="bg-brand-600 size-2 shrink-0 rounded-full"
                      />
                    ) : null}
                  </div>
                  {copy.detail ? (
                    <p className="text-ink-muted mt-0.5 text-[13.5px] leading-snug">
                      {copy.detail}
                    </p>
                  ) : null}
                  {amount ? (
                    <p className="text-ink mt-1 text-[13px] font-semibold tabular-nums">{amount}</p>
                  ) : null}

                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    {notification.action_path ? (
                      <Link
                        to={notification.action_path}
                        onClick={() => {
                          if (isUnread) markRead.mutate(notification.fingerprint)
                        }}
                        className="bg-brand-50 text-brand-700 inline-flex h-8 items-center rounded-[10px] px-3 text-[13px] font-semibold"
                      >
                        {t('common.open', { defaultValue: 'Open' })}
                      </Link>
                    ) : null}
                    {isUnread ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => markRead.mutate(notification.fingerprint)}
                        className="bg-surface-inset text-ink-muted inline-flex h-8 items-center rounded-[10px] px-3 text-[13px] font-medium disabled:opacity-50"
                      >
                        Mark read
                      </button>
                    ) : null}
                    {isDismissable(notification) && notification.dismissed_at === null ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => dismiss.mutate(notification.fingerprint)}
                        className="bg-surface-inset text-ink-muted inline-flex h-8 items-center rounded-[10px] px-3 text-[13px] font-medium disabled:opacity-50"
                      >
                        {t('workspace.extra.calendarOverview.notifDismiss')}
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </section>
    )
  }

  return (
    <>
      {isMobileV2 ? (
        <div className="space-y-4 pb-4">
          <div className="flex h-11 items-center justify-between">
            <Link
              to={paths.overview}
              className="text-brand-600 -ms-1.5 inline-flex items-center gap-0.5 text-[16px] font-medium"
            >
              <ChevronLeft className="size-5 rtl:rotate-180" aria-hidden="true" />
              <span>{t('nav.mobile.home')}</span>
            </Link>
            {count > 0 ? (
              <button
                type="button"
                disabled={markAllRead.isPending}
                onClick={() => markAllRead.mutate()}
                className="text-brand-600 text-[15px] font-medium disabled:opacity-50"
              >
                {t('workspace.extra.calendarOverview.notifMarkAllRead')}
              </button>
            ) : null}
          </div>

          <h1 className="text-ink px-0.5 text-[32px] font-bold tracking-[-0.025em] leading-[1.15]">
            {t('workspace.pages.notificationsTitle')}
          </h1>

          <div
            role="tablist"
            aria-label={t('workspace.extra.calendarOverview.notifViewAria')}
            className="bg-surface-inset grid grid-cols-3 gap-0.5 rounded-[11px] p-0.5"
          >
            {[
              { id: 'active' as const, label: t('workspace.extra.calendarOverview.notifTabAll') },
              {
                id: 'attention' as const,
                label:
                  count > 0
                    ? `${t('workspace.extra.calendarOverview.notifTabAttention')} · ${count}`
                    : t('workspace.extra.calendarOverview.notifTabAttention'),
              },
              { id: 'all' as const, label: t('workspace.extra.calendarOverview.notifTabHistory') },
            ].map((entry) => {
              const active = scope === entry.id || (entry.id === 'active' && scope === 'unread')
              return (
                <button
                  key={entry.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setScope(entry.id)
                    setPage(0)
                  }}
                  className={cn(
                    'truncate rounded-[9px] px-2 py-1.5 text-[13px] transition-all',
                    active
                      ? 'bg-surface text-ink shadow-raised font-semibold'
                      : 'text-ink-muted font-medium',
                  )}
                >
                  {entry.label}
                </button>
              )
            })}
          </div>

          {showEmailNotice && page === 0 ? (
            <div className="mobile-v2-card overflow-hidden">
              <ul className="list-none">
                <EmailVerificationNotificationItem
                  email={emailVerification.email}
                  onVerifyClick={() => setVerifyDialogOpen(true)}
                />
              </ul>
            </div>
          ) : null}

          {feed.isError ? (
            <div className="mobile-v2-card overflow-hidden">
              <ErrorState
                error={feed.error}
                title={t('workspace.extra.calendarOverview.notifLoadError')}
                onRetry={() => void feed.refetch()}
              />
            </div>
          ) : feed.isPending ? (
            <div className="space-y-3">
              {Array.from({ length: 4 }).map((_, index) => (
                <Skeleton key={index} className="h-20 w-full rounded-[18px]" />
              ))}
            </div>
          ) : rows.length === 0 && !showEmailNotice ? (
            <div className="mobile-v2-card px-6 py-12 text-center">
              <div className="bg-surface-inset text-ink-subtle mx-auto mb-3.5 flex size-14 items-center justify-center rounded-full">
                <BellOff className="size-6" aria-hidden="true" />
              </div>
              <p className="text-ink text-[18px] font-bold">
                {tab.empty[0] || "You're all caught up"}
              </p>
              <p className="text-ink-muted mx-auto mt-1.5 max-w-[260px] text-[14px] leading-relaxed">
                {tab.empty[1]}
              </p>
              <Link
                to={paths.settings}
                className="bg-brand-50 text-brand-700 mt-5 inline-flex h-10 items-center rounded-[12px] px-4 text-[14px] font-semibold"
              >
                Notification settings
              </Link>
            </div>
          ) : (
            <div className="space-y-4">
              {renderMobileGroup(t('workspace.overview.today'), groupedMobile.todayRows)}
              {renderMobileGroup('Earlier', groupedMobile.earlierRows)}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          <PageHeader
            title={t('workspace.pages.notificationsTitle')}
            description={t('workspace.pages.notificationsDesc')}
            actions={
              count > 0 ? (
                <Button
                  variant="secondary"
                  onClick={() => markAllRead.mutate()}
                  isLoading={markAllRead.isPending}
                >
                  {t('workspace.extra.calendarOverview.notifMarkAllRead')}
                </Button>
              ) : undefined
            }
          />

          <Card>
            <CardHeader
              title={tab.label}
              description={
                feed.isPending || feed.isError
                  ? undefined
                  : t('workspace.extra.calendarOverview.notifItemsCount', {
                      count: total,
                      unit: total === 1 ? 'item' : 'items',
                    })
              }
              actions={
                <div
                  role="tablist"
                  aria-label={t('workspace.extra.calendarOverview.notifViewAria')}
                  className="border-line flex flex-wrap gap-0.5 rounded-md border p-0.5"
                >
                  {tabs.map((entry) => (
                    <button
                      key={entry.scope}
                      type="button"
                      role="tab"
                      aria-selected={entry.scope === scope}
                      onClick={() => {
                        setScope(entry.scope)
                        setPage(0)
                      }}
                      className={cn(
                        'rounded-[5px] px-2.5 py-1 text-[0.8125rem] transition-colors outline-none',
                        'focus-visible:ring-brand-500 focus-visible:ring-2',
                        entry.scope === scope
                          ? 'bg-surface-inset text-ink font-medium'
                          : 'text-ink-muted hover:text-ink',
                      )}
                    >
                      {entry.label}
                    </button>
                  ))}
                </div>
              }
            />
            <CardBody className="p-0">
              <NotificationList
                notifications={rows}
                isLoading={feed.isPending}
                error={feed.error}
                onRetry={() => void feed.refetch()}
                locale={locale}
                timeZone={organization.time_zone}
                emptyTitle={tab.empty[0]}
                emptyDescription={tab.empty[1]}
                busyFingerprint={typeof busy === 'string' ? busy : null}
                leadingNotice={
                  showEmailNotice && page === 0 ? (
                    <EmailVerificationNotificationItem
                      email={emailVerification.email}
                      onVerifyClick={() => setVerifyDialogOpen(true)}
                    />
                  ) : undefined
                }
                onMarkRead={(fingerprint) => markRead.mutate(fingerprint)}
                onDismiss={(fingerprint) => dismiss.mutate(fingerprint)}
                onSnooze={(fingerprint, until) => snooze.mutate({ fingerprint, until })}
              />

              {total > NOTIFICATIONS_PAGE_SIZE ? (
                <div className="border-line flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3">
                  <p className="text-ink-subtle text-[0.75rem]">
                    {t('workspace.extra.calendarOverview.notifRangeOfTotal', {
                      start: page * NOTIFICATIONS_PAGE_SIZE + 1,
                      end: Math.min((page + 1) * NOTIFICATIONS_PAGE_SIZE, total),
                      total,
                    })}
                  </p>
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={page === 0 || feed.isFetching}
                      onClick={() => setPage((value) => value - 1)}
                    >
                      {t('workspace.extra.calendarOverview.notifNewer')}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={(page + 1) * NOTIFICATIONS_PAGE_SIZE >= total || feed.isFetching}
                      onClick={() => setPage((value) => value + 1)}
                    >
                      {t('workspace.extra.calendarOverview.notifOlder')}
                    </Button>
                  </div>
                </div>
              ) : null}
            </CardBody>
          </Card>
        </div>
      )}

      <VerifyEmailDialog
        open={verifyDialogOpen}
        onOpenChange={setVerifyDialogOpen}
        email={emailVerification.email}
        onVerified={emailVerification.refresh}
      />
    </>
  )
}
