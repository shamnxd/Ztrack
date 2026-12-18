import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ToastProvider } from '@/components/ui'
import * as expenseQueries from '@/features/expenses/queries'
import * as fleetOpsQueries from '@/features/fleet-ops/queries'
import {
  WorkspaceContext,
  type WorkspaceContextValue,
} from '@/features/workspace/workspace-context'
import type {
  MaintenanceServiceComponent,
  Organization,
  OrganizationMember,
} from '@/types/database'

import { MaintenanceFormPage } from './MaintenanceFormPage'

function renderMaintenanceFormPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  const value: WorkspaceContextValue = {
    status: 'ready',
    memberships: [],
    organization: {
      id: 'org-1',
      name: 'Test Fleet',
      default_currency: 'OMR',
      locale: 'en-OM',
      time_zone: 'Asia/Muscat',
      country_code: 'OM',
    } as unknown as Organization,
    membership: { role: 'owner' } as unknown as OrganizationMember,
    role: 'owner',
    planSelected: true,
    planLimits: { maintenance: true },
    error: null,
    switchOrganization: vi.fn(),
    refresh: () => Promise.resolve(),
  }

  return render(
    <QueryClientProvider client={queryClient}>
      <WorkspaceContext.Provider value={value}>
        <ToastProvider>
          <MemoryRouter>
            <MaintenanceFormPage />
          </MemoryRouter>
        </ToastProvider>
      </WorkspaceContext.Provider>
    </QueryClientProvider>,
  )
}

describe('MaintenanceFormPage service components', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('allows adding a custom component from Service type and auto-calculates next service KM', async () => {
    const existingComponent: MaintenanceServiceComponent = {
      id: 'comp-1',
      organization_id: 'org-1',
      name: 'Brake pads',
      base_service_type: 'preventive',
      interval_km: 30000,
      created_by: null,
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
    }
    const createdComponent: MaintenanceServiceComponent = {
      id: 'comp-2',
      organization_id: 'org-1',
      name: 'Timing belt',
      base_service_type: 'preventive',
      interval_km: 60000,
      created_by: null,
      created_at: '2026-12-18T00:00:00Z',
      updated_at: '2026-12-18T00:00:00Z',
    }

    vi.spyOn(expenseQueries, 'useVehicleOptions').mockReturnValue({
      data: [
        {
          id: 'veh-1',
          make: 'Nissan',
          model: 'Sunny',
          registration_plate: '4111 B',
          archived_at: null,
        },
      ],
    } as unknown as ReturnType<typeof expenseQueries.useVehicleOptions>)

    vi.spyOn(expenseQueries, 'useExpenseVendors').mockReturnValue({
      data: [],
    } as unknown as ReturnType<typeof expenseQueries.useExpenseVendors>)

    let componentList = [existingComponent]
    vi.spyOn(fleetOpsQueries, 'useServiceComponents').mockImplementation(
      () =>
        ({
          data: componentList,
          isPending: false,
        }) as unknown as ReturnType<typeof fleetOpsQueries.useServiceComponents>,
    )

    const createComponentSpy = vi.fn().mockImplementation(() => {
      componentList = [...componentList, createdComponent]
      return Promise.resolve(createdComponent)
    })
    vi.spyOn(fleetOpsQueries, 'useCreateServiceComponent').mockReturnValue({
      mutateAsync: createComponentSpy,
      isPending: false,
    } as unknown as ReturnType<typeof fleetOpsQueries.useCreateServiceComponent>)

    vi.spyOn(fleetOpsQueries, 'useDeleteServiceComponent').mockReturnValue({
      mutateAsync: vi.fn(),
      isPending: false,
    } as unknown as ReturnType<typeof fleetOpsQueries.useDeleteServiceComponent>)

    const createRecordSpy = vi.fn().mockResolvedValue({ id: 'rec-1' })
    vi.spyOn(fleetOpsQueries, 'useCreateMaintenanceRecord').mockReturnValue({
      mutateAsync: createRecordSpy,
      isPending: false,
    } as unknown as ReturnType<typeof fleetOpsQueries.useCreateMaintenanceRecord>)

    vi.spyOn(fleetOpsQueries, 'useUpdateMaintenanceRecord').mockReturnValue({
      mutateAsync: vi.fn(),
      isPending: false,
    } as unknown as ReturnType<typeof fleetOpsQueries.useUpdateMaintenanceRecord>)

    renderMaintenanceFormPage()

    // Verify existing component appears in Service type menu
    const serviceTypeSelect = screen.getByLabelText<HTMLSelectElement>(/Service type/i)
    expect(screen.getByRole('option', { name: /Brake pads/i })).toBeInTheDocument()

    // Enter current odometer first
    fireEvent.change(screen.getByPlaceholderText('42500'), { target: { value: '20000' } })

    // Trigger "+ Add component…" directly from the Service type dropdown
    fireEvent.change(serviceTypeSelect, { target: { value: '__add_component__' } })

    expect(await screen.findByText(/Service type components/i)).toBeInTheDocument()

    fireEvent.change(screen.getByPlaceholderText(/Brake pads, Timing belt/i), {
      target: { value: 'Timing belt' },
    })
    fireEvent.change(screen.getByPlaceholderText('10000'), { target: { value: '60000' } })
    fireEvent.click(screen.getByRole('button', { name: /^Add component$/i }))

    await waitFor(() => {
      expect(createComponentSpy).toHaveBeenCalledWith({
        name: 'Timing belt',
        baseServiceType: 'preventive',
        intervalKm: 60000,
      })
    })

    // Auto-calculates Next service KM = 20000 + 60000 = 80000
    await waitFor(() => {
      expect(screen.getByPlaceholderText<HTMLInputElement>('52500').value).toBe('80000')
    })
  })
})
