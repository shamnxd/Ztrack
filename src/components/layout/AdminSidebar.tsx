import {
  Building2,
  CalendarCheck,
  CreditCard,
  LayoutDashboard,
  Layers,
  LifeBuoy,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  Settings,
  Users,
  Wallet,
  X,
} from 'lucide-react'
import { NavLink, useNavigate } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { BrandMark } from '@/components/brand/Wordmark'
import { useAuth } from '@/features/auth/auth-context'
import { useAdminNotifications } from '@/features/platform/admin-notifications'
import { usePlatformSupportAlert } from '@/features/support/useSupportAlertWatcher'
import { getAppName } from '@/lib/config/env'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { cn } from '@/lib/utils/cn'
import { initialsFrom } from '@/lib/utils/monogram'

import { Button } from '../ui'

const NAV_ITEMS = [
  { to: paths.admin, labelKey: 'nav.admin.dashboard', icon: LayoutDashboard, end: true },
  { to: paths.adminAgencies, labelKey: 'nav.admin.agencies', icon: Building2, end: false },
  { to: paths.adminDemos, labelKey: 'nav.admin.demos', icon: CalendarCheck, end: false },
  { to: paths.adminSupport, labelKey: 'nav.admin.support', icon: LifeBuoy, end: false },
  { to: paths.adminPlans, labelKey: 'nav.admin.plans', icon: Layers, end: false },
  { to: paths.adminPayments, labelKey: 'nav.admin.payments', icon: CreditCard, end: false },
  { to: paths.adminFinance, labelKey: 'nav.admin.finance', icon: Wallet, end: false },
  { to: paths.adminIntegrations, labelKey: 'nav.admin.integrations', icon: Plug, end: false },
  { to: paths.adminAccounts, labelKey: 'nav.admin.admins', icon: Users, end: false },
  { to: paths.adminSettings, labelKey: 'nav.admin.settings', icon: Settings, end: false },
] as const

export interface AdminSidebarProps {
  isCollapsed: boolean
  onToggleCollapsed?: () => void
  onNavigate?: () => void
  onClose?: () => void
  className?: string
}

/**
 * Navigation for the admin area.
 *
 * It does not offer agency settings or an agency switcher. Signing out returns
 * to the admin sign-in page, not the agency one.
 */
export function AdminSidebar({
  isCollapsed,
  onToggleCollapsed,
  onNavigate,
  onClose,
  className,
}: AdminSidebarProps) {
  const { t } = useAppTranslation()
  const { user, signOut } = useAuth()
  const navigate = useNavigate()
  const { demoCount, paymentCount } = useAdminNotifications()
  const supportCount = usePlatformSupportAlert()

  const badgeCounts: Partial<Record<string, number>> = {
    [paths.adminDemos]: demoCount,
    [paths.adminPayments]: paymentCount,
    [paths.adminSupport]: supportCount,
  }

  const metadata = user?.user_metadata as { full_name?: unknown } | undefined
  const fullName = typeof metadata?.full_name === 'string' ? metadata.full_name.trim() : ''
  const displayName = fullName || user?.email || 'Admin'
  const initials = initialsFrom(fullName || user?.email || 'Admin')

  return (
    <div
      className={cn(
        'bg-sidebar border-line flex h-full flex-col border-e',
        isCollapsed ? 'w-[68px]' : 'w-[264px]',
        className,
      )}
    >
      <div className="flex h-14 shrink-0 items-center gap-1 px-3">
        <div
          className={cn(
            'flex min-w-0 flex-1 items-center gap-2.5 p-1.5',
            isCollapsed && 'justify-center',
          )}
        >
          <BrandMark tone="neutral" />
          {!isCollapsed ? (
            <span className="min-w-0">
              <span className="block truncate text-[0.8125rem] font-semibold">{getAppName()}</span>
              <span className="text-ink-subtle block truncate text-[0.6875rem]">
                {t('nav.adminLabel')}
              </span>
            </span>
          ) : null}
        </div>
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            className="text-ink-muted hover:bg-surface-inset hover:text-ink shrink-0 rounded-md p-1.5 transition-colors"
            aria-label={t('common.closeNavigation')}
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        ) : onToggleCollapsed && !isCollapsed ? (
          <button
            type="button"
            onClick={onToggleCollapsed}
            className="text-ink-subtle hover:bg-surface-inset hover:text-ink shrink-0 rounded-md p-1.5 transition-colors"
            aria-label={t('common.collapseSidebar')}
          >
            <PanelLeftClose className="size-4 rtl:rotate-180" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <nav className="flex-1 overflow-y-auto px-3 pb-3" aria-label={t('nav.adminLabel')}>
        <ul className="space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const label = t(item.labelKey)
            const count = badgeCounts[item.to] ?? 0
            return (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  end={item.end}
                  onClick={onNavigate}
                  title={isCollapsed ? label : undefined}
                  className={({ isActive }) =>
                    cn(
                      'group relative flex items-center gap-2.5 rounded-md px-2.5 py-2 text-[0.8125rem] transition-colors duration-150',
                      isCollapsed && 'justify-center px-0',
                      isActive
                        ? 'bg-brand-700 text-ink-on-brand shadow-raised border border-transparent font-medium'
                        : 'text-ink-muted hover:bg-surface-inset hover:text-ink border border-transparent',
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      <item.icon className="size-4 shrink-0" aria-hidden="true" />
                      {!isCollapsed ? <span className="flex-1 truncate">{label}</span> : null}
                      {!isCollapsed && count > 0 ? (
                        <span className="inline-flex items-center gap-1.5">
                          {item.to === paths.adminSupport ? (
                            <span
                              aria-hidden="true"
                              className="bg-critical-600 size-2 rounded-full"
                            />
                          ) : null}
                          <span
                            className={cn(
                              'inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[0.625rem] font-semibold tabular-nums',
                              isActive
                                ? 'bg-white/20 text-white'
                                : item.to === paths.adminSupport
                                  ? 'bg-critical-600 text-white'
                                  : 'bg-brand-50 text-brand-700',
                            )}
                          >
                            {count > 99 ? '99+' : count}
                          </span>
                        </span>
                      ) : null}
                      {isCollapsed && count > 0 ? (
                        <span
                          aria-hidden="true"
                          className="bg-critical-600 border-surface-muted absolute end-2 top-2 size-2 rounded-full border"
                        />
                      ) : null}
                    </>
                  )}
                </NavLink>
              </li>
            )
          })}
        </ul>
      </nav>

      <div className="border-line space-y-2 border-t p-3">
        {onToggleCollapsed && isCollapsed ? (
          <button
            type="button"
            onClick={onToggleCollapsed}
            className="text-ink-subtle hover:bg-surface-inset hover:text-ink flex w-full items-center justify-center rounded-md p-2 transition-colors"
            aria-label={t('common.expandSidebar')}
          >
            <PanelLeftOpen className="size-4" aria-hidden="true" />
          </button>
        ) : null}
        <div className={cn('flex items-center gap-2.5 px-1.5', isCollapsed && 'justify-center')}>
          <span
            aria-hidden="true"
            className="bg-surface border-line text-ink-muted flex size-7 shrink-0 items-center justify-center rounded-full border text-[0.625rem] font-semibold"
          >
            {initials}
          </span>
          {!isCollapsed ? (
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[0.8125rem] font-medium">{displayName}</span>
              {user?.email ? (
                <span className="text-ink-subtle block truncate text-[0.6875rem]">
                  {user.email}
                </span>
              ) : null}
            </span>
          ) : null}
        </div>
        <Button
          variant="secondary"
          size="sm"
          fullWidth
          aria-label={t('common.signOut')}
          leadingIcon={<LogOut aria-hidden="true" />}
          onClick={() => {
            void signOut().then(() => {
              void navigate(paths.adminLogin, { replace: true })
            })
          }}
        >
          {isCollapsed ? (
            <span className="sr-only">{t('common.signOut')}</span>
          ) : (
            t('common.signOut')
          )}
        </Button>
      </div>
    </div>
  )
}
