import { Bell, Check, ChevronDown, Search } from 'lucide-react'
import { useCallback, useMemo, useState } from 'react'
import { Link, Outlet, matchPath, useLocation } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { ErrorBoundary } from '@/components/feedback/ErrorBoundary'
import { IosInstallBanner } from '@/components/feedback/IosInstallBanner'
import { Alert } from '@/components/ui'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu'
import { useEmailVerificationStatus } from '@/features/auth/verification-queries'
import { useReceivables } from '@/features/finance/queries'
import { useUnreadCount } from '@/features/notifications/queries'
import { isPlanFeatureEnabled } from '@/features/subscription/features'
import { useOrganizationSettings } from '@/features/workspace/useOrganizationSettings'
import { useWorkspace } from '@/features/workspace/workspace-context'
import { can } from '@/lib/authz/permissions'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { useDocumentSeo } from '@/lib/seo/useDocumentSeo'

import { MobileShellActionsContext } from './mobile-shell-context'
import { MobileBottomNav } from './MobileBottomNav'
import { MobileCreateSheet } from './MobileCreateSheet'
import { MobileSearchSheet } from './MobileSearchSheet'
import { navigationGroups } from './navigation'
import { OrganizationAvatar } from './OrganizationAvatar'
import { Sidebar } from './Sidebar'

function resolveWorkspaceSectionTitleKey(pathname: string): string {
  for (const group of navigationGroups) {
    for (const item of group.items) {
      if (item.to === paths.overview && pathname === paths.overview) return item.labelKey
      if (
        item.to !== paths.overview &&
        (pathname === item.to || pathname.startsWith(`${item.to}/`))
      ) {
        return item.labelKey
      }
    }
  }
  if (pathname === paths.notifications || pathname.startsWith(`${paths.notifications}/`)) {
    return 'nav.items.notifications'
  }
  if (pathname === paths.more) {
    return 'common.more'
  }
  return 'nav.workspace'
}

const COLLAPSE_STORAGE_KEY = 'ztrack.sidebar.collapsed'

function readCollapsedPreference(): boolean {
  try {
    return window.localStorage.getItem(COLLAPSE_STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

/**
 * The authenticated frame every module renders inside.
 *
 * Desktop keeps a persistent sidebar — agency staff work here all day and a
 * navigation drawer that has to be summoned costs a click on every move. On
 * phone widths (`< lg`), `AppShell` renders the compact top bar with org
 * switcher + notification pill, the 5-slot bottom tab bar (`Home`, `Rentals`,
 * `+` Create sheet, `Money`, `More`), and global search/create sheets.
 */
export function AppShell() {
  const { t } = useAppTranslation()
  const {
    organization,
    memberships,
    membership,
    role,
    planLimits,
    isSubscriptionExpired,
    isSubscriptionPastDue,
    switchOrganization,
  } = useWorkspace()
  useOrganizationSettings()
  const { pathname } = useLocation()
  const sectionTitle = t(resolveWorkspaceSectionTitleKey(pathname))
  useDocumentSeo({
    title: organization?.name ? `${sectionTitle} — ${organization.name}` : sectionTitle,
    noIndex: true,
  })
  const [isCollapsed, setIsCollapsed] = useState(readCollapsedPreference)
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [isSearchOpen, setIsSearchOpen] = useState(false)

  const unread = useUnreadCount()
  const emailVerification = useEmailVerificationStatus()
  const unreadNotifCount = (unread.data ?? 0) + (emailVerification.needsVerification ? 1 : 0)

  const showMoneyBadge =
    !isSubscriptionExpired &&
    can(role, 'payments.view', membership?.permission_overrides) &&
    isPlanFeatureEnabled(planLimits, 'accounts_receivable')
  const receivablesQuery = useReceivables()
  const moneyBadgeCount = useMemo(() => {
    if (!showMoneyBadge) return 0
    return (receivablesQuery.data ?? []).filter((r) => r.balance_due_minor > 0).length
  }, [showMoneyBadge, receivablesQuery.data])

  const toggleCollapsed = useCallback(() => {
    setIsCollapsed((current) => {
      const next = !current
      try {
        window.localStorage.setItem(COLLAPSE_STORAGE_KEY, String(next))
      } catch {
        // Preference simply is not remembered.
      }
      return next
    })
  }, [])

  const mobileActions = useMemo(
    () => ({
      openCreateSheet: () => setIsCreateOpen(true),
      openSearchSheet: () => setIsSearchOpen(true),
    }),
    [],
  )

  const hideMobileHeader =
    pathname === paths.notifications ||
    pathname === paths.rentalNew ||
    Boolean(matchPath(paths.rentalDetail, pathname))

  return (
    <MobileShellActionsContext.Provider value={mobileActions}>
      <div className="bg-canvas flex min-h-dvh">
        <aside className="sticky top-0 hidden h-dvh shrink-0 lg:block">
          <Sidebar isCollapsed={isCollapsed} onToggleCollapsed={toggleCollapsed} />
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          {/* Sleek phone top bar (`01 · Home` / `21 · More`), hidden on full-screen subflows */}
          {!hideMobileHeader ? (
            <header className="bg-canvas/90 sticky top-0 z-30 flex h-13 shrink-0 items-center justify-between gap-2 px-4 pt-[env(safe-area-inset-top)] backdrop-blur-lg lg:hidden">
              {organization ? (
                pathname === paths.more ? (
                  <div className="flex-1" />
                ) : memberships.length > 1 ? (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        aria-label={t('common.switchAgency')}
                        className="flex min-w-0 items-center gap-2 rounded-xl py-1 text-start outline-none"
                      >
                        <OrganizationAvatar
                          organization={organization}
                          size="sm"
                          className="size-[34px] rounded-[10px]"
                        />
                        <span className="text-ink truncate text-[15px] font-bold">
                          {organization.name}
                        </span>
                        <ChevronDown
                          className="text-ink-subtle size-4 shrink-0"
                          aria-hidden="true"
                        />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-64">
                      <DropdownMenuLabel>{t('common.switchAgency')}</DropdownMenuLabel>
                      {memberships.map((entry) => (
                        <DropdownMenuItem
                          key={entry.organization.id}
                          onSelect={() => switchOrganization(entry.organization.id)}
                        >
                          <OrganizationAvatar organization={entry.organization} size="sm" />
                          <span className="min-w-0 flex-1 truncate">{entry.organization.name}</span>
                          {entry.organization.id === organization.id ? (
                            <Check className="text-brand-600 size-4 shrink-0" aria-hidden="true" />
                          ) : null}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                ) : (
                  <Link to={paths.more} className="flex min-w-0 items-center gap-2 rounded-xl py-1">
                    <OrganizationAvatar
                      organization={organization}
                      size="sm"
                      className="size-[34px] rounded-[10px]"
                    />
                    <span className="text-ink truncate text-[15px] font-bold">
                      {organization.name}
                    </span>
                  </Link>
                )
              ) : (
                <div className="flex-1" />
              )}

              <div className="flex shrink-0 items-center gap-2">
                {pathname !== paths.overview ? (
                  <button
                    type="button"
                    onClick={() => setIsSearchOpen(true)}
                    aria-label={t('common.search', { defaultValue: 'Search' })}
                    className="mobile-v2-card text-ink-muted hover:text-ink flex size-10 items-center justify-center rounded-full transition-colors"
                  >
                    <Search className="size-[19px]" aria-hidden="true" />
                  </button>
                ) : null}

                {organization ? (
                  <Link
                    to={paths.notifications}
                    aria-label={
                      unreadNotifCount > 0
                        ? t('workspace.extra.calendarOverview.notifUnreadAria', {
                            count: unreadNotifCount,
                            unit: unreadNotifCount === 1 ? 'item' : 'items',
                          })
                        : t('workspace.extra.calendarOverview.notifTitle')
                    }
                    className="mobile-v2-card text-ink hover:text-brand-600 relative flex size-10 items-center justify-center rounded-full transition-colors"
                  >
                    <Bell className="size-[20px]" aria-hidden="true" />
                    {unreadNotifCount > 0 ? (
                      <span
                        aria-hidden="true"
                        className="bg-critical-600 border-surface absolute end-2.5 top-2 size-[9px] rounded-full border-2"
                      />
                    ) : null}
                  </Link>
                ) : null}
              </div>
            </header>
          ) : null}

          <main id="main" className="min-w-0 flex-1">
            <div className="mx-auto w-full max-w-[1400px] px-4 pt-3 pb-24 sm:px-6 sm:pt-4 lg:px-8 lg:py-8">
              <IosInstallBanner />
              {isSubscriptionExpired && pathname !== paths.billing ? (
                <div className="mb-6">
                  <Alert tone="critical" title={t('workspace.banners.expiredTitle')}>
                    {t('workspace.banners.expiredBodyBefore')}{' '}
                    <Link to={paths.billing} className="font-medium underline">
                      {t('workspace.banners.billingLink')}
                    </Link>
                    {t('workspace.banners.expiredBodyAfter')}
                  </Alert>
                </div>
              ) : isSubscriptionPastDue && pathname !== paths.billing ? (
                <div className="mb-6">
                  <Alert tone="caution" title={t('workspace.banners.pastDueTitle')}>
                    {role === 'owner' ? (
                      <>
                        {t('workspace.banners.pastDueOwnerBefore')}{' '}
                        <Link to={paths.billing} className="font-medium underline">
                          {t('workspace.banners.billingLink')}
                        </Link>{' '}
                        {t('workspace.banners.pastDueOwnerAfter')}
                      </>
                    ) : (
                      t('workspace.banners.pastDueStaff')
                    )}
                  </Alert>
                </div>
              ) : null}
              <ErrorBoundary key={pathname} variant="panel">
                <Outlet />
              </ErrorBoundary>
            </div>
          </main>

          <MobileBottomNav
            onOpenCreate={() => setIsCreateOpen(true)}
            moneyBadgeCount={moneyBadgeCount}
          />
          <MobileCreateSheet open={isCreateOpen} onOpenChange={setIsCreateOpen} />
          <MobileSearchSheet open={isSearchOpen} onOpenChange={setIsSearchOpen} />
        </div>
      </div>
    </MobileShellActionsContext.Provider>
  )
}
