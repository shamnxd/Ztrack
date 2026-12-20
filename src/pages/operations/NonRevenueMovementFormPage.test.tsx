import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ToastProvider } from '@/components/ui'
import * as driverQueries from '@/features/drivers/queries'
import * as expenseQueries from '@/features/expenses/queries'
import * as movementQueries from '@/features/movements/queries'
import {
  WorkspaceContext,
  type WorkspaceContextValue,
} from '@/features/workspace/workspace-context'
import type { Organization, OrganizationMember } from '@/types/database'

import { NonRevenueMovementFormPage } from './NonRevenueMovementFormPage'

function renderForm(initialEntry = '/vehicle-movements/new') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const value: WorkspaceContextValue = {
    status: 'ready',
    memberships: [],
    organization: {
      id: 'org-1',
      name: 'Al Arabia Rent a Car',
      default_currency: 'OMR',
      locale: 'en-OM',
      time_zone: 'Asia/Muscat',
      country_code: 'OM',
    } as unknown as Organization,
    membership: { role: 'owner' } as unknown as OrganizationMember,
    role: 'owner',
    planSelected: true,
    planLimits: { non_revenue_movements: true },
    error: null,
    switchOrganization: vi.fn(),
    refresh: () => Promise.resolve(),
  }

  return render(
    <QueryClientProvider client={queryClient}>
      <WorkspaceContext.Provider value={value}>
        <ToastProvider>
          <MemoryRouter initialEntries={[initialEntry]}>
            <Routes>
              <Route path="/vehicle-movements/new" element={<NonRevenueMovementFormPage />} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </WorkspaceContext.Provider>
    </QueryClientProvider>,
  )
}

describe('NonRevenueMovementFormPage', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('auto-prefills last odometer and fuel readings and updates them when switching vehicles', () => {
    vi.spyOn(expenseQueries, 'useVehicleOptions').mockReturnValue({
      data: [
        {
          id: 'veh-1',
          make: 'Nissan',
          model: 'Sunny',
          registration_plate: '4111 B',
          archived_at: null,
          odometer: 45200,
          fuel_percent: 80,
        },
        {
          id: 'veh-2',
          make: 'Toyota',
          model: 'Yaris',
          registration_plate: '5222 C',
          archived_at: null,
          odometer: 18450,
          fuel_percent: 35,
        },
      ],
    } as unknown as ReturnType<typeof expenseQueries.useVehicleOptions>)

    vi.spyOn(driverQueries, 'useDrivers').mockReturnValue({
      data: [],
    } as unknown as ReturnType<typeof driverQueries.useDrivers>)

    vi.spyOn(movementQueries, 'useVehicleMovement').mockReturnValue({
      data: undefined,
      isPending: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof movementQueries.useVehicleMovement>)

    vi.spyOn(movementQueries, 'useCreateVehicleMovement').mockReturnValue({
      mutateAsync: vi.fn(),
      isPending: false,
    } as unknown as ReturnType<typeof movementQueries.useCreateVehicleMovement>)

    vi.spyOn(movementQueries, 'useUpdateVehicleMovement').mockReturnValue({
      mutateAsync: vi.fn(),
      isPending: false,
    } as unknown as ReturnType<typeof movementQueries.useUpdateVehicleMovement>)

    renderForm('/vehicle-movements/new?vehicleId=veh-1')

    const odoOut = screen.getByLabelText<HTMLInputElement>(/Odometer out/i)
    const fuelOut = screen.getByLabelText<HTMLInputElement>(/Fuel out/i)
    expect(odoOut.value).toBe('45200')
    expect(fuelOut.value).toBe('80')

    const vehicleSelect = screen.getByLabelText<HTMLSelectElement>(/^Vehicle/i)
    fireEvent.change(vehicleSelect, { target: { value: 'veh-2' } })

    expect(odoOut.value).toBe('18450')
    expect(fuelOut.value).toBe('35')
  })
})
