import {
  ArrowDownLeft,
  ArrowRightLeft,
  ArrowUpRight,
  Banknote,
  CalendarRange,
  CarFront,
  Check,
  ChevronRight,
  ChevronsUpDown,
  ClipboardCheck,
  CreditCard,
  FileSignature,
  FileSpreadsheet,
  FileText,
  Landmark,
  Languages,
  LifeBuoy,
  LogOut,
  MapPinned,
  Moon,
  Receipt,
  ReceiptText,
  Settings,
  ShieldCheck,
  Sun,
  TrendingUp,
  UserCheck,
  Users,
  UsersRound,
  Wrench,
} from 'lucide-react'
import { type ComponentType, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { prefetchRoute } from '@/app/routes/prefetch'
import { LanguageSwitcher } from '@/components/layout/LanguageSwitcher'
import { OrganizationAvatar } from '@/components/layout/OrganizationAvatar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/DropdownMenu'
import { useAuth } from '@/features/auth/auth-context'
import { useAllVehicleDocuments } from '@/features/fleet-ops/queries'
import { isPlanFeatureEnabled, type PlanFeatureKey } from '@/features/subscription/features'
import { useAgencySupportAlert } from '@/features/support/useSupportAlertWatcher'
import { useOrganizationSettings } from '@/features/workspace/useOrganizationSettings'
import { useWorkspace } from '@/features/workspace/workspace-context'
import { ROLE_LABELS, type Permission, can } from '@/lib/authz/permissions'
import { DEFAULT_COMPLIANCE_LEAD_DAYS, evaluateCompliance } from '@/lib/compliance/expiry'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { setThemePreference, useThemePreference } from '@/lib/theme/theme'
import { cn } from '@/lib/utils/cn'

interface QuickShortcut {
  readonly label: string
  readonly to: string
  readonly icon: ComponentType<{ className?: string }>
  readonly visible: boolean
}

interface MoreRow {
  readonly label: string
  readonly to: string
  readonly icon: ComponentType<{ className?: string }>
  readonly permission: Permission
  readonly planFeature?: PlanFeatureKey
  readonly badgeCount?: number
  readonly badgeTone?: 'caution' | 'critical' | 'info'
}

/**
 * Mobile "More" hub (`21 · More` & `22 · More · scrolled`) housing the agency
 * card/switcher, 4 quick shortcuts, grouped feature modules, quick appearance/
 * language controls, and sign out.
 */
export function MorePage() {
  const { t } = useAppTranslation()
  const navigate = useNavigate()
  const { user, signOut } = useAuth()
  const themePreference = useThemePreference()
  const {
    organization,
    memberships,
    membership,
    role,
    planLimits,
    isSubscriptionExpired,
    switchOrganization,
  } = useWorkspace()
  const { data: settings } = useOrganizationSettings()
  const [signingOut, setSigningOut] = useState(false)

  const overrides = membership?.permission_overrides
  const hasCompliance = isPlanFeatureEnabled(planLimits, 'compliance')
  const docsQuery = useAllVehicleDocuments()
  const complianceSummary = useMemo(() => {
    if (!hasCompliance) return { expired: 0, soon: 0 }
    const timeZone = organization?.time_zone ?? 'UTC'
    const leadDays = settings?.compliance_reminder_lead_days ?? DEFAULT_COMPLIANCE_LEAD_DAYS
    let expired = 0
    let soon = 0
    for (const doc of docsQuery.data ?? []) {
      const state = evaluateCompliance(doc.expires_on, { timeZone, leadDays }).state
      if (state === 'expired') expired += 1
      else if (state === 'due-soon') soon += 1
    }
    return { expired, soon }
  }, [
    hasCompliance,
    docsQuery.data,
    organization?.time_zone,
    settings?.compliance_reminder_lead_days,
  ])
  const complianceBadge = complianceSummary.expired + complianceSummary.soon
  const supportUnreadCount = useAgencySupportAlert(
    organization?.id ?? null,
    isPlanFeatureEnabled(planLimits, 'support'),
  )

  const metadata = user?.user_metadata as { full_name?: unknown } | undefined
  const fullName = typeof metadata?.full_name === 'string' ? metadata.full_name.trim() : ''
  const actorName = fullName || user?.email || t('common.yourAccount')
  const roleLabel = role ? (ROLE_LABELS[role] ?? role) : ''

  const quickShortcuts: readonly QuickShortcut[] = [
    {
      label: t('nav.items.customers'),
      to: paths.customers,
      icon: Users,
      visible: !isSubscriptionExpired && can(role, 'customers.view', overrides),
    },
    {
      label: t('nav.items.vehicles'),
      to: paths.vehicles,
      icon: CarFront,
      visible: !isSubscriptionExpired && can(role, 'vehicles.view', overrides),
    },
    {
      label: t('nav.items.calendar'),
      to: paths.calendar,
      icon: CalendarRange,
      visible:
        !isSubscriptionExpired &&
        can(role, 'rentals.view', overrides) &&
        isPlanFeatureEnabled(planLimits, 'calendar'),
    },
    {
      label: t('nav.items.reports'),
      to: paths.reports,
      icon: TrendingUp,
      visible:
        !isSubscriptionExpired &&
        can(role, 'reports.view', overrides) &&
        isPlanFeatureEnabled(planLimits, 'reports'),
    },
  ].filter((item) => item.visible)

  const operationsRows = (
    [
      {
        label: t('nav.items.agreements'),
        to: paths.agreements,
        icon: FileSignature,
        permission: 'rentals.view',
      },
      {
        label: t('nav.items.quotations'),
        to: paths.quotations,
        icon: FileSpreadsheet,
        permission: 'rentals.view',
        planFeature: 'quotations',
      },
      {
        label: t('nav.items.vehicleMovements'),
        to: paths.vehicleMovements,
        icon: ArrowRightLeft,
        permission: 'vehicles.view',
      },
      {
        label: t('nav.items.tollsFines'),
        to: paths.tollsFines,
        icon: ReceiptText,
        permission: 'tolls.view',
        planFeature: 'tolls_and_fines',
      },
      {
        label: t('nav.items.drivers'),
        to: paths.drivers,
        icon: UserCheck,
        permission: 'drivers.view',
        planFeature: 'drivers',
      },
      {
        label: t('nav.items.maintenance'),
        to: paths.maintenance,
        icon: Wrench,
        permission: 'maintenance.view',
        planFeature: 'maintenance',
      },
      {
        label: t('nav.items.compliance'),
        to: paths.compliance,
        icon: ClipboardCheck,
        permission: 'vehicles.view',
        planFeature: 'compliance',
        badgeCount: complianceBadge,
        badgeTone: complianceSummary.expired > 0 ? 'critical' : 'caution',
      },
      {
        label: t('nav.items.gpsTracking'),
        to: paths.gpsTracking,
        icon: MapPinned,
        permission: 'gps.view',
        planFeature: 'gps_tracking',
      },
    ] satisfies readonly MoreRow[]
  ).filter(
    (row) =>
      !isSubscriptionExpired &&
      can(role, row.permission, overrides) &&
      isPlanFeatureEnabled(planLimits, row.planFeature),
  )

  const moneyRows = (
    [
      {
        label: t('nav.items.invoices'),
        to: paths.invoices,
        icon: FileText,
        permission: 'invoices.view',
        planFeature: 'invoices',
      },
      {
        label: t('nav.items.receipts'),
        to: paths.receipts,
        icon: Receipt,
        permission: 'payments.view',
        planFeature: 'finance_receipts',
      },
      {
        label: t('nav.items.receivables'),
        to: paths.receivables,
        icon: ArrowDownLeft,
        permission: 'payments.view',
        planFeature: 'accounts_receivable',
      },
      {
        label: t('nav.items.deposits'),
        to: paths.deposits,
        icon: ShieldCheck,
        permission: 'payments.view',
        planFeature: 'security_deposits',
      },
      {
        label: t('nav.items.expenses'),
        to: paths.expenses,
        icon: Banknote,
        permission: 'expenses.view',
        planFeature: 'expenses',
      },
      {
        label: t('nav.items.payables'),
        to: paths.payables,
        icon: ArrowUpRight,
        permission: 'payables.view',
        planFeature: 'accounts_payable',
      },
      {
        label: t('nav.items.financing'),
        to: paths.financing,
        icon: Landmark,
        permission: 'financing.view',
        planFeature: 'financing',
      },
    ] satisfies readonly MoreRow[]
  ).filter(
    (row) =>
      !isSubscriptionExpired &&
      can(role, row.permission, overrides) &&
      isPlanFeatureEnabled(planLimits, row.planFeature),
  )

  const businessRows = (
    [
      {
        label: t('nav.items.team'),
        to: paths.team,
        icon: UsersRound,
        permission: 'team.view',
      },
      {
        label: t('nav.items.billing'),
        to: paths.billing,
        icon: CreditCard,
        permission: 'billing.manage',
      },
      {
        label: t('nav.items.settings'),
        to: paths.settings,
        icon: Settings,
        permission: 'organization.view',
      },
      {
        label: t('nav.items.support'),
        to: paths.support,
        icon: LifeBuoy,
        permission: 'organization.view',
        planFeature: 'support',
        badgeCount: supportUnreadCount,
        badgeTone: 'info',
      },
    ] satisfies readonly MoreRow[]
  ).filter(
    (row) =>
      can(role, row.permission, overrides) &&
      isPlanFeatureEnabled(planLimits, row.planFeature) &&
      (!isSubscriptionExpired || row.to === paths.billing || row.to === paths.support),
  )

  const handleSignOut = () => {
    setSigningOut(true)
    void signOut().then(() => {
      void navigate(paths.signIn, { replace: true })
    })
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4.5 pb-6">
      <h1 className="text-ink px-1 text-[32px] font-bold tracking-[-0.025em] leading-[1.15]">
        {t('common.more')}
      </h1>

      {/* Agency switcher / summary card */}
      {organization ? (
        memberships.length > 1 ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="mobile-v2-card flex w-full items-center gap-3 px-4 py-3.5 text-start transition-transform active:scale-[0.99]"
              >
                <OrganizationAvatar
                  organization={organization}
                  size="md"
                  className="size-12 rounded-[14px]"
                />
                <div className="min-w-0 flex-1">
                  <p className="text-ink truncate text-[17px] font-bold">{organization.name}</p>
                  <p className="text-ink-muted truncate text-[13.5px]">
                    {actorName}
                    {roleLabel ? ` · ${roleLabel}` : ''}
                  </p>
                </div>
                <ChevronsUpDown className="text-ink-subtle size-4.5 shrink-0" aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72">
              <DropdownMenuLabel>{t('nav.switchAgency')}</DropdownMenuLabel>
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
          <Link
            to={paths.settings}
            className="mobile-v2-card flex w-full items-center gap-3 px-4 py-3.5 transition-transform active:scale-[0.99]"
          >
            <OrganizationAvatar
              organization={organization}
              size="md"
              className="size-12 rounded-[14px]"
            />
            <div className="min-w-0 flex-1">
              <p className="text-ink truncate text-[17px] font-bold">{organization.name}</p>
              <p className="text-ink-muted truncate text-[13.5px]">
                {actorName}
                {roleLabel ? ` · ${roleLabel}` : ''}
              </p>
            </div>
            <ChevronRight
              className="text-ink-subtle size-4.5 shrink-0 rtl:rotate-180"
              aria-hidden="true"
            />
          </Link>
        )
      ) : null}

      {/* 4 quick shortcut tiles */}
      {quickShortcuts.length > 0 ? (
        <div className="grid grid-cols-4 gap-2">
          {quickShortcuts.map((item) => {
            const Icon = item.icon
            return (
              <Link
                key={item.to}
                to={item.to}
                onTouchStart={() => prefetchRoute(item.to)}
                className="flex flex-col items-center gap-1.5"
              >
                <span className="mobile-v2-card text-brand-600 flex size-13 items-center justify-center rounded-[16px]">
                  <Icon className="size-5.5" aria-hidden="true" />
                </span>
                <span className="text-ink-muted max-w-full truncate text-center text-[12px] font-medium">
                  {item.label}
                </span>
              </Link>
            )
          })}
        </div>
      ) : null}

      <MoreSection
        title={t('nav.groups.dispatch', { defaultValue: 'Operations' })}
        rows={operationsRows}
      />
      <MoreSection title={t('nav.groups.finance', { defaultValue: 'Money' })} rows={moneyRows} />
      <MoreSection
        title={t('nav.groups.agency', { defaultValue: 'Business' })}
        rows={businessRows}
      />

      {/* Quick preferences */}
      <section className="space-y-2">
        <p className="text-ink-subtle px-1 text-[12px] font-semibold tracking-wider uppercase">
          {t('nav.mobile.preferences', { defaultValue: 'Preferences' })}
        </p>
        <div className="mobile-v2-card divide-line divide-y overflow-hidden">
          <button
            type="button"
            onClick={() => setThemePreference(themePreference === 'dark' ? 'light' : 'dark')}
            className="hover:bg-surface-muted flex min-h-13 w-full items-center gap-3 px-4 py-2.5 text-start transition-colors"
          >
            <span className="bg-surface-muted text-brand-600 flex size-9 shrink-0 items-center justify-center rounded-[10px]">
              {themePreference === 'dark' ? (
                <Sun className="size-4.5" aria-hidden="true" />
              ) : (
                <Moon className="size-4.5" aria-hidden="true" />
              )}
            </span>
            <span className="text-ink flex-1 text-[15.5px] font-semibold">
              {t('settings.appearance.title', { defaultValue: 'Appearance' })}
            </span>
            <span className="text-ink-subtle text-[14px]">
              {themePreference === 'dark' ? t('common.themeDark') : t('common.themeLight')}
            </span>
          </button>

          <div className="flex min-h-13 items-center justify-between gap-3 px-4 py-2">
            <div className="flex items-center gap-3">
              <span className="bg-surface-muted text-brand-600 flex size-9 shrink-0 items-center justify-center rounded-[10px]">
                <Languages className="size-4.5" aria-hidden="true" />
              </span>
              <span className="text-ink text-[15.5px] font-semibold">
                {t('common.language', { defaultValue: 'Language' })}
              </span>
            </div>
            <LanguageSwitcher />
          </div>
        </div>
      </section>

      {/* Sign out */}
      <div className="mobile-v2-card divide-line divide-y overflow-hidden">
        <button
          type="button"
          disabled={signingOut}
          onClick={handleSignOut}
          className="hover:bg-surface-muted text-critical-600 flex min-h-13 w-full items-center gap-3 px-4 py-2.5 text-start transition-colors disabled:opacity-50"
        >
          <span className="bg-critical-50 text-critical-600 flex size-9 shrink-0 items-center justify-center rounded-[10px]">
            <LogOut className="size-4.5" aria-hidden="true" />
          </span>
          <span className="flex-1 text-[15.5px] font-semibold">{t('common.signOut')}</span>
        </button>
      </div>
    </div>
  )
}

function MoreSection({
  title,
  rows,
}: {
  readonly title: string
  readonly rows: readonly MoreRow[]
}) {
  if (rows.length === 0) return null
  return (
    <section className="space-y-2">
      <p className="text-ink-subtle px-1 text-[12px] font-semibold tracking-wider uppercase">
        {title}
      </p>
      <div className="mobile-v2-card divide-line divide-y overflow-hidden">
        {rows.map((row) => {
          const Icon = row.icon
          return (
            <Link
              key={row.to}
              to={row.to}
              onTouchStart={() => prefetchRoute(row.to)}
              className="hover:bg-surface-muted flex min-h-13 items-center gap-3 px-4 py-2.5 transition-colors"
            >
              <span className="bg-surface-muted text-ink-muted flex size-9 shrink-0 items-center justify-center rounded-[10px]">
                <Icon className="size-4.5" aria-hidden="true" />
              </span>
              <span className="text-ink min-w-0 flex-1 truncate text-[15.5px] font-semibold">
                {row.label}
              </span>
              {row.badgeCount && row.badgeCount > 0 ? (
                <span
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12.5px] font-semibold',
                    row.badgeTone === 'critical'
                      ? 'bg-critical-50 text-critical-700'
                      : row.badgeTone === 'info'
                        ? 'bg-brand-50 text-brand-700'
                        : 'bg-caution-50 text-caution-700',
                  )}
                >
                  <span
                    className={cn(
                      'size-1.5 rounded-full',
                      row.badgeTone === 'critical'
                        ? 'bg-critical-600'
                        : row.badgeTone === 'info'
                          ? 'bg-brand-600'
                          : 'bg-caution-600',
                    )}
                    aria-hidden="true"
                  />
                  {row.badgeCount}
                </span>
              ) : null}
              <ChevronRight
                className="text-ink-subtle size-4 shrink-0 rtl:rotate-180"
                aria-hidden="true"
              />
            </Link>
          )
        })}
      </div>
    </section>
  )
}
