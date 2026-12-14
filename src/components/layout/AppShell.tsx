import * as Dialog from '@radix-ui/react-dialog'
import { Menu } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, Outlet, useLocation } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { ErrorBoundary } from '@/components/feedback/ErrorBoundary'
import { IosInstallBanner } from '@/components/feedback/IosInstallBanner'
import { Alert } from '@/components/ui'
import { useOrganizationSettings } from '@/features/workspace/useOrganizationSettings'
import { useWorkspace } from '@/features/workspace/workspace-context'

import { NotificationBell } from '@/features/notifications/components/NotificationBell'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { useDocumentSeo } from '@/lib/seo/useDocumentSeo'

import { LanguageSwitcher } from './LanguageSwitcher'
import { MobileBottomNav } from './MobileBottomNav'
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
 * navigation drawer that has to be summoned costs a click on every move. Below
 * `lg` the same sidebar becomes a drawer, so there is one navigation component
 * to maintain rather than two that can drift apart.
 */
export function AppShell() {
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
