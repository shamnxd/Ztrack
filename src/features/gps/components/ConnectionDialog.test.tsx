import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { ToastProvider } from '@/components/ui'
import {
  WorkspaceContext,
  type WorkspaceContextValue,
} from '@/features/workspace/workspace-context'
import type { Organization } from '@/types/database'

import { ConnectionDialog } from './ConnectionDialog'
import { HardwareRecommendations } from './HardwareRecommendations'

const mockOrg = {
  id: 'org-1',
  name: 'Deccan Rentals',
  country_code: 'IN',
  default_currency: 'INR',
  time_zone: 'Asia/Kolkata',
  locale: 'en',
} as Organization

const workspaceValue: WorkspaceContextValue = {
  status: 'ready',
  memberships: [],
  organization: mockOrg,
  membership: null,
  role: 'owner',
  error: null,
  switchOrganization: vi.fn(),
  refresh: () => Promise.resolve(),
}

describe('ConnectionDialog multi-provider support', () => {
  it('lets the user pick across all integrated GPS providers and switches credential inputs dynamically', async () => {
    const user = userEvent.setup()
    const queryClient = new QueryClient()

    render(
      <ToastProvider>
        <QueryClientProvider client={queryClient}>
          <WorkspaceContext.Provider value={workspaceValue}>
            <ConnectionDialog open onOpenChange={vi.fn()} />
          </WorkspaceContext.Provider>
        </QueryClientProvider>
      </ToastProvider>,
    )

    const providerSelect = screen.getByLabelText<HTMLSelectElement>(/^Provider/i)
    expect(providerSelect.disabled).toBe(false)
    expect(providerSelect.options.length).toBeGreaterThanOrEqual(12)

    await user.selectOptions(providerSelect, 'traccar')
    expect(screen.getByLabelText<HTMLInputElement>(/^Name/i).value).toBe('Traccar')
    expect(screen.getByLabelText(/User API token/i)).toBeInTheDocument()

    await user.selectOptions(providerSelect, 'geotab')
    expect(screen.getByLabelText(/Database/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/Username/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/Password/i)).toBeInTheDocument()
  })
})

describe('HardwareRecommendations', () => {
  it('starts collapsed and prioritizes India AIS-140 compliance guidance when expanded', async () => {
    const user = userEvent.setup()
    render(<HardwareRecommendations countryCode="IN" />)

    expect(screen.queryByText(/Teltonika FMB020/i)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /View 6 models/i }))

    const headings = screen.getAllByRole('heading', { level: 3 })
    expect(headings[0]).toHaveTextContent(/AIS-140/i)
    expect(screen.getByText(/Teltonika FMB020/i)).toBeInTheDocument()
    expect(screen.getByText(/Concox \/ Jimi VL502/i)).toBeInTheDocument()
  })
})
