import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { paths } from '@/app/routes/paths'
import {
  WorkspaceContext,
  type WorkspaceContextValue,
} from '@/features/workspace/workspace-context'
import { setUiExperience } from '@/lib/theme/theme'
import type { Organization, OrganizationMember, PlanLimits } from '@/types/database'

import { MobileBottomNav } from './MobileBottomNav'

const TEST_ORG = {
  id: 'org-1',
  name: 'Metro Rentals',
  slug: 'metro-rentals',
  default_currency: 'INR',
  locale: 'en-IN',
  time_zone: 'Asia/Kolkata',
  country_code: 'IN',
} as unknown as Organization

const TEST_MEMBER = {
  id: 'mem-1',
  organization_id: 'org-1',
  user_id: 'user-1',
  role: 'owner',
  permission_overrides: null,
} as unknown as OrganizationMember

function renderBottomNav(
  initialPath: string = paths.overview,
  planLimits: PlanLimits = {},
  moneyBadgeCount = 0,
) {
  const onOpenCreate = vi.fn()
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

  return {
    onOpenCreate,
    ...render(
      <MemoryRouter initialEntries={[initialPath]}>
        <WorkspaceContext.Provider value={value}>
          <MobileBottomNav onOpenCreate={onOpenCreate} moneyBadgeCount={moneyBadgeCount} />
        </WorkspaceContext.Provider>
      </MemoryRouter>,
    ),
  }
}

describe('MobileBottomNav', () => {
  afterEach(() => {
    setUiExperience('classic')
  })

  it('renders the classic bar and FAB by default without affecting existing users', async () => {
    setUiExperience('classic')
    const user = userEvent.setup()
    const onOpenMore = vi.fn()
    const value: WorkspaceContextValue = {
      status: 'ready',
      memberships: [
        { organization: TEST_ORG, membership: TEST_MEMBER, planSelected: true, planLimits: {} },
      ],
      organization: TEST_ORG,
      membership: TEST_MEMBER,
      role: 'owner',
      planSelected: true,
      planLimits: {},
      error: null,
      switchOrganization: () => {},
      refresh: () => Promise.resolve(),
    }
    render(
      <MemoryRouter initialEntries={[paths.overview]}>
        <WorkspaceContext.Provider value={value}>
          <MobileBottomNav onOpenMore={onOpenMore} />
        </WorkspaceContext.Provider>
      </MemoryRouter>,
    )

    expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Vehicles' })).toHaveAttribute('href', paths.vehicles)
    expect(screen.queryByRole('link', { name: /Finance/i })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /More/i }))
    expect(onOpenMore).toHaveBeenCalledTimes(1)
  })

  it('renders Home, Rentals, center Create trigger, Finance with badge, and More when v2 is enabled', async () => {
    setUiExperience('v2')
    const user = userEvent.setup()
    const { onOpenCreate } = renderBottomNav(paths.overview, {}, 3)

    expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('link', { name: 'Rentals' })).toHaveAttribute('href', paths.rentals)
    expect(screen.getByRole('link', { name: /Finance/i })).toHaveAttribute(
      'href',
      paths.receivables,
    )
    expect(screen.getByText('3')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'More' })).toHaveAttribute('href', paths.more)

    await user.click(screen.getByRole('button', { name: 'Create' }))
    expect(onOpenCreate).toHaveBeenCalledTimes(1)
  })

  it('hides on the rental wizard and rental detail pages so sticky bars own the bottom edge', () => {
    setUiExperience('v2')
    const { container: wizard } = renderBottomNav(paths.rentalNew)
    expect(wizard).toBeEmptyDOMElement()

    const { container: detail } = renderBottomNav('/rentals/rental-123')
    expect(detail).toBeEmptyDOMElement()
  })
})
