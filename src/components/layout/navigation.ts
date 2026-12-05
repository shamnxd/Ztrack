import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  CalendarRange,
  CarFront,
  ClipboardCheck,
  CreditCard,
  FileSignature,
  FileText,
  Landmark,
  LayoutDashboard,
  LifeBuoy,
  MapPinned,
  ReceiptText,
  Settings,
  ShieldCheck,
  TrendingUp,
  UserCheck,
  Users,
  UsersRound,
  Wrench,
} from 'lucide-react'
import type { ComponentType } from 'react'

import { paths } from '@/app/routes/paths'
import type { PlanFeatureKey } from '@/features/subscription/features'
import type { Permission } from '@/lib/authz/permissions'

export interface NavigationItem {
  readonly label: string
  readonly to: string
  readonly icon: ComponentType<{ className?: string }>
  /** Hides the entry when the member's role could not use it anyway. */
  readonly permission: Permission
  /** Optional plan toggle gating access to this module. */
  readonly planFeature?: PlanFeatureKey
  /** False while the module is still being built; the route renders an explanatory screen. */
  readonly isAvailable: boolean
}

export interface NavigationGroup {
  /** Omitted for the first group so high-frequency summary links sit on their own. */
  readonly label?: string
  readonly items: readonly NavigationItem[]
}

export const navigationGroups: readonly NavigationGroup[] = [
  {
    items: [
      {
        label: 'Overview',
        to: paths.overview,
        icon: LayoutDashboard,
        permission: 'organization.view',
        isAvailable: true,
      },
      {
        label: 'Reports',
        to: paths.reports,
        icon: TrendingUp,
        permission: 'reports.view',
        planFeature: 'reports',
        isAvailable: true,
      },
    ],
  },
  {
    label: 'Dispatch',
    items: [
      {
        label: 'Rentals',
        to: paths.rentals,
        icon: FileSignature,
        permission: 'rentals.view',
        isAvailable: true,
      },
      {
        label: 'Calendar',
        to: paths.calendar,
        icon: CalendarRange,
        permission: 'rentals.view',
        planFeature: 'calendar',
        isAvailable: true,
      },
      {
        label: 'Tolls & fines',
        to: paths.tollsFines,
        icon: ReceiptText,
        permission: 'tolls.view',
        planFeature: 'tolls_and_fines',
        isAvailable: true,
      },
    ],
  },
  {
    label: 'People',
    items: [
      {
        label: 'Customers',
        to: paths.customers,
        icon: Users,
        permission: 'customers.view',
        isAvailable: true,
      },
      {
        label: 'Drivers',
        to: paths.drivers,
        icon: UserCheck,
        permission: 'drivers.view',
        planFeature: 'drivers',
        isAvailable: true,
      },
    ],
  },
  {
    label: 'Fleet',
    items: [
      {
        label: 'Vehicles',
        to: paths.vehicles,
        icon: CarFront,
        permission: 'vehicles.view',
        isAvailable: true,
      },
      {
        label: 'Maintenance',
        to: paths.maintenance,
        icon: Wrench,
        permission: 'maintenance.view',
        planFeature: 'maintenance',
        isAvailable: true,
      },
      {
        label: 'Compliance',
        to: paths.compliance,
        icon: ClipboardCheck,
        permission: 'vehicles.view',
        planFeature: 'compliance',
        isAvailable: true,
      },
      {
        label: 'GPS tracking',
        to: paths.gpsTracking,
        icon: MapPinned,
        permission: 'gps.view',
        planFeature: 'gps_tracking',
        isAvailable: true,
      },
    ],
  },
  {
    label: 'Finance',
    items: [
      {
        label: 'Invoices',
        to: paths.invoices,
        icon: FileText,
        permission: 'invoices.view',
        planFeature: 'invoices',
        isAvailable: true,
      },
      {
        label: 'Receivables (AR)',
        to: paths.receivables,
        icon: ArrowDownLeft,
        permission: 'payments.view',
        planFeature: 'accounts_receivable',
        isAvailable: true,
      },
      {
        label: 'Security deposits',
        to: paths.deposits,
        icon: ShieldCheck,
        permission: 'payments.view',
        planFeature: 'security_deposits',
        isAvailable: true,
      },
      {
        label: 'Expenses',
        to: paths.expenses,
        icon: Banknote,
        permission: 'expenses.view',
        planFeature: 'expenses',
        isAvailable: true,
      },
      {
        label: 'Payables (AP)',
        to: paths.payables,
        icon: ArrowUpRight,
        permission: 'payables.view',
        planFeature: 'accounts_payable',
        isAvailable: true,
      },
      {
        label: 'Financing',
        to: paths.financing,
        icon: Landmark,
        permission: 'financing.view',
        planFeature: 'financing',
        isAvailable: true,
      },
    ],
  },
  {
    label: 'Agency',
    items: [
      {
        label: 'Team',
        to: paths.team,
        icon: UsersRound,
        permission: 'team.view',
        isAvailable: true,
      },
      {
        label: 'Billing',
        to: paths.billing,
        icon: CreditCard,
        permission: 'billing.manage',
        isAvailable: true,
      },
      {
        label: 'Help & support',
        to: paths.support,
        icon: LifeBuoy,
        permission: 'organization.view',
        planFeature: 'support',
        isAvailable: true,
      },
      {
        label: 'Settings',
        to: paths.settings,
        icon: Settings,
        permission: 'organization.view',
        isAvailable: true,
      },
    ],
  },
]
