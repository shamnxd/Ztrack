import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import * as logoHook from '@/features/workspace/useOrganizationLogo'
import { setThemePreference } from '@/lib/theme/theme'
import type { Organization } from '@/types/database'

import { OrganizationAvatar } from './OrganizationAvatar'

const BASE_ORG = {
  id: 'org-1',
  name: 'Zkqy Rentals',
  slug: 'zkqy-rentals',
  logo_path: null,
} as unknown as Organization

function renderAvatar(organization: Organization) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <OrganizationAvatar organization={organization} />
    </QueryClientProvider>,
  )
}

describe('OrganizationAvatar fallback logo', () => {
  afterEach(() => {
    cleanup()
    setThemePreference('light')
    vi.restoreAllMocks()
  })

  it('uses the default Ztrack logo when no agency logo has been uploaded', () => {
    vi.spyOn(logoHook, 'useOrganizationLogo').mockReturnValue({
      data: undefined,
    } as ReturnType<typeof logoHook.useOrganizationLogo>)

    const { container } = renderAvatar(BASE_ORG)

    const img = container.querySelector('img')
    expect(img).not.toBeNull()
    expect(img?.getAttribute('src')).toContain('ztrack-logo-blue')
    expect(screen.queryByText('ZR')).not.toBeInTheDocument()
  })

  it('switches default emblem to the light mark in dark mode', () => {
    setThemePreference('dark')
    vi.spyOn(logoHook, 'useOrganizationLogo').mockReturnValue({
      data: undefined,
    } as ReturnType<typeof logoHook.useOrganizationLogo>)

    const { container } = renderAvatar(BASE_ORG)

    const img = container.querySelector('img')
    expect(img).not.toBeNull()
    expect(img?.getAttribute('src')).toContain('ztrack-logo')
    expect(img?.getAttribute('src')).not.toContain('ztrack-logo-blue')
  })

  it('uses the custom uploaded logo URL when available', () => {
    vi.spyOn(logoHook, 'useOrganizationLogo').mockReturnValue({
      data: 'https://cdn.example.com/custom-logo.png',
    } as ReturnType<typeof logoHook.useOrganizationLogo>)

    const { container } = renderAvatar({ ...BASE_ORG, logo_path: 'org-1/logo.png' })

    const img = container.querySelector('img')
    expect(img).not.toBeNull()
    expect(img?.getAttribute('src')).toBe('https://cdn.example.com/custom-logo.png')
  })
})
