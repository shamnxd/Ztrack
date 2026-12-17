import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ToastProvider } from '@/components/ui'
import { AuthContext, type AuthContextValue } from '@/features/auth/auth-context'
import * as platformApi from '@/features/platform/api'

import { AdminTemporaryDemosPage } from './AdminTemporaryDemosPage'

const authValue: AuthContextValue = {
  status: 'authenticated',
  session: null,
  user: { id: 'admin-1' } as AuthContextValue['user'],
  isRecoverySession: false,
  signOut: () => Promise.resolve(),
}

function renderTemporaryDemosPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  return render(
    <ToastProvider>
      <QueryClientProvider client={queryClient}>
        <AuthContext.Provider value={authValue}>
          <MemoryRouter initialEntries={['/admin/temp-demos']}>
            <AdminTemporaryDemosPage />
          </MemoryRouter>
        </AuthContext.Provider>
      </QueryClientProvider>
    </ToastProvider>,
  )
}

describe('AdminTemporaryDemosPage', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('creates a 1-hour temporary demo ID & password inline with chosen features and limits', async () => {
    const user = userEvent.setup()

    vi.spyOn(platformApi, 'fetchPlatformDemoAccounts').mockResolvedValue([])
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

    renderTemporaryDemosPage()

    const labelInput = await screen.findByLabelText(/Demo label/i)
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
