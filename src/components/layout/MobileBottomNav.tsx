import {
  CalendarRange,
  CarFront,
  FileSignature,
  Home,
  LayoutGrid,
  Menu,
  Plus,
  Wallet,
} from 'lucide-react'
import { Link, matchPath, useLocation } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { prefetchRoute } from '@/app/routes/prefetch'
import { isPlanFeatureEnabled } from '@/features/subscription/features'
import { useWorkspace } from '@/features/workspace/workspace-context'
import { can } from '@/lib/authz/permissions'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { type ThemeStyle, useThemeStyle, useUiExperience } from '@/lib/theme/theme'
import { cn } from '@/lib/utils/cn'

export interface MobileBottomNavProps {
  readonly onOpenCreate?: () => void
  readonly onOpenMore?: () => void
  readonly moneyBadgeCount?: number
}

function isTabActive(pathname: string, to: string): boolean {
  if (to === paths.overview) return pathname === paths.overview
  return pathname === to || pathname.startsWith(`${to}/`)
}

function activeTabClasses(themeStyle: ThemeStyle): string {
  switch (themeStyle) {
    case 'volt':
      return 'bg-surface-inset text-ink ring-1 ring-brand-500/45'
    case 'mono':
      return 'bg-surface-inset text-ink ring-1 ring-line'
    case 'vivid':
    case 'default':
    default:
      return 'bg-brand-50 text-brand-800'
  }
}

function centerActionClasses(themeStyle: ThemeStyle): string {
  switch (themeStyle) {
    case 'vivid':
      return 'bg-brand-600 text-ink-on-brand hover:bg-brand-700'
    case 'volt':
      return 'bg-brand-600 text-ink-on-brand hover:bg-brand-500'
    case 'mono':
      return 'bg-brand-600 text-ink-on-brand hover:bg-brand-700'
    case 'default':
    default:
      return 'bg-brand-600 text-ink-on-brand hover:bg-brand-700'
  }
}

/**
 * Floating pill 5-slot mobile navigation dock (`< lg`) with a centered
 * theme-matched `+` quick-create button (`Home`, `Rentals`, `+`, `Finance`, `More`).
 *
 * Uses Ztrack's semantic CSS theme tokens + `useThemeStyle()` so it adapts
 * natively across Default, Chroma iOS, Volt Carbon, and Mono Dispatch in both
 * light and dark modes.
 *
 * Hidden on rental wizard and rental detail pages so full-screen action bars
 * own the bottom edge cleanly.
 */
export function MobileBottomNav({
  onOpenCreate,
  onOpenMore,
  moneyBadgeCount = 0,
}: MobileBottomNavProps) {
  const { t } = useAppTranslation()
  const { pathname } = useLocation()
  const themeStyle = useThemeStyle()
  const uiExperience = useUiExperience()
  const { role, membership, planLimits, isSubscriptionExpired } = useWorkspace()
  const overrides = membership?.permission_overrides

  const isRentalFlow =
    pathname === paths.rentalNew || Boolean(matchPath(paths.rentalDetail, pathname))
  if (isRentalFlow) return null

  if (uiExperience !== 'v2') {
    const canCreateRental = !isSubscriptionExpired && can(role, 'rentals.create', overrides)
    const showFab = canCreateRental && !pathname.endsWith('/new') && !pathname.endsWith('/edit')
    const classicTabs = [
      {
        label: t('nav.mobile.home'),
        to: paths.overview,
        icon: Home,
        visible: !isSubscriptionExpired && can(role, 'organization.view', overrides),
      },
      {
        label: t('nav.mobile.rentals'),
        to: paths.rentals,
        icon: FileSignature,
        visible: !isSubscriptionExpired && can(role, 'rentals.view', overrides),
      },
      {
        label: t('nav.mobile.calendar'),
        to: paths.calendar,
        icon: CalendarRange,
        visible:
          !isSubscriptionExpired &&
          can(role, 'rentals.view', overrides) &&
          isPlanFeatureEnabled(planLimits, 'calendar'),
      },
      {
        label: t('nav.mobile.vehicles'),
        to: paths.vehicles,
        icon: CarFront,
        visible: !isSubscriptionExpired && can(role, 'vehicles.view', overrides),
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
            {classicTabs.map((tab) => {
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

  const canCreateAnything =
    !isSubscriptionExpired &&
    (can(role, 'rentals.create', overrides) ||
      can(role, 'payments.create', overrides) ||
      can(role, 'customers.create', overrides) ||
      can(role, 'vehicles.create', overrides) ||
      can(role, 'expenses.create', overrides))

  const showMoneyTab =
    !isSubscriptionExpired &&
    ((can(role, 'payments.view', overrides) &&
      isPlanFeatureEnabled(planLimits, 'accounts_receivable')) ||
      (can(role, 'expenses.view', overrides) && isPlanFeatureEnabled(planLimits, 'expenses')))

  const moneyTo =
    can(role, 'payments.view', overrides) && isPlanFeatureEnabled(planLimits, 'accounts_receivable')
      ? paths.receivables
      : paths.expenses

  const moneyActive =
    isTabActive(pathname, paths.receivables) ||
    isTabActive(pathname, paths.expenses) ||
    isTabActive(pathname, paths.deposits) ||
    isTabActive(pathname, paths.invoices) ||
    isTabActive(pathname, paths.receipts) ||
    isTabActive(pathname, paths.payables) ||
    isTabActive(pathname, paths.financing)

  const homeVisible = !isSubscriptionExpired && can(role, 'organization.view', overrides)
  const homeActive = isTabActive(pathname, paths.overview)
  const rentalsVisible = !isSubscriptionExpired && can(role, 'rentals.view', overrides)
  const rentalsActive = isTabActive(pathname, paths.rentals)
  const moreActive = isTabActive(pathname, paths.more)

  const activePillCls = activeTabClasses(themeStyle)
  const fabCls = centerActionClasses(themeStyle)

  return (
    <nav
      aria-label={t('nav.mobileQuickNav')}
      className="pointer-events-none fixed inset-x-0 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-30 mx-auto max-w-[430px] px-3 lg:hidden"
    >
      <div
        className={cn(
          'pointer-events-auto relative grid h-[64px] grid-cols-5 items-center border px-1.5 backdrop-blur-xl backdrop-saturate-150',
          'border-line-strong/75 bg-surface/95 shadow-[var(--shadow-overlay)]',
          themeStyle === 'mono' ? 'rounded-2xl' : 'rounded-[28px]',
        )}
      >
        {homeVisible ? (
          <Link
            to={paths.overview}
            onTouchStart={() => prefetchRoute(paths.overview)}
            onMouseEnter={() => prefetchRoute(paths.overview)}
            onFocus={() => prefetchRoute(paths.overview)}
            aria-current={homeActive ? 'page' : undefined}
            className="flex h-full min-w-0 items-center justify-center transition-transform active:scale-95"
          >
            <span
              className={cn(
                'flex flex-col items-center justify-center gap-0.5 rounded-[18px] px-2.5 py-1.5 transition-colors',
                homeActive ? activePillCls : 'text-ink-subtle hover:text-ink',
              )}
            >
              <Home
                className="size-[20px] shrink-0"
                strokeWidth={homeActive ? 2.3 : 1.8}
                aria-hidden="true"
              />
              <span
                className={cn(
                  'truncate text-[10px] leading-none',
                  homeActive ? 'font-semibold' : 'font-medium',
                )}
              >
                {t('nav.mobile.home')}
              </span>
            </span>
          </Link>
        ) : (
          <div />
        )}

        {rentalsVisible ? (
          <Link
            to={paths.rentals}
            onTouchStart={() => prefetchRoute(paths.rentals)}
            onMouseEnter={() => prefetchRoute(paths.rentals)}
            onFocus={() => prefetchRoute(paths.rentals)}
            aria-current={rentalsActive ? 'page' : undefined}
            className="flex h-full min-w-0 items-center justify-center transition-transform active:scale-95"
          >
            <span
              className={cn(
                'flex flex-col items-center justify-center gap-0.5 rounded-[18px] px-2.5 py-1.5 transition-colors',
                rentalsActive ? activePillCls : 'text-ink-subtle hover:text-ink',
              )}
            >
              <FileSignature
                className="size-[20px] shrink-0"
                strokeWidth={rentalsActive ? 2.3 : 1.8}
                aria-hidden="true"
              />
              <span
                className={cn(
                  'truncate text-[10px] leading-none',
                  rentalsActive ? 'font-semibold' : 'font-medium',
                )}
              >
                {t('nav.mobile.rentals')}
              </span>
            </span>
          </Link>
        ) : (
          <div />
        )}

        {canCreateAnything ? (
          <div className="flex h-full items-center justify-center">
            <button
              type="button"
              onClick={onOpenCreate}
              aria-label={t('common.create', { defaultValue: 'Create' })}
              title={t('common.create', { defaultValue: 'Create' })}
              className={cn(
                '-mt-4 flex size-12 items-center justify-center rounded-full transition-transform active:scale-90',
                'ring-surface ring-[4px] shadow-[var(--shadow-overlay)]',
                fabCls,
              )}
            >
              <Plus className="size-6" strokeWidth={2.5} aria-hidden="true" />
            </button>
          </div>
        ) : (
          <div />
        )}

        {showMoneyTab ? (
          <Link
            to={moneyTo}
            onTouchStart={() => prefetchRoute(moneyTo)}
            onMouseEnter={() => prefetchRoute(moneyTo)}
            onFocus={() => prefetchRoute(moneyTo)}
            aria-current={moneyActive ? 'page' : undefined}
            className="flex h-full min-w-0 items-center justify-center transition-transform active:scale-95"
          >
            <span
              className={cn(
                'relative flex flex-col items-center justify-center gap-0.5 rounded-[18px] px-2.5 py-1.5 transition-colors',
                moneyActive ? activePillCls : 'text-ink-subtle hover:text-ink',
              )}
            >
              <span className="relative">
                <Wallet
                  className="size-[20px] shrink-0"
                  strokeWidth={moneyActive ? 2.3 : 1.8}
                  aria-hidden="true"
                />
                {moneyBadgeCount > 0 ? (
                  <span
                    aria-label={`${moneyBadgeCount} pending`}
                    className="bg-critical-600 border-surface absolute -end-2 -top-1 flex h-[16px] min-w-[16px] items-center justify-center rounded-full border-2 px-1 text-[9.5px] leading-none font-bold text-white"
                  >
                    {moneyBadgeCount > 99 ? '99+' : moneyBadgeCount}
                  </span>
                ) : null}
              </span>
              <span
                className={cn(
                  'truncate text-[10px] leading-none',
                  moneyActive ? 'font-semibold' : 'font-medium',
                )}
              >
                {t('nav.groups.finance')}
              </span>
            </span>
          </Link>
        ) : (
          <div />
        )}

        <Link
          to={paths.more}
          onTouchStart={() => prefetchRoute(paths.more)}
          onMouseEnter={() => prefetchRoute(paths.more)}
          onFocus={() => prefetchRoute(paths.more)}
          aria-current={moreActive ? 'page' : undefined}
          className="flex h-full min-w-0 items-center justify-center transition-transform active:scale-95"
        >
          <span
            className={cn(
              'flex flex-col items-center justify-center gap-0.5 rounded-[18px] px-2.5 py-1.5 transition-colors',
              moreActive ? activePillCls : 'text-ink-subtle hover:text-ink',
            )}
          >
            <LayoutGrid
              className="size-[20px] shrink-0"
              strokeWidth={moreActive ? 2.3 : 1.8}
              aria-hidden="true"
            />
            <span
              className={cn(
                'truncate text-[10px] leading-none',
                moreActive ? 'font-semibold' : 'font-medium',
              )}
            >
              {t('common.more')}
            </span>
          </span>
        </Link>
      </div>
    </nav>
  )
}
