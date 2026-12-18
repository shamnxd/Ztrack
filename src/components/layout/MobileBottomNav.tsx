import { FileSignature, Home, LayoutGrid, Plus, Wallet } from 'lucide-react'
import { Link, matchPath, useLocation } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { prefetchRoute } from '@/app/routes/prefetch'
import { isPlanFeatureEnabled } from '@/features/subscription/features'
import { useWorkspace } from '@/features/workspace/workspace-context'
import { can } from '@/lib/authz/permissions'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { cn } from '@/lib/utils/cn'

export interface MobileBottomNavProps {
  readonly onOpenCreate: () => void
  readonly moneyBadgeCount?: number
}

function isTabActive(pathname: string, to: string): boolean {
  if (to === paths.overview) return pathname === paths.overview
  return pathname === to || pathname.startsWith(`${to}/`)
}

/**
 * Primary 5-slot phone navigation bar pinned above the safe-area inset (`< lg`),
 * centered around a cobalt `+` quick-create button (`01 · Home`).
 *
 * Hidden on rental wizard and rental detail views so their sticky bottom
 * action bars own the bottom edge cleanly without competing chrome.
 */
export function MobileBottomNav({ onOpenCreate, moneyBadgeCount = 0 }: MobileBottomNavProps) {
  const { t } = useAppTranslation()
  const { pathname } = useLocation()
  const { role, membership, planLimits, isSubscriptionExpired } = useWorkspace()
  const overrides = membership?.permission_overrides

  const isRentalFlow =
    pathname === paths.rentalNew || Boolean(matchPath(paths.rentalDetail, pathname))
  if (isRentalFlow) return null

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
    isTabActive(pathname, paths.receipts)

  const homeVisible = !isSubscriptionExpired && can(role, 'organization.view', overrides)
  const rentalsVisible = !isSubscriptionExpired && can(role, 'rentals.view', overrides)
  const moreActive = isTabActive(pathname, paths.more)

  return (
    <nav
      aria-label={t('nav.mobileQuickNav')}
      className={cn(
        'border-line bg-surface/92 fixed inset-x-0 bottom-0 z-30 border-t backdrop-blur-xl backdrop-saturate-150 lg:hidden',
        'pb-[env(safe-area-inset-bottom)]',
      )}
    >
      <div className="mx-auto flex h-16 max-w-lg items-center justify-around px-2">
        {homeVisible ? (
          <Link
            to={paths.overview}
            onTouchStart={() => prefetchRoute(paths.overview)}
            onMouseEnter={() => prefetchRoute(paths.overview)}
            onFocus={() => prefetchRoute(paths.overview)}
            aria-current={isTabActive(pathname, paths.overview) ? 'page' : undefined}
            className={cn(
              'flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-[11px] font-semibold transition-colors',
              isTabActive(pathname, paths.overview)
                ? 'text-brand-600'
                : 'text-ink-subtle hover:text-ink',
            )}
          >
            <Home className="size-[22px] shrink-0" aria-hidden="true" />
            <span className="truncate">{t('nav.mobile.home')}</span>
          </Link>
        ) : null}

        {rentalsVisible ? (
          <Link
            to={paths.rentals}
            onTouchStart={() => prefetchRoute(paths.rentals)}
            onMouseEnter={() => prefetchRoute(paths.rentals)}
            onFocus={() => prefetchRoute(paths.rentals)}
            aria-current={isTabActive(pathname, paths.rentals) ? 'page' : undefined}
            className={cn(
              'flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-[11px] font-semibold transition-colors',
              isTabActive(pathname, paths.rentals)
                ? 'text-brand-600'
                : 'text-ink-subtle hover:text-ink',
            )}
          >
            <FileSignature className="size-[22px] shrink-0" aria-hidden="true" />
            <span className="truncate">{t('nav.mobile.rentals')}</span>
          </Link>
        ) : null}

        {canCreateAnything ? (
          <div className="flex min-w-0 flex-1 items-center justify-center">
            <button
              type="button"
              onClick={onOpenCreate}
              aria-label={t('common.create', { defaultValue: 'Create' })}
              title={t('common.create', { defaultValue: 'Create' })}
              className="bg-brand-600 hover:bg-brand-700 text-ink-on-brand flex h-[38px] w-[50px] items-center justify-center rounded-[13px] shadow-[0_6px_14px_rgba(42,91,215,0.35)] transition-transform duration-150 active:scale-95"
            >
              <Plus className="size-5.5" strokeWidth={2.5} aria-hidden="true" />
            </button>
          </div>
        ) : null}

        {showMoneyTab ? (
          <Link
            to={moneyTo}
            onTouchStart={() => prefetchRoute(moneyTo)}
            onMouseEnter={() => prefetchRoute(moneyTo)}
            onFocus={() => prefetchRoute(moneyTo)}
            aria-current={moneyActive ? 'page' : undefined}
            className={cn(
              'relative flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-[11px] font-semibold transition-colors',
              moneyActive ? 'text-brand-600' : 'text-ink-subtle hover:text-ink',
            )}
          >
            <span className="relative">
              <Wallet className="size-[22px] shrink-0" aria-hidden="true" />
              {moneyBadgeCount > 0 ? (
                <span
                  aria-label={`${moneyBadgeCount} pending`}
                  className="bg-critical-600 border-surface absolute -end-2 -top-1 flex h-[17px] min-w-[17px] items-center justify-center rounded-full border-2 px-1 text-[10px] leading-none font-bold text-white"
                >
                  {moneyBadgeCount > 99 ? '99+' : moneyBadgeCount}
                </span>
              ) : null}
            </span>
            <span className="truncate">{t('nav.mobile.money', { defaultValue: 'Money' })}</span>
          </Link>
        ) : null}

        <Link
          to={paths.more}
          onTouchStart={() => prefetchRoute(paths.more)}
          onMouseEnter={() => prefetchRoute(paths.more)}
          onFocus={() => prefetchRoute(paths.more)}
          aria-current={moreActive ? 'page' : undefined}
          className={cn(
            'flex min-h-11 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-[11px] font-semibold transition-colors',
            moreActive ? 'text-brand-600' : 'text-ink-subtle hover:text-ink',
          )}
        >
          <LayoutGrid className="size-[22px] shrink-0" aria-hidden="true" />
          <span className="truncate">{t('common.more')}</span>
        </Link>
      </div>
    </nav>
  )
}
