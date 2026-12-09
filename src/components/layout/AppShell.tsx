import * as Dialog from '@radix-ui/react-dialog'
import { Menu } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Link, Outlet, useLocation } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { ErrorBoundary } from '@/components/feedback/ErrorBoundary'
import { IosInstallBanner } from '@/components/feedback/IosInstallBanner'
import { Alert } from '@/components/ui'
import { useWorkspace } from '@/features/workspace/workspace-context'

import { NotificationBell } from '@/features/notifications/components/NotificationBell'
import { useDocumentSeo } from '@/lib/seo/useDocumentSeo'

import { MobileBottomNav } from './MobileBottomNav'
import { navigationGroups } from './navigation'
import { OrganizationAvatar } from './OrganizationAvatar'
import { Sidebar } from './Sidebar'

function resolveWorkspaceSectionTitle(pathname: string): string {
  for (const group of navigationGroups) {
    for (const item of group.items) {
      if (item.to === paths.overview && pathname === paths.overview) return item.label
      if (
        item.to !== paths.overview &&
        (pathname === item.to || pathname.startsWith(`${item.to}/`))
      ) {
        return item.label
      }
    }
  }
  if (pathname === paths.notifications || pathname.startsWith(`${paths.notifications}/`)) {
    return 'Notifications'
  }
  return 'Workspace'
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
  const { organization, role, isSubscriptionExpired, isSubscriptionPastDue } = useWorkspace()
  const { pathname } = useLocation()
  const sectionTitle = resolveWorkspaceSectionTitle(pathname)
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
              aria-label="Open navigation"
            >
              <Menu className="size-5" aria-hidden="true" />
            </Dialog.Trigger>

            <Dialog.Portal>
              <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40 backdrop-blur-sm" />
              <Dialog.Content
                className="fixed inset-y-0 start-0 z-50 h-dvh outline-none"
                aria-label="Navigation"
                aria-describedby={undefined}
              >
                <Dialog.Title className="sr-only">Navigation</Dialog.Title>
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

          <div className="flex shrink-0 items-center">
            {organization ? <NotificationBell /> : null}
          </div>
        </header>

        <main id="main" className="min-w-0 flex-1">
          <div className="mx-auto w-full max-w-[1400px] px-4 pt-5 pb-24 sm:px-6 sm:pt-6 lg:px-8 lg:py-8">
            <IosInstallBanner />
            {isSubscriptionExpired && pathname !== paths.billing ? (
              <div className="mb-6">
                <Alert tone="critical" title="Your subscription has expired">
                  Workspace data entry is paused until you renew or choose an active plan on{' '}
                  <Link to={paths.billing} className="font-medium underline">
                    Billing
                  </Link>
                  .
                </Alert>
              </div>
            ) : isSubscriptionPastDue && pathname !== paths.billing ? (
              <div className="mb-6">
                <Alert tone="caution" title="Subscription payment failed">
                  Razorpay will retry automatically.{' '}
                  {role === 'owner' ? (
                    <>
                      Update your payment method on{' '}
                      <Link to={paths.billing} className="font-medium underline">
                        Billing
                      </Link>{' '}
                      to avoid service interruption.
                    </>
                  ) : (
                    'Ask your agency owner to check Billing to avoid service interruption.'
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
