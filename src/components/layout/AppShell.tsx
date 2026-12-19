import * as Dialog from '@radix-ui/react-dialog'
import { ArrowLeft, Bell, Check, ChevronDown, Menu } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, Outlet, useLocation } from 'react-router-dom'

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
import { NotificationBell } from '@/features/notifications/components/NotificationBell'
import { useUnreadCount } from '@/features/notifications/queries'
import { isPlanFeatureEnabled } from '@/features/subscription/features'
import { useOrganizationSettings } from '@/features/workspace/useOrganizationSettings'
import { useWorkspace } from '@/features/workspace/workspace-context'
import { can } from '@/lib/authz/permissions'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { useDocumentSeo } from '@/lib/seo/useDocumentSeo'
import { useUiExperience } from '@/lib/theme/theme'
import { cn } from '@/lib/utils/cn'

import { LanguageSwitcher } from './LanguageSwitcher'
import { MobileShellActionsContext } from './mobile-shell-context'
import { MobileBottomNav } from './MobileBottomNav'
import { MobileCreateSheet } from './MobileCreateSheet'
import { MobileSearchSheet } from './MobileSearchSheet'
import { navigationGroups } from './navigation'
import { OrganizationAvatar } from './OrganizationAvatar'
import { Sidebar } from './Sidebar'

const MORE_SUBPAGE_PATHS = new Set<string>([
  paths.reports,
  paths.agreements,
  paths.quotations,
  paths.vehicleMovements,
  paths.tollsFines,
  paths.drivers,
  paths.maintenance,
  paths.compliance,
  paths.gpsTracking,
  paths.team,
  paths.billing,
  paths.support,
])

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
 * Desktop keeps a persistent sidebar in both UI modes. On phone widths (`< lg`),
 * `classic` (default) keeps the classic drawer + bottom bar, while `v2` (opt-in)
 * uses the floating dock, Home-only top header, and Create/Search sheets.
 */
export function AppShell() {
  const uiExperience = useUiExperience()
  if (uiExperience === 'v2') {
    return <V2AppShell />
  }
  return <ClassicAppShell />
}

function ClassicAppShell() {
  const { t } = useAppTranslation()
  const { organization, role, isSubscriptionExpired, isSubscriptionPastDue } = useWorkspace()
  useOrganizationSettings()
  const { pathname } = useLocation()
  const sectionTitle = t(resolveWorkspaceSectionTitleKey(pathname))
  useDocumentSeo({
    title: organization?.name ? `${sectionTitle} — ${organization.name}` : sectionTitle,
    noIndex: true,
  })
  const [isCollapsed, setIsCollapsed] = useState(readCollapsedPreference)
  const [isDrawerOpen, setIsDrawerOpen] = useState(false)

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

  // The drawer is a mobile affordance; leaving it mounted across a resize would
  // trap focus behind a sidebar that is already visible.
  useEffect(() => {
    const query = window.matchMedia('(min-width: 1024px)')
    const handleChange = (event: MediaQueryListEvent) => {
      if (event.matches) setIsDrawerOpen(false)
    }
    query.addEventListener('change', handleChange)
    return () => query.removeEventListener('change', handleChange)
  }, [])

  return (
    <div className="bg-canvas flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh shrink-0 lg:block">
        <Sidebar isCollapsed={isCollapsed} onToggleCollapsed={toggleCollapsed} />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Compact bar, shown only where the sidebar is not */}
        <header className="border-line bg-surface/75 sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b px-3 backdrop-blur-xl backdrop-saturate-150 lg:hidden">
          <Dialog.Root open={isDrawerOpen} onOpenChange={setIsDrawerOpen}>
            <Dialog.Trigger
              className="text-ink-muted hover:bg-surface-inset hover:text-ink -ms-1 flex size-11 shrink-0 items-center justify-center rounded-md transition-colors"
              aria-label={t('common.openNavigation')}
            >
              <Menu className="size-5" aria-hidden="true" />
            </Dialog.Trigger>

            <Dialog.Portal>
              <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40 backdrop-blur-sm" />
              <Dialog.Content
                className="fixed inset-y-0 start-0 z-50 h-dvh outline-none"
                aria-label={t('common.navigation')}
                aria-describedby={undefined}
              >
                <Dialog.Title className="sr-only">{t('common.navigation')}</Dialog.Title>
                <div className="relative h-full">
                  <Sidebar
                    isCollapsed={false}
                    onNavigate={() => setIsDrawerOpen(false)}
                    onClose={() => setIsDrawerOpen(false)}
                  />
                </div>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>

          {organization ? (
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <OrganizationAvatar organization={organization} size="sm" />
              <span className="truncate text-sm font-semibold">{organization.name}</span>
            </div>
          ) : null}

          <div className="flex shrink-0 items-center gap-1">
            <LanguageSwitcher variant="icon" />
            {organization ? <NotificationBell /> : null}
          </div>
        </header>

        <main id="main" className="min-w-0 flex-1">
          <div className="mx-auto w-full max-w-[1400px] px-4 pt-5 pb-24 sm:px-6 sm:pt-6 lg:px-8 lg:py-8">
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

        <MobileBottomNav onOpenMore={() => setIsDrawerOpen(true)} />
      </div>
    </div>
  )
}

function V2AppShell() {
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

  const showMobileHomeHeader = pathname === paths.overview && Boolean(organization)

  return (
    <MobileShellActionsContext.Provider value={mobileActions}>
      <div className="bg-canvas flex min-h-dvh overflow-x-clip">
        <aside className="sticky top-0 hidden h-dvh shrink-0 lg:block">
          <Sidebar isCollapsed={isCollapsed} onToggleCollapsed={toggleCollapsed} />
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          {/* Home-only mobile header that scrolls naturally with the page */}
          {showMobileHomeHeader && organization ? (
            <header className="relative flex h-13 shrink-0 items-center justify-between gap-2 px-4 pt-[env(safe-area-inset-top)] lg:hidden">
              {memberships.length > 1 ? (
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
                      <ChevronDown className="text-ink-subtle size-4 shrink-0" aria-hidden="true" />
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
              )}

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
                className="text-ink hover:text-brand-800 relative flex size-9 items-center justify-center transition-opacity active:opacity-70"
              >
                <Bell className="size-[20px]" aria-hidden="true" />
                {unreadNotifCount > 0 ? (
                  <span
                    aria-hidden="true"
                    className="bg-critical-600 border-canvas absolute end-1.5 top-1.5 size-[9px] rounded-full border-2"
                  />
                ) : null}
              </Link>
            </header>
          ) : null}

          <main id="main" className="min-w-0 flex-1">
            <div
              className={cn(
                'mx-auto w-full max-w-[1400px] px-4 pb-28 sm:px-6 lg:px-8 lg:py-8',
                showMobileHomeHeader
                  ? 'pt-2 sm:pt-3'
                  : 'pt-[max(0.75rem,env(safe-area-inset-top))] sm:pt-4',
              )}
            >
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
                {MORE_SUBPAGE_PATHS.has(pathname) ? (
                  <div className="mb-3 pt-1 lg:hidden">
                    <Link
                      to={paths.more}
                      className="text-brand-800 inline-flex items-center gap-1.5 text-[14px] font-medium"
                    >
                      <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden="true" />
                      <span>{t('common.more')}</span>
                    </Link>
                  </div>
                ) : null}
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
