import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ToastProvider } from '@/components/ui'
import { AuthContext, type AuthContextValue } from '@/features/auth/auth-context'
import * as platformApi from '@/features/platform/api'

import { AdminDemoRequestsPage } from './AdminDemoRequestsPage'

const authValue: AuthContextValue = {
  status: 'authenticated',
  session: null,
  user: { id: 'admin-1' } as AuthContextValue['user'],
  isRecoverySession: false,
  signOut: () => Promise.resolve(),
}

function renderDemosPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  return render(
    <ToastProvider>
      <QueryClientProvider client={queryClient}>
        <AuthContext.Provider value={authValue}>
          <MemoryRouter initialEntries={['/admin/demos']}>
            <AdminDemoRequestsPage />
          </MemoryRouter>
        </AuthContext.Provider>
      </QueryClientProvider>
    </ToastProvider>,
  )
}

describe('AdminDemoRequestsPage', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('lists submitted demo requests with client contact and fleet details', async () => {
    vi.spyOn(platformApi, 'fetchPlatformDemoAccounts').mockResolvedValue([])
    vi.spyOn(platformApi, 'fetchPlatformDemoRequests').mockResolvedValue([
      {
        id: 'demo-1',
        full_name: 'Rohan Mehta',
        email: 'rohan@mehtarentals.in',
        phone: '+91 98200 11223',
        company_name: 'Mehta Fleet Rentals',
        fleet_size: '11-30',
        notes: 'Interested in fleet GPS and contracts.',
        status: 'new',
        created_at: '2026-12-01T18:30:00.000Z',
        updated_at: '2026-12-01T18:30:00.000Z',
      },
    ])

    renderDemosPage()

    expect(await screen.findByText('Rohan Mehta')).toBeInTheDocument()
    expect(screen.getByText('rohan@mehtarentals.in')).toBeInTheDocument()
    expect(screen.getByText('+91 98200 11223')).toBeInTheDocument()
    expect(screen.getByText('Mehta Fleet Rentals')).toBeInTheDocument()
    expect(screen.getByText('11-30 vehicles')).toBeInTheDocument()
    expect(screen.getByText('Interested in fleet GPS and contracts.')).toBeInTheDocument()
  })

  it('creates a 1-hour temporary demo ID & password with chosen features and limited or unlimited quotas', async () => {
    const user = userEvent.setup()

    vi.spyOn(platformApi, 'fetchPlatformDemoAccounts').mockResolvedValue([])
    vi.spyOn(platformApi, 'fetchPlatformDemoRequests').mockResolvedValue([])
    const createSpy = vi.spyOn(platformApi, 'createPlatformDemoAccount').mockResolvedValue({
      demo: {
        id: 'tmp-1',
        organization_id: 'org-tmp-1',
        user_id: 'usr-tmp-1',
        demo_email: 'demo-abc1234@demo.ztrack.local',
        demo_label: 'Sales Explore',
        features_snapshot: { quotations: true },
        limits_snapshot: { max_vehicles: 15, max_team_members: null, max_drivers: null },
        expires_at: new Date(Date.now() + 3600_000).toISOString(),
        created_at: new Date().toISOString(),
      },
      credentials: {
        email: 'demo-abc1234@demo.ztrack.local',
        password: 'TmpPass#99!',
      },
    })

    renderDemosPage()

    await user.click(await screen.findByRole('button', { name: /Create a new demo/i }))

    const labelInput = screen.getByLabelText(/Demo label/i)
    await user.clear(labelInput)
    await user.type(labelInput, 'Sales Explore')

    // Switch Vehicles limit from Unlimited to Limited (15), leaving Team/Drivers Unlimited.
    const limitedButtons = screen.getAllByRole('button', { name: 'Limited' })
    await user.click(limitedButtons[0]!)
    const vehicleLimitInput = screen.getByLabelText('Vehicles limit value')
    await user.clear(vehicleLimitInput)
    await user.type(vehicleLimitInput, '15')

    // Toggle Sales quotations custom add-on on.
    await user.click(screen.getByLabelText(/Sales quotations/i))

    await user.click(screen.getByRole('button', { name: /Create demo ID & pass/i }))

    expect(createSpy).toHaveBeenCalledOnce()
    const payload = createSpy.mock.calls[0]![0]
    expect(payload.label).toBe('Sales Explore')
    expect(payload.limits).toEqual({
      max_vehicles: 15,
      max_team_members: null,
      max_drivers: null,
    })
    expect(payload.features.quotations).toBe(true)

    expect(await screen.findByDisplayValue('demo-abc1234@demo.ztrack.local')).toBeInTheDocument()
    expect(screen.getByDisplayValue('TmpPass#99!')).toBeInTheDocument()
  })
})
