import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ToastProvider } from '@/components/ui'
import * as expenseQueries from '@/features/expenses/queries'
import * as movementQueries from '@/features/movements/queries'
import * as unifiedMovements from '@/features/movements/unified'
import {
  WorkspaceContext,
  type WorkspaceContextValue,
} from '@/features/workspace/workspace-context'
import type { Organization, OrganizationMember, VehicleMovement } from '@/types/database'

import { VehicleMovementsPage } from './VehicleMovementsPage'

function makeOpenMovement(overrides: Partial<VehicleMovement> = {}): VehicleMovement {
  return {
    id: 'mov-open-1',
    organization_id: 'org-1',
    vehicle_id: 'veh-1',
    driver_id: null,
    operator_name: 'Salim Al Balushi',
    operator_phone: '+968 91234567',
    movement_type: 'workshop',
    status: 'out',
    started_at: '2026-12-18T08:00:00Z',
    ended_at: null,
    odometer_out: 45200,
    odometer_in: null,
    fuel_out: 80,
    fuel_in: null,
    purpose: '10k service',
    notes: 'Drop at service center',
    created_by: null,
    created_at: '2026-12-18T08:00:00Z',
    updated_at: '2026-12-18T08:00:00Z',
    ...overrides,
  }
}

function renderVehicleMovementsPage() {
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
          <MemoryRouter>
            <VehicleMovementsPage />
          </MemoryRouter>
        </ToastProvider>
      </WorkspaceContext.Provider>
    </QueryClientProvider>,
  )
}

describe('VehicleMovementsPage', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  function stubPageQueries(openMovements: VehicleMovement[]) {
    vi.spyOn(expenseQueries, 'useVehicleOptions').mockReturnValue({
      data: [
        {
          id: 'veh-1',
          make: 'Nissan',
          model: 'Sunny',
          registration_plate: '4111 B',
        },
      ],
    } as unknown as ReturnType<typeof expenseQueries.useVehicleOptions>)

    vi.spyOn(unifiedMovements, 'useUnifiedVehicleMovements').mockReturnValue({
      data: [],
      isLoading: false,
      isError: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof unifiedMovements.useUnifiedVehicleMovements>)

    vi.spyOn(movementQueries, 'useDeleteVehicleMovement').mockReturnValue({
      mutateAsync: vi.fn(),
      isPending: false,
    } as unknown as ReturnType<typeof movementQueries.useDeleteVehicleMovement>)

    vi.spyOn(movementQueries, 'useVehicleMovementsPage').mockReturnValue({
      data: {
        rows: openMovements,
        total: openMovements.length,
        page: 1,
        pageSize: 100,
        pageCount: 1,
      },
      isPending: false,
      isError: false,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof movementQueries.useVehicleMovementsPage>)
  }

  it('shows Open NRM and Close NRM buttons side by side and closes an open NRM from the dialog', async () => {
    const openMov = makeOpenMovement()
    stubPageQueries([openMov])
    const updateSpy = vi.fn().mockResolvedValue({ ...openMov, status: 'returned' })
    vi.spyOn(movementQueries, 'useUpdateVehicleMovement').mockReturnValue({
      mutateAsync: updateSpy,
      isPending: false,
    } as unknown as ReturnType<typeof movementQueries.useUpdateVehicleMovement>)

    renderVehicleMovementsPage()

    const openLink = screen.getByRole('link', { name: /Open NRM/i })
    expect(openLink).toHaveAttribute('href', '/vehicle-movements/new')

    const closeBtn = screen.getByRole('button', { name: /Close NRM/i })
    fireEvent.click(closeBtn)

    expect(await screen.findByText(/Close non-revenue movement/i)).toBeInTheDocument()
    const select = screen.getByLabelText<HTMLSelectElement>(/Open movement/i)
    expect(select.value).toBe('mov-open-1')

    const odoInput = screen.getByLabelText<HTMLInputElement>(/Odometer in/i)
    expect(odoInput.value).toBe('45200')
    fireEvent.change(odoInput, { target: { value: '45310' } })
    fireEvent.change(screen.getByLabelText(/Fuel in/i), { target: { value: '90' } })

    const dialogSubmit = screen
      .getAllByRole('button', { name: /Close NRM/i })
      .find((btn) => btn.getAttribute('type') === 'submit')
    expect(dialogSubmit).toBeDefined()
    fireEvent.click(dialogSubmit!)

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          movementId: 'mov-open-1',
          status: 'returned',
          odometerIn: 45310,
          fuelIn: 90,
          notes: 'Drop at service center',
        }),
      )
    })
  })

  it('shows an empty state inside the Close NRM dialog when no active NRMs exist', async () => {
    stubPageQueries([])
    vi.spyOn(movementQueries, 'useUpdateVehicleMovement').mockReturnValue({
      mutateAsync: vi.fn(),
      isPending: false,
    } as unknown as ReturnType<typeof movementQueries.useUpdateVehicleMovement>)

    renderVehicleMovementsPage()
    fireEvent.click(screen.getByRole('button', { name: /Close NRM/i }))

    expect(await screen.findByText(/No open NRMs/i)).toBeInTheDocument()
  })
})
