import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

import { paths } from '@/app/routes/paths'
import {
  WorkspaceContext,
  type WorkspaceContextValue,
} from '@/features/workspace/workspace-context'
import type { Organization, OrganizationMember, PlanLimits } from '@/types/database'

import { MobileCreateSheet } from './MobileCreateSheet'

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

function renderCreateSheet(planLimits: PlanLimits = {}) {
  const onOpenChange = vi.fn()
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
    onOpenChange,
    ...render(
      <MemoryRouter initialEntries={[paths.overview]}>
        <WorkspaceContext.Provider value={value}>
          <MobileCreateSheet open onOpenChange={onOpenChange} />
        </WorkspaceContext.Provider>
      </MemoryRouter>,
    ),
  }
}

describe('MobileCreateSheet', () => {
  it('shows creation actions only and omits listing routes such as Agreements', async () => {
    const user = userEvent.setup()
    const { onOpenChange } = renderCreateSheet()

    expect(screen.getByRole('link', { name: /New rental/i })).toHaveAttribute(
      'href',
      paths.rentalNew,
    )
    expect(screen.getByRole('link', { name: /Record payment/i })).toHaveAttribute(
      'href',
      paths.receiptNew,
    )
    expect(screen.getByRole('link', { name: /Add customer/i })).toHaveAttribute(
      'href',
      paths.customerNew,
    )
    expect(screen.getByRole('link', { name: /Add vehicle/i })).toHaveAttribute(
      'href',
      paths.vehicleNew,
    )

    expect(screen.queryByText(/Agreements/i)).not.toBeInTheDocument()
    expect(
      screen.getAllByRole('link').every((link) => link.getAttribute('href') !== paths.agreements),
    ).toBe(true)

    await user.click(screen.getByRole('link', { name: /New rental/i }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })
})
