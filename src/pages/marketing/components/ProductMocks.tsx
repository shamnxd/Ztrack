import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Bell,
  CalendarRange,
  CarFront,
  ChevronsUpDown,
  CreditCard,
  FileSignature,
  Landmark,
  LayoutDashboard,
  MapPinned,
  Plus,
  Settings,
  TrendingUp,
  Users,
  UsersRound,
  Wallet,
} from 'lucide-react'
import type { ComponentType } from 'react'

import previewAvatarUrl from '@/assets/preview-avatar.webp'
import { BrandMark } from '@/components/brand/Wordmark'
import { cn } from '@/lib/utils/cn'

/**
 * Hero product preview built from Ztrack's real sidebar navigation and
 * OverviewPage structure, rendered with illustrative sample metrics.
 */
const SIDEBAR_GROUPS: readonly {
  heading?: string
  items: readonly { label: string; active?: boolean; icon: ComponentType<{ className?: string }> }[]
}[] = [
  {
    items: [{ label: 'Overview', active: true, icon: LayoutDashboard }],
  },
  {
    heading: 'Operations',
    items: [
      { label: 'Rentals', icon: FileSignature },
      { label: 'Calendar', icon: CalendarRange },
      { label: 'Customers', icon: Users },
    ],
  },
  {
    heading: 'Fleet',
    items: [
      { label: 'Vehicles', icon: CarFront },
      { label: 'GPS tracking', icon: MapPinned },
    ],
  },
  {
    heading: 'Finance',
    items: [
      { label: 'Expenses', icon: Banknote },
      { label: 'Financing', icon: Landmark },
      { label: 'Reports', icon: TrendingUp },
    ],
  },
  {
    heading: 'Agency',
    items: [
      { label: 'Team', icon: UsersRound },
      { label: 'Billing', icon: CreditCard },
      { label: 'Settings', icon: Settings },
    ],
  },
]

const TODAY_ITEMS = [
  { label: 'Collecting today', value: '3', icon: ArrowUpRight, tone: 'text-info-600' },
  { label: 'Due back today', value: '2', icon: ArrowDownLeft, tone: 'text-brand-600' },
  { label: 'Past return time', value: '0', icon: AlertTriangle, tone: 'text-ink-subtle' },
  { label: 'Contracts owing money', value: '1', icon: Wallet, tone: 'text-caution-600' },
] as const

const FLEET_SEGMENTS = [
  { label: 'Available', count: 8, pct: '50%', bar: 'bg-positive-600', dot: 'bg-positive-600' },
  { label: 'Rented', count: 5, pct: '31%', bar: 'bg-info-600', dot: 'bg-info-600' },
  { label: 'Reserved', count: 2, pct: '13%', bar: 'bg-caution-600', dot: 'bg-caution-600' },
  { label: 'Maintenance', count: 1, pct: '6%', bar: 'bg-critical-600', dot: 'bg-critical-600' },
] as const

const SERIES_BARS = [
  { month: 'Jun', revenue: 52, expenses: 30 },
  { month: 'Jul', revenue: 64, expenses: 34 },
  { month: 'Aug', revenue: 58, expenses: 29 },
  { month: 'Sep', revenue: 72, expenses: 38 },
  { month: 'Oct', revenue: 80, expenses: 35 },
  { month: 'Nov', revenue: 90, expenses: 37 },
] as const

function MetricTile({ label, value, caption }: { label: string; value: string; caption: string }) {
  return (
    <div className="border-line bg-surface rounded-lg border px-3 py-2.5">
      <p className="text-ink-subtle text-[0.625rem] font-medium tracking-wide uppercase">{label}</p>
      <p className="text-ink mt-0.5 text-[0.9375rem] leading-5 font-semibold tabular-nums">
        {value}
      </p>
      <p className="text-ink-subtle mt-0.5 truncate text-[0.625rem]">{caption}</p>
    </div>
  )
}

export function OverviewMock() {
  return (
    <div
      className="bg-surface flex text-start"
      role="img"
      aria-label="Preview of the Ztrack Overview dashboard with navigation sidebar, today's operations, financial summary, fleet status, and revenue versus expenses chart"
    >
      {/* Full Ztrack sidebar matching AppShell + Sidebar */}
      <aside
        className="bg-surface-muted/85 border-line hidden w-52 shrink-0 flex-col border-e md:flex"
        aria-hidden="true"
      >
        <div className="flex h-12 items-center justify-between gap-2 px-3">
          <div className="flex min-w-0 items-center gap-2">
            <BrandMark className="size-5.5" />
            <div className="min-w-0">
              <p className="text-ink truncate text-[0.75rem] font-semibold">Northgate</p>
              <p className="text-ink-subtle truncate text-[0.625rem]">Owner</p>
            </div>
          </div>
          <ChevronsUpDown className="text-ink-subtle size-3 shrink-0" />
        </div>

        <div className="border-line flex-1 space-y-2.5 border-t px-2.5 py-2.5">
          {SIDEBAR_GROUPS.map((group, groupIndex) => (
            <div key={groupIndex} className="space-y-0.5">
              {group.heading ? (
                <p className="text-ink-subtle px-2 pt-0.5 text-[0.5625rem] font-semibold tracking-wider uppercase">
                  {group.heading}
                </p>
              ) : null}
              {group.items.map(({ label, active, icon: Icon }) => (
                <div
                  key={label}
                  className={cn(
                    'flex items-center gap-2 rounded-md px-2 py-1 text-[0.6875rem] font-medium',
                    active ? 'bg-brand-50 text-brand-700' : 'text-ink-muted',
                  )}
                >
                  <Icon className="size-3.5 shrink-0" />
                  <span className="truncate">{label}</span>
                </div>
              ))}
            </div>
          ))}
        </div>

        <div className="border-line flex items-center justify-between border-t px-3 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <img
              src={previewAvatarUrl}
              alt=""
              className="size-6 shrink-0 rounded-full object-cover"
            />
            <span className="text-ink truncate text-[0.6875rem] font-medium">Amara Diallo</span>
          </div>
          <Bell className="text-ink-subtle size-3.5 shrink-0" />
        </div>
      </aside>

      {/* Main Overview workspace matching OverviewPage */}
      <div className="bg-canvas/45 min-w-0 flex-1 p-4 pb-0 sm:p-6 sm:pb-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-ink text-base font-semibold">Overview</p>
            <p className="text-ink-subtle text-[0.75rem]">
              How Northgate Rentals is running right now.
            </p>
          </div>
          <div className="hidden items-center gap-2 sm:flex">
            <span className="border-line-strong bg-surface text-ink-muted rounded-md border px-2.5 py-1 text-[0.6875rem] font-medium">
              This month
            </span>
            <span className="bg-brand-700 text-ink-inverse inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[0.6875rem] font-medium">
              <Plus className="size-3" aria-hidden="true" />
              New rental
            </span>
          </div>
        </div>

        {/* Today strip */}
        <div className="border-line bg-surface mt-4 rounded-lg border">
          <div className="border-line flex items-center justify-between border-b px-3.5 py-2">
            <span className="text-ink text-[0.75rem] font-semibold">Today</span>
            <span className="text-ink-subtle text-[0.6875rem]">Monday, Dec 1</span>
          </div>
          <div className="divide-line grid grid-cols-2 divide-x divide-y sm:grid-cols-4 sm:divide-y-0">
            {TODAY_ITEMS.map(({ label, value, icon: Icon, tone }) => (
              <div key={label} className="px-3.5 py-2.5">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-ink-subtle truncate text-[0.625rem]">{label}</span>
                  <Icon className={cn('size-3 shrink-0', tone)} aria-hidden="true" />
                </div>
                <p className="text-ink mt-1 text-base font-semibold tabular-nums">{value}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Financial summary */}
        <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <MetricTile label="Revenue" value="$18,240" caption="Payments received" />
          <MetricTile label="Expenses" value="$4,120" caption="Costs recorded" />
          <MetricTile label="Operating result" value="$14,120" caption="Less recorded costs" />
          <MetricTile label="Outstanding" value="$1,450" caption="Open contracts" />
        </div>

        {/* Fleet status + counts */}
        <div className="mt-3 grid gap-2.5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
          <div className="border-line bg-surface rounded-lg border p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <p className="text-ink text-[0.75rem] font-semibold">Fleet status</p>
                <p className="text-ink-subtle text-[0.625rem]">16 vehicles in service</p>
              </div>
              <span className="border-line-strong text-ink-muted rounded border px-2 py-0.5 text-[0.625rem] font-medium">
                Open the fleet
              </span>
            </div>

            <div className="mt-3 flex h-2 gap-0.5 overflow-hidden">
              {FLEET_SEGMENTS.map((segment) => (
                <div
                  key={segment.label}
                  className={cn('h-full rounded-[2px]', segment.bar)}
                  style={{ width: segment.pct }}
                />
              ))}
            </div>

            <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1">
              {FLEET_SEGMENTS.map((segment) => (
                <span
                  key={segment.label}
                  className="text-ink-muted flex items-center gap-1.5 text-[0.625rem]"
                >
                  <span className={cn('size-1.5 rounded-full', segment.dot)} />
                  <span className="text-ink font-medium tabular-nums">{segment.count}</span>
                  <span>{segment.label}</span>
                </span>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <MetricTile label="Active contracts" value="5" caption="With a customer" />
            <MetricTile label="Upcoming pick-ups" value="3" caption="Not yet collected" />
          </div>
        </div>

        {/* Revenue and expenses chart — zero bottom corner radius */}
        <div className="border-line bg-surface mt-3 rounded-t-lg rounded-b-none border-x border-t border-b-0 px-4 pt-3.5 pb-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-ink text-[0.75rem] font-semibold">Revenue and expenses</p>
              <p className="text-ink-subtle text-[0.625rem]">Last 6 months by month</p>
            </div>
            <div className="flex items-center gap-4 text-[0.625rem]">
              <span className="text-ink-muted flex items-center gap-1.5">
                <span
                  className="size-2 rounded-full"
                  style={{ backgroundColor: 'var(--color-chart-revenue)' }}
                />
                Revenue ($96,420)
              </span>
              <span className="text-ink-muted flex items-center gap-1.5">
                <span
                  className="size-2 rounded-full"
                  style={{ backgroundColor: 'var(--color-chart-expenses)' }}
                />
                Expenses ($28,150)
              </span>
            </div>
          </div>

          <div className="mt-3 flex h-20 items-end gap-3 sm:gap-5">
            {SERIES_BARS.map((bar) => (
              <div key={bar.month} className="flex flex-1 flex-col items-center gap-1">
                <div className="flex h-14 w-full items-end gap-1">
                  <span
                    className="w-1/2 rounded-t-xs"
                    style={{
                      height: `${bar.revenue}%`,
                      backgroundColor: 'var(--color-chart-revenue)',
                    }}
                  />
                  <span
                    className="w-1/2 rounded-t-xs"
                    style={{
                      height: `${bar.expenses}%`,
                      backgroundColor: 'var(--color-chart-expenses)',
                    }}
                  />
                </div>
                <span className="text-ink-subtle text-[0.625rem]">{bar.month}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}
