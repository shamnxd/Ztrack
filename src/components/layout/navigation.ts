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
  History,
  Landmark,
  LayoutDashboard,
  LifeBuoy,
  MapPinned,
  Receipt,
  ReceiptText,
  Route,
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
  readonly labelKey: string
  readonly to: string
  readonly icon: ComponentType<{ className?: string; strokeWidth?: number }>
  /** Vibrant icon badge hue used by the Chroma iOS theme. */
  readonly iconColor: string
  /** Optional search aliases so sidebar filtering finds related terms quickly. */
  readonly keywords?: readonly string[]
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
  readonly labelKey?: string
  readonly items: readonly NavigationItem[]
}

export const navigationGroups: readonly NavigationGroup[] = [
  {
    items: [
      {
        label: 'Overview',
        labelKey: 'nav.items.overview',
        to: paths.overview,
        icon: LayoutDashboard,
        iconColor: '#0066ff',
        keywords: ['dashboard', 'home', 'summary', 'today'],
        permission: 'organization.view',
        isAvailable: true,
      },
      {
        label: 'Reports',
        labelKey: 'nav.items.reports',
        to: paths.reports,
        icon: TrendingUp,
        iconColor: '#5856d6',
        keywords: ['analytics', 'utilization', 'profit', 'revenue'],
        permission: 'reports.view',
        planFeature: 'reports',
        isAvailable: true,
      },
    ],
  },
  {
    label: 'Dispatch',
    labelKey: 'nav.groups.dispatch',
    items: [
      {
        label: 'Rentals',
        labelKey: 'nav.items.rentals',
        to: paths.rentals,
        icon: FileSignature,
        iconColor: '#6d4aff',
        keywords: ['bookings', 'contracts', 'reservations', 'trips'],
        permission: 'rentals.view',
        isAvailable: true,
      },
      {
        label: 'Agreements',
        labelKey: 'nav.items.agreements',
        to: paths.agreements,
        icon: FileText,
        iconColor: '#0ea5e9',
        keywords: ['contracts', 'agreements', 'pdf', 'signed', 'rental agreement'],
        permission: 'rentals.view',
        isAvailable: true,
      },
      {
        label: 'Calendar',
        labelKey: 'nav.items.calendar',
        to: paths.calendar,
        icon: CalendarRange,
        iconColor: '#ef4444',
        keywords: ['schedule', 'timeline', 'availability'],
        permission: 'rentals.view',
        planFeature: 'calendar',
        isAvailable: true,
      },
      {
        label: 'Tolls & fines',
        labelKey: 'nav.items.tollsFines',
        to: paths.tollsFines,
        icon: ReceiptText,
        iconColor: '#f97316',
        keywords: ['fastag', 'challan', 'penalties', 'tickets'],
        permission: 'tolls.view',
        planFeature: 'tolls_and_fines',
        isAvailable: true,
      },
      {
        label: 'Vehicle movements',
        labelKey: 'nav.items.vehicleMovements',
        to: paths.vehicleMovements,
        icon: History,
        iconColor: '#14b8a6',
        keywords: ['movements', 'fines', 'rentals', 'non revenue', 'history', 'audit', 'traffic'],
        permission: 'vehicles.view',
        isAvailable: true,
      },
      {
        label: 'Non-revenue movements',
        labelKey: 'nav.items.nonRevenueMovements',
        to: paths.movements,
        icon: Route,
        iconColor: '#06b6d4',
        keywords: ['personal', 'staff', 'workshop', 'internal', 'non revenue', 'usage'],
        permission: 'movements.view',
        planFeature: 'non_revenue_movements',
        isAvailable: true,
      },
    ],
  },
  {
    label: 'People',
    labelKey: 'nav.groups.people',
    items: [
      {
        label: 'Customers',
        labelKey: 'nav.items.customers',
        to: paths.customers,
        icon: Users,
        iconColor: '#f43f5e',
        keywords: ['clients', 'renters', 'companies', 'kyc'],
        permission: 'customers.view',
        isAvailable: true,
      },
      {
        label: 'Drivers',
        labelKey: 'nav.items.drivers',
        to: paths.drivers,
        icon: UserCheck,
        iconColor: '#9333ea',
        keywords: ['chauffeurs', 'staff', 'license', 'licence'],
        permission: 'drivers.view',
        planFeature: 'drivers',
        isAvailable: true,
      },
    ],
  },
  {
    label: 'Fleet',
    labelKey: 'nav.groups.fleet',
    items: [
      {
        label: 'Vehicles',
        labelKey: 'nav.items.vehicles',
        to: paths.vehicles,
        icon: CarFront,
        iconColor: '#0ea5e9',
        keywords: ['cars', 'fleet', 'plates'],
        permission: 'vehicles.view',
        isAvailable: true,
      },
      {
        label: 'Maintenance',
        labelKey: 'nav.items.maintenance',
        to: paths.maintenance,
        icon: Wrench,
        iconColor: '#64748b',
        keywords: ['service', 'repair', 'workshop', 'garage'],
        permission: 'maintenance.view',
        planFeature: 'maintenance',
        isAvailable: true,
      },
      {
        label: 'Compliance',
        labelKey: 'nav.items.compliance',
        to: paths.compliance,
        icon: ClipboardCheck,
        iconColor: '#10b981',
        keywords: ['insurance', 'permit', 'registration', 'expiry', 'documents'],
        permission: 'vehicles.view',
        planFeature: 'compliance',
        isAvailable: true,
      },
      {
        label: 'GPS tracking',
        labelKey: 'nav.items.gpsTracking',
        to: paths.gpsTracking,
        icon: MapPinned,
        iconColor: '#16a34a',
        keywords: ['map', 'telemetry', 'location', 'traccar'],
        permission: 'gps.view',
        planFeature: 'gps_tracking',
        isAvailable: true,
      },
    ],
  },
  {
    label: 'Finance',
    labelKey: 'nav.groups.finance',
    items: [
      {
        label: 'Invoices',
        labelKey: 'nav.items.invoices',
        to: paths.invoices,
        icon: FileText,
        iconColor: '#0284c7',
        keywords: ['gst', 'tax', 'credit note', 'billing'],
        permission: 'invoices.view',
        planFeature: 'invoices',
        isAvailable: true,
      },
      {
        label: 'Receipts',
        labelKey: 'nav.items.receipts',
        to: paths.receipts,
        icon: Receipt,
        iconColor: '#16a34a',
        keywords: ['payment receipt', 'voucher', 'cash', 'received'],
        permission: 'payments.view',
        planFeature: 'finance_receipts',
        isAvailable: true,
      },
      {
        label: 'Receivables (AR)',
        labelKey: 'nav.items.receivables',
        to: paths.receivables,
        icon: ArrowDownLeft,
        iconColor: '#2563eb',
        keywords: ['overdue', 'collections', 'aging', 'balance'],
        permission: 'payments.view',
        planFeature: 'accounts_receivable',
        isAvailable: true,
      },
      {
        label: 'Security deposits',
        labelKey: 'nav.items.deposits',
        to: paths.deposits,
        icon: ShieldCheck,
        iconColor: '#0d9488',
        keywords: ['held', 'refunds', 'ledger'],
        permission: 'payments.view',
        planFeature: 'security_deposits',
        isAvailable: true,
      },
      {
        label: 'Expenses',
        labelKey: 'nav.items.expenses',
        to: paths.expenses,
        icon: Banknote,
        iconColor: '#ea580c',
        keywords: ['costs', 'fuel', 'spending', 'overhead'],
        permission: 'expenses.view',
        planFeature: 'expenses',
        isAvailable: true,
      },
      {
        label: 'Payables (AP)',
        labelKey: 'nav.items.payables',
        to: paths.payables,
        icon: ArrowUpRight,
        iconColor: '#e11d48',
        keywords: ['vendor bills', 'suppliers', 'payouts'],
        permission: 'payables.view',
        planFeature: 'accounts_payable',
        isAvailable: true,
      },
      {
        label: 'Financing',
        labelKey: 'nav.items.financing',
        to: paths.financing,
        icon: Landmark,
        iconColor: '#4f46e5',
        keywords: ['loans', 'emi', 'lenders', 'lease'],
        permission: 'financing.view',
        planFeature: 'financing',
        isAvailable: true,
      },
    ],
  },
  {
    label: 'Agency',
    labelKey: 'nav.groups.agency',
    items: [
      {
        label: 'Team',
        labelKey: 'nav.items.team',
        to: paths.team,
        icon: UsersRound,
        iconColor: '#7c3aed',
        keywords: ['members', 'roles', 'invites', 'permissions'],
        permission: 'team.view',
        isAvailable: true,
      },
      {
        label: 'Billing',
        labelKey: 'nav.items.billing',
        to: paths.billing,
        icon: CreditCard,
        iconColor: '#0071e3',
        keywords: ['plan', 'subscription', 'limits'],
        permission: 'billing.manage',
        isAvailable: true,
      },
      {
        label: 'Help & support',
        labelKey: 'nav.items.support',
        to: paths.support,
        icon: LifeBuoy,
        iconColor: '#0891b2',
        keywords: ['tickets', 'contact', 'help'],
        permission: 'organization.view',
        planFeature: 'support',
        isAvailable: true,
      },
      {
        label: 'Settings',
        labelKey: 'nav.items.settings',
        to: paths.settings,
        icon: Settings,
        iconColor: '#6b7280',
        keywords: ['appearance', 'themes', 'logo', 'currency', 'preferences'],
        permission: 'organization.view',
        isAvailable: true,
      },
    ],
  },
]
