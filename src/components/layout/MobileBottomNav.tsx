import { CalendarRange, CarFront, FileSignature, Home, Menu, Plus } from 'lucide-react'
import { Link, matchPath, useLocation } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { prefetchRoute } from '@/app/routes/prefetch'
import { isPlanFeatureEnabled } from '@/features/subscription/features'
import { useWorkspace } from '@/features/workspace/workspace-context'
import { can } from '@/lib/authz/permissions'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { cn } from '@/lib/utils/cn'

export interface MobileBottomNavProps {
  readonly onOpenMore: () => void
}

function isTabActive(pathname: string, to: string): boolean {
  if (to === paths.overview) return pathname === paths.overview
  return pathname === to || pathname.startsWith(`${to}/`)
}

/**
 * Primary phone navigation bar pinned above the safe-area inset (`< lg`), paired
 * with a floating `+` shortcut to start a rental from anywhere in the workspace.
 *
 * Hidden on rental wizard and rental detail views so their sticky bottom
 * action bars own the bottom edge cleanly without competing chrome.
 */
export function MobileBottomNav({ onOpenMore }: MobileBottomNavProps) {
  const { t } = useAppTranslation()
  const { pathname } = useLocation()
  const { role, membership, planLimits, isSubscriptionExpired } = useWorkspace()

  const isRentalFlow =
    pathname === paths.rentalNew || Boolean(matchPath(paths.rentalDetail, pathname))
  if (isRentalFlow) return null

  const canCreateRental =
    !isSubscriptionExpired && can(role, 'rentals.create', membership?.permission_overrides)
  const showFab = canCreateRental && !pathname.endsWith('/new') && !pathname.endsWith('/edit')

  const tabs = [
    {
      label: t('nav.mobile.home'),
      to: paths.overview,
      icon: Home,
      visible:
        !isSubscriptionExpired && can(role, 'organization.view', membership?.permission_overrides),
    },
    {
      label: t('nav.mobile.rentals'),
      to: paths.rentals,
      icon: FileSignature,
      visible:
        !isSubscriptionExpired && can(role, 'rentals.view', membership?.permission_overrides),
    },
    {
      label: t('nav.mobile.calendar'),
      to: paths.calendar,
      icon: CalendarRange,
      visible:
        !isSubscriptionExpired &&
        can(role, 'rentals.view', membership?.permission_overrides) &&
        isPlanFeatureEnabled(planLimits, 'calendar'),
    },
    {
      label: t('nav.mobile.vehicles'),
      to: paths.vehicles,
      icon: CarFront,
      visible:
        !isSubscriptionExpired && can(role, 'vehicles.view', membership?.permission_overrides),
    },
  ].filter((tab) => tab.visible)

  return (
    <>
      {showFab ? (
        <Link
          to={paths.rentalNew}
          onTouchStart={() => prefetchRoute(paths.rentalNew)}
          onMouseEnter={() => prefetchRoute(paths.rentalNew)}
          onFocus={() => prefetchRoute(paths.rentalNew)}
          aria-label={t('nav.mobile.newRental')}
          title={t('nav.mobile.newRental')}
          className={cn(
            'bg-brand-700 text-ink-on-brand shadow-overlay fixed end-4 z-30 flex size-14 items-center justify-center rounded-full lg:hidden',
            'hover:bg-brand-700/90 active:scale-95 transition-transform duration-150',
            'bottom-[calc(4.75rem+env(safe-area-inset-bottom))]',
          )}
        >
          <Plus className="size-6" aria-hidden="true" />
        </Link>
      ) : null}

      <nav
        aria-label={t('nav.mobileQuickNav')}
        className={cn(
          'border-line bg-surface/90 fixed inset-x-0 bottom-0 z-30 border-t backdrop-blur-xl backdrop-saturate-150 lg:hidden',
          'pb-[env(safe-area-inset-bottom)]',
        )}
      >
        <div className="mx-auto flex h-16 max-w-lg items-stretch justify-around px-1">
          {tabs.map((tab) => {
            const active = isTabActive(pathname, tab.to)
            const Icon = tab.icon
            return (
              <Link
                key={tab.to}
                to={tab.to}
                onTouchStart={() => prefetchRoute(tab.to)}
                onMouseEnter={() => prefetchRoute(tab.to)}
                onFocus={() => prefetchRoute(tab.to)}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-xs transition-colors',
                  active
                    ? 'text-brand-700 font-semibold'
                    : 'text-ink-muted hover:text-ink font-medium',
                )}
              >
                <Icon className="size-5 shrink-0" aria-hidden="true" />
                <span className="truncate">{tab.label}</span>
              </Link>
            )
          })}

          <button
            type="button"
            onClick={onOpenMore}
            className="text-ink-muted hover:text-ink flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-xs font-medium transition-colors"
            aria-label={t('nav.moreNavigation')}
          >
            <Menu className="size-5 shrink-0" aria-hidden="true" />
            <span className="truncate">{t('common.more')}</span>
          </button>
        </div>
      </nav>
    </>
  )
}
