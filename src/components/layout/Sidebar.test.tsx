import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

import {
  WorkspaceContext,
  type WorkspaceContextValue,
} from '@/features/workspace/workspace-context'
import type { Organization, OrganizationMember, PlanLimits } from '@/types/database'

import { Sidebar } from './Sidebar'
import { navigationGroups } from './navigation'

vi.mock('@/features/notifications/components/NotificationBell', () => ({
  NotificationBell: () => null,
}))
vi.mock('@/features/support/useSupportAlertWatcher', () => ({
  useAgencySupportAlert: () => 0,
}))
vi.mock('./ThemeToggle', () => ({
  ThemeToggle: () => null,
}))
vi.mock('./UserMenu', () => ({
  UserMenu: () => null,
}))

const TEST_ORG = {
  id: 'org-1',
  name: 'Metro Rentals',
  slug: 'metro-rentals',
  default_currency: 'USD',
  locale: 'en-US',
  time_zone: 'UTC',
  country_code: 'US',
} as unknown as Organization

const TEST_MEMBER = {
  id: 'mem-1',
  organization_id: 'org-1',
  user_id: 'user-1',
  role: 'owner',
  permission_overrides: null,
} as unknown as OrganizationMember

function renderSidebar(initialPath = '/', planLimits: PlanLimits = {}) {
  const value: WorkspaceContextValue = {
    status: 'ready',
    memberships: [
      { organization: TEST_ORG, membership: TEST_MEMBER, planSelected: true, planLimits },
    ],
    organization: TEST_ORG,
    membership: TEST_MEMBER,
    role: 'owner',
    planSelected: true,
    planLimits,
    error: null,
    switchOrganization: () => {},
    refresh: () => Promise.resolve(),
  }

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialPath]}>
        <WorkspaceContext.Provider value={value}>
          <Sidebar isCollapsed={false} />
        </WorkspaceContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('Agency Sidebar', () => {
  it('groups navigation into top links and Dispatch, People, Fleet, Finance, and Agency', () => {
    expect(navigationGroups.map((g) => g.label ?? 'Top')).toEqual([
      'Top',
      'Dispatch',
      'People',
      'Fleet',
      'Finance',
      'Agency',
    ])

    renderSidebar('/')
    expect(screen.getByRole('link', { name: 'Overview' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Reports' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Dispatch' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
    expect(screen.getByRole('button', { name: 'People' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: 'Fleet' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: 'Finance' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: 'Agency' })).toHaveAttribute('aria-expanded', 'true')
  })

  it('collapses and expands inactive sections while keeping the active section open', () => {
    renderSidebar('/vehicles')

    const fleetBtn = screen.getByRole('button', { name: 'Fleet' })
    const financeBtn = screen.getByRole('button', { name: 'Finance' })

    // Clicking inactive Finance collapses its items
    fireEvent.click(financeBtn)
    expect(financeBtn).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('link', { name: 'Invoices' })).not.toBeInTheDocument()

    // Clicking Finance again expands it
    fireEvent.click(financeBtn)
    expect(financeBtn).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('link', { name: 'Invoices' })).toBeInTheDocument()

    // Clicking active Fleet keeps the active section open
    fireEvent.click(fleetBtn)
    expect(fleetBtn).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('link', { name: 'Vehicles' })).toBeInTheDocument()
  })
})
