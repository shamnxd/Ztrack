import { Check, ChevronDown, ChevronsUpDown, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { NotificationBell } from '@/features/notifications/components/NotificationBell'
import { isPlanFeatureEnabled } from '@/features/subscription/features'
import { useAgencySupportAlert } from '@/features/support/useSupportAlertWatcher'
import { useWorkspace } from '@/features/workspace/workspace-context'
import { ROLE_LABELS, can } from '@/lib/authz/permissions'
import { cn } from '@/lib/utils/cn'

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '../ui/DropdownMenu'
import { OrganizationAvatar } from './OrganizationAvatar'
import { ThemeToggle } from './ThemeToggle'
import { UserMenu } from './UserMenu'
import { navigationGroups } from './navigation'

export interface SidebarProps {
  isCollapsed: boolean
  onToggleCollapsed?: () => void
  /** Called after a navigation link is followed, so the mobile drawer can close. */
  onNavigate?: () => void
  className?: string
}

function isRouteActive(pathname: string, to: string): boolean {
  if (to === '/') return pathname === '/'
  return pathname === to || pathname.startsWith(`${to}/`)
}

export function Sidebar({ isCollapsed, onToggleCollapsed, onNavigate, className }: SidebarProps) {
  const { pathname } = useLocation()
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({})
  const { organization, memberships, membership, role, planLimits, switchOrganization } =
    useWorkspace()
  const supportUnreadCount = useAgencySupportAlert(
    organization?.id ?? null,
    isPlanFeatureEnabled(planLimits, 'support'),
  )

  const toggleGroup = (label: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [label]: !prev[label] }))
  }

  return (
    <div
      className={cn(
        'bg-surface-muted/80 border-line flex h-full flex-col border-e backdrop-blur-xl backdrop-saturate-150',
        isCollapsed ? 'w-[68px]' : 'w-[264px]',
        className,
      )}
    >
      {/* Agency identity + switcher */}
      <div
        className={cn(
          'flex h-14 shrink-0 items-center gap-1',
          isCollapsed ? 'justify-center px-2' : 'px-3',
        )}
      >
        {organization ? (
          memberships.length > 1 ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                className={cn(
                  'hover:bg-surface-inset flex min-w-0 items-center rounded-md p-1.5 transition-colors',
                  isCollapsed ? 'justify-center' : 'flex-1 gap-2.5 text-start',
                )}
                aria-label="Switch agency"
              >
                <OrganizationAvatar organization={organization} />
                {!isCollapsed && (
                  <>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[0.8125rem] font-semibold">
                        {organization.name}
                      </span>
                      <span className="text-ink-subtle block truncate text-[0.6875rem]">
                        {role ? ROLE_LABELS[role] : ''}
                      </span>
                    </span>
                    <ChevronsUpDown
                      className="text-ink-subtle size-3.5 shrink-0"
                      aria-hidden="true"
                    />
                  </>
                )}
              </DropdownMenuTrigger>

              <DropdownMenuContent align="start" className="w-64">
                <DropdownMenuLabel className="eyebrow">Your agencies</DropdownMenuLabel>
                {memberships.map((entry) => (
                  <DropdownMenuItem
                    key={entry.organization.id}
                    onSelect={() => switchOrganization(entry.organization.id)}
                  >
                    <OrganizationAvatar organization={entry.organization} size="sm" />
                    <span className="min-w-0 flex-1 truncate">{entry.organization.name}</span>
                    {entry.organization.id === organization.id ? (
                      <Check className="text-brand-600 size-4" aria-hidden="true" />
                    ) : null}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <div
              className={cn(
                'flex min-w-0 items-center p-1.5',
                isCollapsed ? 'justify-center' : 'flex-1 gap-2.5',
              )}
            >
              <OrganizationAvatar organization={organization} />
              {!isCollapsed && (
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[0.8125rem] font-semibold">
                    {organization.name}
                  </span>
                  <span className="text-ink-subtle block truncate text-[0.6875rem]">
                    {role ? ROLE_LABELS[role] : ''}
                  </span>
                </span>
              )}
            </div>
          )
        ) : null}

        {/*
          The bell sits between the agency identity and the collapse control,
          in the row that already exists. The desktop layout has no top header
          and does not grow one for this: a full-width bar for a single icon
          would cost every page a strip of vertical space.
        */}
        {organization && !isCollapsed ? <NotificationBell /> : null}
        {!isCollapsed ? <ThemeToggle variant="icon" className="hidden lg:inline-flex" /> : null}

        {onToggleCollapsed && !isCollapsed ? (
          <button
            type="button"
            onClick={onToggleCollapsed}
            className="text-ink-subtle hover:bg-surface-inset hover:text-ink shrink-0 rounded-md p-1.5 transition-colors"
            aria-label="Collapse sidebar"
          >
            <PanelLeftClose className="size-4" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-3 pb-3" aria-label="Main">
        {navigationGroups.map((group, groupIndex) => {
          const visibleItems = group.items.filter(
            (item) =>
              can(role, item.permission, membership?.permission_overrides) &&
              isPlanFeatureEnabled(planLimits, item.planFeature),
          )
          if (visibleItems.length === 0) return null

          const groupLabel = group.label
          const hasActiveItem = Boolean(
            groupLabel && visibleItems.some((item) => isRouteActive(pathname, item.to)),
          )
          const isGroupCollapsed =
            !isCollapsed &&
            Boolean(groupLabel) &&
            !hasActiveItem &&
            Boolean(collapsedGroups[groupLabel!])

          return (
            <div
              key={groupLabel ?? `group-${groupIndex}`}
              className={groupIndex === 0 ? '' : 'mt-3'}
            >
              {groupLabel && !isCollapsed ? (
                <button
                  type="button"
                  onClick={() => {
                    if (!hasActiveItem) toggleGroup(groupLabel)
                  }}
                  aria-expanded={!isGroupCollapsed}
                  title={hasActiveItem ? 'Active section stays open' : undefined}
                  className={cn(
                    'eyebrow flex w-full items-center justify-between rounded-md px-2.5 py-1 transition-colors',
                    hasActiveItem ? 'cursor-default' : 'hover:text-ink',
                  )}
                >
                  <span>{groupLabel}</span>
                  <ChevronDown
                    className={cn(
                      'size-3 shrink-0 transition-transform duration-150',
                      isGroupCollapsed && '-rotate-90',
                    )}
                    aria-hidden="true"
                  />
                </button>
              ) : null}
              {groupLabel && isCollapsed ? (
                <div className="bg-line mx-2 my-2 h-px" aria-hidden="true" />
              ) : null}

              {!isGroupCollapsed ? (
                <ul className="space-y-0.5">
                  {visibleItems.map((item) => {
                    const unreadCount = item.to === paths.support ? supportUnreadCount : 0
                    return (
                      <li key={item.to}>
                        <NavLink
                          to={item.to}
                          end={item.to === '/'}
                          onClick={onNavigate}
                          title={isCollapsed ? item.label : undefined}
                          className={({ isActive }) =>
                            cn(
                              'group relative flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[0.8125rem] transition-colors duration-150',
                              isCollapsed && 'justify-center px-0',
                              isActive
                                ? 'bg-brand-700 text-ink-inverse border border-transparent font-medium shadow-raised'
                                : 'text-ink-muted hover:bg-surface-inset hover:text-ink border border-transparent',
                            )
                          }
                        >
                          {({ isActive }) => (
                            <>
                              <item.icon className="size-4 shrink-0" aria-hidden="true" />
                              {!isCollapsed && (
                                <span className="flex-1 truncate">{item.label}</span>
                              )}
                              {!isCollapsed && unreadCount > 0 ? (
                                <span
                                  aria-label={`${unreadCount} unread support message${unreadCount === 1 ? '' : 's'}`}
                                  className="inline-flex items-center gap-1.5"
                                >
                                  <span
                                    aria-hidden="true"
                                    className="bg-critical-600 size-2 rounded-full"
                                  />
                                  <span
                                    className={cn(
                                      'inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[0.625rem] font-semibold tabular-nums',
                                      isActive
                                        ? 'bg-white/20 text-white'
                                        : 'bg-critical-600 text-white',
                                    )}
                                  >
                                    {unreadCount > 99 ? '99+' : unreadCount}
                                  </span>
                                </span>
                              ) : null}
                              {isCollapsed && unreadCount > 0 ? (
                                <span
                                  aria-hidden="true"
                                  className="bg-critical-600 border-surface-muted absolute end-2 top-2 size-2 rounded-full border"
                                />
                              ) : null}
                              {!isCollapsed && !item.isAvailable ? (
                                // A quiet marker, not a badge: the section is reachable
                                // and explains itself on arrival.
                                <span
                                  className="bg-ink-subtle/40 size-1.5 shrink-0 rounded-full"
                                  aria-hidden="true"
                                />
                              ) : null}
                            </>
                          )}
                        </NavLink>
                      </li>
                    )
                  })}
                </ul>
              ) : null}
            </div>
          )
        })}
      </nav>

      {/* Collapse control when collapsed, then the account menu */}
      <div className="border-line space-y-1 border-t p-3">
        {isCollapsed && organization ? <NotificationBell isCompact className="mx-auto" /> : null}

        {onToggleCollapsed && isCollapsed ? (
          <div className="flex flex-col gap-1">
            <ThemeToggle variant="icon" className="hidden w-full lg:inline-flex" />
            <button
              type="button"
              onClick={onToggleCollapsed}
              className="text-ink-subtle hover:bg-surface-inset hover:text-ink flex w-full items-center justify-center rounded-md p-2 transition-colors"
              aria-label="Expand sidebar"
            >
              <PanelLeftOpen className="size-4" aria-hidden="true" />
            </button>
          </div>
        ) : null}

        <UserMenu isCollapsed={isCollapsed} />
      </div>
    </div>
  )
}
