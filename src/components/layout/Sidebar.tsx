import {
  Check,
  ChevronDown,
  ChevronsUpDown,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  X,
} from 'lucide-react'
import { useRef, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { prefetchRoute } from '@/app/routes/prefetch'
import { NotificationBell } from '@/features/notifications/components/NotificationBell'
import { isPlanFeatureEnabled } from '@/features/subscription/features'
import { useAgencySupportAlert } from '@/features/support/useSupportAlertWatcher'
import { useWorkspace } from '@/features/workspace/workspace-context'
import { ROLE_LABELS, can } from '@/lib/authz/permissions'
import { matchesArabicSearch } from '@/lib/i18n/arabic'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { type ThemeStyle, useThemeStyle } from '@/lib/theme/theme'
import { cn } from '@/lib/utils/cn'

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '../ui/DropdownMenu'
import { LanguageSwitcher } from './LanguageSwitcher'
import { OrganizationAvatar } from './OrganizationAvatar'
import { ThemeToggle } from './ThemeToggle'
import { UserMenu } from './UserMenu'
import { navigationGroups } from './navigation'

export interface SidebarProps {
  isCollapsed: boolean
  onToggleCollapsed?: () => void
  /** Called after a navigation link is followed, so the mobile drawer can close. */
  onNavigate?: () => void
  /** Mobile drawer close handler rendered inline in the header so it never overlaps controls. */
  onClose?: () => void
  className?: string
}

function isRouteActive(pathname: string, to: string): boolean {
  if (to === '/') return pathname === '/'
  return pathname === to || pathname.startsWith(`${to}/`)
}

export function Sidebar({
  isCollapsed,
  onToggleCollapsed,
  onNavigate,
  onClose,
  className,
}: SidebarProps) {
  const { t } = useAppTranslation()
  const { pathname } = useLocation()
  const themeStyle = useThemeStyle()
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({})
  const [searchQuery, setSearchQuery] = useState('')
  const searchInputRef = useRef<HTMLInputElement>(null)
  const {
    organization,
    memberships,
    membership,
    role,
    planLimits,
    isSubscriptionExpired,
    switchOrganization,
  } = useWorkspace()
  const supportUnreadCount = useAgencySupportAlert(
    organization?.id ?? null,
    isPlanFeatureEnabled(planLimits, 'support'),
  )

  const toggleGroup = (label: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [label]: !prev[label] }))
  }

  const normalizedQuery = searchQuery.trim().toLowerCase()
  const isSearching = normalizedQuery.length > 0

  const filteredGroups = navigationGroups
    .map((group) => {
      const permittedItems = group.items.filter(
        (item) =>
          can(role, item.permission, membership?.permission_overrides) &&
          isPlanFeatureEnabled(planLimits, item.planFeature) &&
          (!isSubscriptionExpired || item.to === paths.billing || item.to === paths.support),
      )

      const matchedItems = isSearching
        ? permittedItems.filter((item) => {
            const translatedItemLabel = t(item.labelKey)
            const translatedGroupLabel = group.labelKey ? t(group.labelKey) : ''
            return matchesArabicSearch(searchQuery, [
              translatedItemLabel,
              item.label,
              translatedGroupLabel,
              group.label,
              ...(item.keywords ?? []),
            ])
          })
        : permittedItems

      return { group, visibleItems: matchedItems }
    })
    .filter(({ visibleItems }) => visibleItems.length > 0)

  const handleCollapsedSearch = () => {
    onToggleCollapsed?.()
    window.requestAnimationFrame(() => {
      searchInputRef.current?.focus()
    })
  }

  return (
    <div
      className={cn(
        'bg-sidebar border-line flex h-full flex-col border-e',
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
                aria-label={t('common.switchAgency')}
              >
                <OrganizationAvatar organization={organization} />
                {!isCollapsed && (
                  <>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[0.8125rem] font-semibold">
                        {organization.name}
                      </span>
                      <span className="text-ink-subtle block truncate text-xs">
                        {role
                          ? t(`workspace.roles.${role}`, { defaultValue: ROLE_LABELS[role] })
                          : ''}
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
                <DropdownMenuLabel className="eyebrow">
                  {t('common.yourAgencies')}
                </DropdownMenuLabel>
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
                  <span className="text-ink-subtle block truncate text-xs">
                    {role ? t(`workspace.roles.${role}`, { defaultValue: ROLE_LABELS[role] }) : ''}
                  </span>
                </span>
              )}
            </div>
          )
        ) : null}

        {/*
          The bell sits between the agency identity and the collapse control,
          in the row that already exists. Inside the mobile drawer (`onClose`),
          Notifications already live in the top bar, leaving the close button
          unobstructed on the right edge.
        */}
        {organization && !isCollapsed && !onClose ? <NotificationBell /> : null}
        {!isCollapsed && !onClose ? (
          <LanguageSwitcher variant="icon" align="start" className="hidden lg:inline-flex" />
        ) : null}
        {!isCollapsed ? <ThemeToggle variant="icon" className="hidden lg:inline-flex" /> : null}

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

      {/* Search bar */}
      {!isCollapsed ? (
        <div className="mt-1 mb-3 px-3">
          <div
            className={cn(
              'border-line bg-surface-inset/75 focus-within:border-brand-500 focus-within:bg-surface flex h-8 items-center gap-2 border px-2.5 transition-colors',
              themeStyle === 'volt'
                ? 'rounded-xl'
                : themeStyle === 'vivid'
                  ? 'rounded-lg'
                  : 'rounded-md',
            )}
          >
            <Search className="text-ink-subtle size-3.5 shrink-0" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && searchQuery) {
                  event.preventDefault()
                  setSearchQuery('')
                }
              }}
              placeholder={t('nav.searchPlaceholder')}
              aria-label={t('nav.searchSidebar')}
              className="text-ink placeholder:text-ink-subtle min-w-0 flex-1 bg-transparent text-[0.75rem] outline-none [&::-webkit-search-cancel-button]:hidden"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('')
                  searchInputRef.current?.focus()
                }}
                aria-label={t('nav.clearSearch')}
                className="text-ink-subtle hover:text-ink rounded p-0.5 transition-colors"
              >
                <X className="size-3" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
      ) : onToggleCollapsed ? (
        <div className="mt-1 mb-3 px-3">
          <button
            type="button"
            onClick={handleCollapsedSearch}
            className={cn(
              'border-line bg-surface-inset/75 text-ink-subtle hover:bg-surface-inset hover:text-ink mx-auto flex size-9 items-center justify-center border transition-colors',
              themeStyle === 'volt'
                ? 'rounded-xl'
                : themeStyle === 'vivid'
                  ? 'rounded-lg'
                  : 'rounded-md',
            )}
            aria-label={t('nav.searchSidebar')}
            title={t('nav.searchSidebar')}
          >
            <Search className="size-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto px-3 pb-3" aria-label="Main">
        {filteredGroups.length === 0 ? (
          <div className="px-2.5 py-6 text-center">
            <p className="text-ink-muted text-[0.75rem]">
              {t('nav.noPagesMatch', { query: searchQuery.trim() })}
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('')
                searchInputRef.current?.focus()
              }}
              className="text-brand-700 mt-1.5 text-[0.75rem] font-medium hover:underline"
            >
              {t('common.reset')}
            </button>
          </div>
        ) : (
          filteredGroups.map(({ group, visibleItems }, groupIndex) => {
            const groupKey = group.label
            const groupTitle = group.labelKey ? t(group.labelKey) : group.label
            const hasActiveItem = Boolean(
              groupKey && visibleItems.some((item) => isRouteActive(pathname, item.to)),
            )
            const isGroupCollapsed =
              !isCollapsed &&
              !isSearching &&
              Boolean(groupKey) &&
              !hasActiveItem &&
              Boolean(collapsedGroups[groupKey!])

            return (
              <div
                key={groupKey ?? `group-${groupIndex}`}
                className={groupIndex === 0 ? '' : 'mt-3'}
              >
                {groupTitle && !isCollapsed ? (
                  <button
                    type="button"
                    onClick={() => {
                      if (!hasActiveItem && !isSearching && groupKey) toggleGroup(groupKey)
                    }}
                    aria-expanded={!isGroupCollapsed}
                    title={hasActiveItem ? 'Active section stays open' : undefined}
                    className={cn(
                      'eyebrow flex w-full items-center justify-between rounded-md px-2.5 py-1 transition-colors',
                      hasActiveItem || isSearching ? 'cursor-default' : 'hover:text-ink',
                    )}
                  >
                    <span>{groupTitle}</span>
                    <ChevronDown
                      className={cn(
                        'size-3 shrink-0 transition-transform duration-150',
                        isGroupCollapsed && '-rotate-90 rtl:rotate-90',
                      )}
                      aria-hidden="true"
                    />
                  </button>
                ) : null}
                {groupTitle && isCollapsed ? (
                  <div className="bg-line mx-2 my-2 h-px" aria-hidden="true" />
                ) : null}

                {!isGroupCollapsed ? (
                  <ul className="space-y-0.5">
                    {visibleItems.map((item) => {
                      const itemTitle = t(item.labelKey)
                      const unreadCount = item.to === paths.support ? supportUnreadCount : 0
                      return (
                        <li key={item.to}>
                          <NavLink
                            to={item.to}
                            end={item.to === '/'}
                            onClick={onNavigate}
                            onMouseEnter={() => prefetchRoute(item.to)}
                            onFocus={() => prefetchRoute(item.to)}
                            title={isCollapsed ? itemTitle : undefined}
                            className={({ isActive }) =>
                              navItemClassName(themeStyle, isActive, isCollapsed)
                            }
                          >
                            {({ isActive }) => (
                              <>
                                <NavIcon
                                  icon={item.icon}
                                  iconColor={item.iconColor}
                                  themeStyle={themeStyle}
                                  isActive={isActive}
                                />
                                {!isCollapsed && (
                                  <span className="flex-1 truncate">{itemTitle}</span>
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
                                        'inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-xs font-semibold tabular-nums',
                                        isActive &&
                                          (themeStyle === 'default' || themeStyle === 'vivid')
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
                                    className="bg-critical-600 border-sidebar absolute end-2 top-2 size-2 rounded-full border"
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
          })
        )}
      </nav>

      {/* Collapse control when collapsed, then the account menu */}
      <div className="border-line space-y-1 border-t p-3">
        {isCollapsed && organization ? <NotificationBell isCompact className="mx-auto" /> : null}

        {onToggleCollapsed && isCollapsed ? (
          <div className="flex flex-col gap-1">
            <LanguageSwitcher
              variant="icon"
              side="top"
              align="start"
              className="hidden w-full lg:inline-flex"
            />
            <ThemeToggle variant="icon" className="hidden w-full lg:inline-flex" />
            <button
              type="button"
              onClick={onToggleCollapsed}
              className="text-ink-subtle hover:bg-surface-inset hover:text-ink flex w-full items-center justify-center rounded-md p-2 transition-colors"
              aria-label={t('common.expandSidebar')}
            >
              <PanelLeftOpen className="size-4 rtl:rotate-180" aria-hidden="true" />
            </button>
          </div>
        ) : null}

        <UserMenu isCollapsed={isCollapsed} />
      </div>
    </div>
  )
}

function navItemClassName(themeStyle: ThemeStyle, isActive: boolean, isCollapsed: boolean) {
  const base = cn(
    'group relative flex items-center text-[0.8125rem] border transition-colors duration-150',
    themeStyle === 'volt' ? 'rounded-xl' : themeStyle === 'vivid' ? 'rounded-lg' : 'rounded-md',
    isCollapsed ? 'mx-auto size-9 justify-center p-0' : 'gap-2.5 px-2.5 py-1.5',
  )

  if (!isActive) {
    return cn(base, 'text-ink-muted hover:bg-surface-inset hover:text-ink border-transparent')
  }

  switch (themeStyle) {
    case 'vivid':
      return cn(base, 'bg-brand-600 text-ink-on-brand border-transparent font-medium shadow-raised')
    case 'volt':
      return cn(base, 'bg-surface-inset border-brand-500/45 text-ink font-semibold shadow-raised')
    case 'mono':
      return cn(base, 'bg-surface-inset border-line text-ink font-medium')
    case 'default':
    default:
      return cn(base, 'bg-brand-700 text-ink-on-brand border-transparent font-medium shadow-raised')
  }
}

function NavIcon({
  icon: Icon,
  iconColor,
  themeStyle,
  isActive,
}: {
  icon: (typeof navigationGroups)[number]['items'][number]['icon']
  iconColor: string
  themeStyle: ThemeStyle
  isActive: boolean
}) {
  if (themeStyle === 'vivid') {
    return (
      <span
        aria-hidden="true"
        className={cn(
          'flex size-6 shrink-0 items-center justify-center rounded-[7px] transition-colors',
          isActive ? 'bg-white/20 text-white' : 'text-white shadow-xs',
        )}
        style={isActive ? undefined : { backgroundColor: iconColor }}
      >
        <Icon className="size-3.5" aria-hidden="true" />
      </span>
    )
  }

  if (themeStyle === 'volt') {
    return (
      <span
        aria-hidden="true"
        className={cn(
          'flex size-6 shrink-0 items-center justify-center rounded-full border transition-colors',
          isActive
            ? 'bg-brand-600 text-ink-on-brand border-transparent'
            : 'border-line bg-surface-inset text-ink-muted group-hover:text-ink',
        )}
      >
        <Icon className="size-3.5" aria-hidden="true" />
      </span>
    )
  }

  if (themeStyle === 'mono') {
    return (
      <Icon
        className={cn(
          'size-4 shrink-0 transition-colors',
          isActive ? 'text-ink' : 'text-ink-muted group-hover:text-ink',
        )}
        strokeWidth={1.6}
        aria-hidden="true"
      />
    )
  }

  return <Icon className="size-4 shrink-0" aria-hidden="true" />
}
