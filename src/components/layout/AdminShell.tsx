import * as Dialog from '@radix-ui/react-dialog'
import { Menu } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { ErrorBoundary } from '@/components/feedback/ErrorBoundary'
import { AdminNotificationBell } from '@/features/platform/components/AdminNotificationBell'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { useDocumentSeo } from '@/lib/seo/useDocumentSeo'

import { AdminSidebar } from './AdminSidebar'
import { LanguageSwitcher } from './LanguageSwitcher'
import { ThemeToggle } from './ThemeToggle'

const SECTION_TITLES: readonly (readonly [string, string])[] = [
  [paths.adminAgencies, 'nav.admin.agencies'],
  [paths.adminPlans, 'nav.admin.plans'],
  [paths.adminPayments, 'nav.admin.financeSubscriptions'],
  [paths.adminFinanceTransactions, 'nav.admin.financeTransactions'],
  [paths.adminFinancePayables, 'nav.admin.financePayables'],
  [paths.adminFinanceReports, 'nav.admin.financeReports'],
  [paths.adminFinanceAccounts, 'nav.admin.financeAccounts'],
  [paths.adminFinance, 'nav.admin.financeTreasury'],
  [paths.adminDemos, 'nav.admin.demos'],
  [paths.adminTempDemos, 'nav.admin.tempDemos'],
  [paths.adminSupport, 'nav.admin.support'],
  [paths.adminAccounts, 'nav.admin.admins'],
  [paths.adminSettings, 'nav.admin.settings'],
]

function sectionTitleKey(pathname: string): string {
  const match = SECTION_TITLES.find(
    ([path]) => pathname === path || pathname.startsWith(`${path}/`),
  )
  return match ? match[1] : 'nav.admin.dashboard'
}

const COLLAPSE_STORAGE_KEY = 'ztrack.admin.sidebar.collapsed'

function readCollapsedPreference(): boolean {
  try {
    return window.localStorage.getItem(COLLAPSE_STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

/**
 * The frame around the admin area.
 *
 * Same arrangement as the agency app: a persistent sidebar on a wide screen,
 * and a header that opens that sidebar as a drawer on a narrow one. The header
 * stays on a wide screen too, so the admin area is labelled apart from an
 * agency workspace.
 */
export function AdminShell() {
  const { t } = useAppTranslation()
  const [isCollapsed, setIsCollapsed] = useState(readCollapsedPreference)
  const [isDrawerOpen, setIsDrawerOpen] = useState(false)
  const { pathname } = useLocation()
  const titleText = t(sectionTitleKey(pathname))
  useDocumentSeo({ title: `${t('nav.adminLabel')} · ${titleText}`, noIndex: true })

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
        <AdminSidebar isCollapsed={isCollapsed} onToggleCollapsed={toggleCollapsed} />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="border-line bg-surface/75 sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-3 border-b px-4 backdrop-blur-xl backdrop-saturate-150 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <Dialog.Root open={isDrawerOpen} onOpenChange={setIsDrawerOpen}>
              <Dialog.Trigger
                className="text-ink-muted hover:bg-surface-inset hover:text-ink -ms-2 rounded-md p-2 transition-colors lg:hidden"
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
                    <AdminSidebar
                      isCollapsed={false}
                      onNavigate={() => setIsDrawerOpen(false)}
                      onClose={() => setIsDrawerOpen(false)}
                    />
                  </div>
                </Dialog.Content>
              </Dialog.Portal>
            </Dialog.Root>

            <div className="min-w-0">
              <p className="text-ink-subtle text-[0.6875rem] tracking-wide uppercase">
                {t('nav.adminLabel')}
              </p>
              <p className="truncate text-[0.8125rem] font-semibold">{titleText}</p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <LanguageSwitcher variant="header" />
            <ThemeToggle variant="header" />
            <AdminNotificationBell />
          </div>
        </header>

        <main id="main" className="min-w-0 flex-1">
          <div className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
            <ErrorBoundary key={pathname} variant="panel">
              <Outlet />
            </ErrorBoundary>
          </div>
        </main>
      </div>
    </div>
  )
}
