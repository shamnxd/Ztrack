import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

import { customerDetailPath } from '@/app/routes/paths'
import type { RentalBoardEntry } from '@/types/database'

import { MatchedCustomerCard } from './MatchedCustomerCard'

vi.mock('@/features/workspace/workspace-context', () => ({
  useOrganization: () => ({
    id: 'org-1',
    locale: 'en',
    time_zone: 'UTC',
  }),
  usePermission: () => true,
}))

vi.mock('@/features/customers/queries', () => ({
  useCustomer: (customerId: string | undefined) =>
    customerId
      ? {
          isPending: false,
          data: {
            customer_id: customerId,
            organization_id: 'org-1',
            customer_type: 'individual',
            display_name: 'Asha Nair',
            email: 'asha@example.com',
            phone: '+91 98765 43210',
            secondary_phone: null,
            city: 'Kochi',
            country_code: 'IN',
            nationality_country_code: 'IN',
            rental_count: 3,
          },
        }
      : { isPending: false, data: undefined },
}))

const RENTAL: RentalBoardEntry = {
  id: 'ren-1',
  organization_id: 'org-1',
  reference: 'RNT-0001',
  status: 'active',
  starts_at: '2026-12-10T08:00:00Z',
  ends_at: '2026-12-12T08:00:00Z',
  picked_up_at: '2026-12-10T08:15:00Z',
  returned_at: null,
  pickup_location: null,
  return_location: null,
  vehicle_id: 'veh-1',
  vehicle_plate: 'KL-01-AA-1234',
  vehicle_make: 'Toyota',
  vehicle_model: 'Camry',
  vehicle_model_year: 2024,
  customer_id: 'cus-42',
  customer_name: 'Asha Nair',
  customer_type: 'individual',
  primary_driver_id: null,
  primary_driver_name: null,
  renter_is_not_driver: false,
  driver_count: 1,
  currency: 'INR',
  total_minor: 50_000,
  amount_paid_minor: 20_000,
  balance_due_minor: 30_000,
  deposit_minor: 10_000,
  deposit_held_minor: 10_000,
  payment_status: 'partially_paid',
  extension_count: 0,
  is_overdue: false,
  contract_version: null,
  contract_status: null,
  contract_pdf_path: null,
  contract_signed_at: null,
  created_at: '2026-12-01T00:00:00Z',
}

describe('MatchedCustomerCard', () => {
  it('shows the matched customer details and profile link', () => {
    render(
      <MemoryRouter>
        <MatchedCustomerCard rental={RENTAL} matchKind="exact" />
      </MemoryRouter>,
    )

    expect(screen.getByText('Asha Nair')).toBeInTheDocument()
    expect(screen.getByText('+91 98765 43210')).toBeInTheDocument()
    expect(screen.getByText('asha@example.com')).toBeInTheDocument()
    expect(screen.getByText('Exact time match')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /view profile/i })).toHaveAttribute(
      'href',
      customerDetailPath('cus-42'),
    )
  })

  it('shows not able to find records when no rental matches', () => {
    render(
      <MemoryRouter>
        <MatchedCustomerCard
          rental={null}
          matchKind="none"
          vehicleLabel="KL-01-AA-1234"
          occurredAtIso="2026-12-15T10:00:00Z"
        />
      </MemoryRouter>,
    )

    expect(screen.getByText('Not able to find records')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /view profile/i })).not.toBeInTheDocument()
  })
})
