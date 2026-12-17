import {
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  Building2,
  CalendarCheck,
  ChevronDown,
  CreditCard,
  KeyRound,
  Landmark,
  Layers,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Plug,
  ReceiptText,
  Settings,
  Users,
  Wallet,
  X,
} from 'lucide-react'
import { useState } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'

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

const PRIMARY_NAV_BEFORE_FINANCE = [
  { to: paths.admin, labelKey: 'nav.admin.dashboard', icon: LayoutDashboard, end: true },
  { to: paths.adminAgencies, labelKey: 'nav.admin.agencies', icon: Building2, end: false },
  { to: paths.adminDemos, labelKey: 'nav.admin.demos', icon: CalendarCheck, end: false },
  { to: paths.adminTempDemos, labelKey: 'nav.admin.tempDemos', icon: KeyRound, end: false },
  { to: paths.adminSupport, labelKey: 'nav.admin.support', icon: LifeBuoy, end: false },
  { to: paths.adminPlans, labelKey: 'nav.admin.plans', icon: Layers, end: false },
] as const

const FINANCE_SUB_ITEMS = [
  { to: paths.adminFinance, labelKey: 'nav.admin.financeTreasury', icon: Landmark, end: true },
  {
    to: paths.adminFinanceTransactions,
    labelKey: 'nav.admin.financeTransactions',
    icon: ArrowLeftRight,
    end: false,
  },
  {
    to: paths.adminFinancePayables,
    labelKey: 'nav.admin.financePayables',
    icon: ReceiptText,
    end: false,
  },
  {
    to: paths.adminPayments,
    labelKey: 'nav.admin.financeSubscriptions',
    icon: CreditCard,
    end: false,
  },
  {
    to: paths.adminFinanceReports,
    labelKey: 'nav.admin.financeReports',
    icon: BarChart3,
    end: false,
  },
  {
    to: paths.adminFinanceAccounts,
    labelKey: 'nav.admin.financeAccounts',
    icon: BookOpen,
    end: false,
  },
] as const

const PRIMARY_NAV_AFTER_FINANCE = [
  { to: paths.adminIntegrations, labelKey: 'nav.admin.integrations', icon: Plug, end: false },
  { to: paths.adminAccounts, labelKey: 'nav.admin.admins', icon: Users, end: false },
  { to: paths.adminSettings, labelKey: 'nav.admin.settings', icon: Settings, end: false },
] as const

function isPathMatch(pathname: string, to: string, end: boolean): boolean {
  if (end) return pathname === to
  return pathname === to || pathname.startsWith(`${to}/`)
}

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
  const { pathname } = useLocation()
  const { demoCount, paymentCount } = useAdminNotifications()
  const supportCount = usePlatformSupportAlert()
  const [financeOpen, setFinanceOpen] = useState(true)

  const badgeCounts: Partial<Record<string, number>> = {
    [paths.adminDemos]: demoCount,
    [paths.adminPayments]: paymentCount,
    [paths.adminSupport]: supportCount,
  }

  const isFinanceActive = FINANCE_SUB_ITEMS.some((item) => isPathMatch(pathname, item.to, item.end))

  const metadata = user?.user_metadata as { full_name?: unknown } | undefined
  const fullName = typeof metadata?.full_name === 'string' ? metadata.full_name.trim() : ''
  const displayName = fullName || user?.email || 'Admin'
  const initials = initialsFrom(fullName || user?.email || 'Admin')

  const renderLinkItem = (
    item: {
      readonly to: string
      readonly labelKey: string
      readonly icon: typeof LayoutDashboard
      readonly end: boolean
    },
    isSublink = false,
  ) => {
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
              'group relative flex items-center gap-2.5 rounded-md transition-colors duration-150',
              isSublink ? 'px-2.5 py-1.5 text-[0.78125rem]' : 'px-2.5 py-2 text-[0.8125rem]',
              isCollapsed && 'justify-center px-0',
              isActive
                ? 'bg-brand-700 text-ink-on-brand shadow-raised border border-transparent font-medium'
                : 'text-ink-muted hover:bg-surface-inset hover:text-ink border border-transparent',
            )
          }
        >
          {({ isActive }) => (
            <>
              <item.icon
                className={cn('shrink-0', isSublink ? 'size-3.5' : 'size-4')}
                aria-hidden="true"
              />
              {!isCollapsed ? <span className="flex-1 truncate">{label}</span> : null}
              {!isCollapsed && count > 0 ? (
                <span className="inline-flex items-center gap-1.5">
                  {item.to === paths.adminSupport ? (
                    <span aria-hidden="true" className="bg-critical-600 size-2 rounded-full" />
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
  }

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
          {PRIMARY_NAV_BEFORE_FINANCE.map((item) => renderLinkItem(item))}

          {/* Finance parent + sublinks */}
          <li>
            {isCollapsed ? (
              <NavLink
                to={paths.adminFinance}
                onClick={onNavigate}
                title={t('nav.admin.finance')}
                className={cn(
                  'group relative flex items-center justify-center rounded-md px-0 py-2 text-[0.8125rem] transition-colors duration-150',
                  isFinanceActive
                    ? 'bg-brand-700 text-ink-on-brand shadow-raised border border-transparent font-medium'
                    : 'text-ink-muted hover:bg-surface-inset hover:text-ink border border-transparent',
                )}
              >
                <Wallet className="size-4 shrink-0" aria-hidden="true" />
                {paymentCount > 0 ? (
                  <span
                    aria-hidden="true"
                    className="bg-critical-600 border-surface-muted absolute end-2 top-2 size-2 rounded-full border"
                  />
                ) : null}
              </NavLink>
            ) : (
              <>
                <button
                  type="button"
                  aria-expanded={financeOpen}
                  onClick={() => setFinanceOpen((prev) => !prev)}
                  className={cn(
                    'group relative flex w-full items-center gap-2.5 rounded-md border border-transparent px-2.5 py-2 text-start text-[0.8125rem] transition-colors duration-150',
                    isFinanceActive
                      ? 'text-ink font-semibold'
                      : 'text-ink-muted hover:bg-surface-inset hover:text-ink',
                  )}
                >
                  <Wallet className="size-4 shrink-0" aria-hidden="true" />
                  <span className="flex-1 truncate">{t('nav.admin.finance')}</span>
                  {!financeOpen && paymentCount > 0 ? (
                    <span className="bg-brand-50 text-brand-700 inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[0.625rem] font-semibold tabular-nums">
                      {paymentCount > 99 ? '99+' : paymentCount}
                    </span>
                  ) : null}
                  <ChevronDown
                    className={cn(
                      'text-ink-subtle size-3.5 shrink-0 transition-transform duration-150',
                      !financeOpen && '-rotate-90 rtl:rotate-90',
                    )}
                    aria-hidden="true"
                  />
                </button>
                {financeOpen ? (
                  <ul className="border-line mt-0.5 ms-4 space-y-0.5 border-s ps-2.5">
                    {FINANCE_SUB_ITEMS.map((subItem) => renderLinkItem(subItem, true))}
                  </ul>
                ) : null}
              </>
            )}
          </li>

          {PRIMARY_NAV_AFTER_FINANCE.map((item) => renderLinkItem(item))}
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
        <div
          className={cn(
            'flex items-center gap-2.5 p-1',
            isCollapsed && 'flex-col justify-center gap-2',
          )}
        >
          <span
            aria-hidden="true"
            className="bg-brand-100 text-brand-800 inline-flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
          >
            {initials}
          </span>
          {!isCollapsed ? (
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[0.8125rem] font-medium">{displayName}</span>
              <span className="text-ink-subtle block truncate text-xs">{t('nav.adminLabel')}</span>
            </span>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={t('common.signOut')}
            title={t('common.signOut')}
            onClick={() => {
              void signOut().then(() => {
                void navigate(paths.adminLogin, { replace: true })
              })
            }}
          >
            <LogOut className="size-4" aria-hidden="true" />
          </Button>
        </div>
      </div>
    </div>
  )
}
