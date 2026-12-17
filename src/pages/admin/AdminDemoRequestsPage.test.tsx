import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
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

  it('lists submitted demo requests with client contact and fleet details and links to temporary demo IDs', async () => {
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
    expect(screen.getByRole('link', { name: /Temporary demo IDs/i })).toHaveAttribute(
      'href',
      '/admin/temp-demos',
    )
  })
})
