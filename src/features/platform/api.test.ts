import { describe, expect, it, vi } from 'vitest'

import { AppError } from '@/lib/supabase/errors'
import { getSupabaseClient } from '@/lib/supabase/client'
import { invokeEdgeFunction } from '@/lib/supabase/invoke-function'
import type { PlatformPlanRow } from '@/types/database'

import { sanitizeAgencyOverrides, toAdminPlanSelectOptions, wipeAgencyData } from './api'

vi.mock('@/lib/supabase/invoke-function', () => ({
  invokeEdgeFunction: vi.fn(),
}))

vi.mock('@/lib/supabase/client', () => ({
  getSupabaseClient: vi.fn(),
}))

function mockPlan(overrides: Partial<PlatformPlanRow>): PlatformPlanRow {
  return {
    id: 'plan-1',
    name: 'Growth',
    description: null,
    amount_minor: 9900,
    currency: 'USD',
    billing_interval: 'month',
    interval_count: 1,
    trial_days: 0,
    badge_text: null,
    is_highlighted: false,
    features: [],
    limits: {},
    is_default: false,
    is_active: true,
    sort_order: 1,
    subscriber_count: 0,
    ...overrides,
  }
}

describe('toAdminPlanSelectOptions', () => {
  it('includes both visible and hidden/archived plans with clear labels', () => {
    const options = toAdminPlanSelectOptions([
      mockPlan({ id: 'active-id', name: 'Growth', is_active: true }),
      mockPlan({ id: 'hidden-id', name: 'VIP Archived', is_active: false }),
    ])

    expect(options).toHaveLength(2)
    expect(options[0]?.value).toBe('active-id')
    expect(options[0]?.label).toContain('Growth')
    expect(options[0]?.label).not.toContain('(Hidden)')

    expect(options[1]?.value).toBe('hidden-id')
    expect(options[1]?.label).toContain('VIP Archived (Hidden)')
  })
})

describe('sanitizeAgencyOverrides', () => {
  it('preserves boolean features, positive extra quotas, and numeric or null max limits', () => {
    const cleaned = sanitizeAgencyOverrides({
      gps_tracking: true,
      invoices: false,
      extra_vehicles: 5,
      extra_team_members: 2,
      extra_drivers: 0, // ignored when < 1
      max_drivers: null, // explicit unlimited override
      max_vehicles: 20,
      unknown_field: 'ignored',
    })

    expect(cleaned).toEqual({
      gps_tracking: true,
      invoices: false,
      extra_vehicles: 5,
      extra_team_members: 2,
      max_drivers: null,
      max_vehicles: 20,
    })
  })
})

describe('wipeAgencyData', () => {
  it('uses platform-admins edge function when available and returns normalized counts', async () => {
    vi.mocked(invokeEdgeFunction).mockResolvedValueOnce({
      ok: true,
      storage_removed: 4,
      summary: {
        organization_id: 'org-1',
        vehicles_deleted: '3',
        customers_deleted: 2,
        rentals_deleted: 5,
      },
    })

    const result = await wipeAgencyData('org-1')
    expect(invokeEdgeFunction).toHaveBeenCalledWith('platform-admins', {
      action: 'wipe-agency-data',
      organization_id: 'org-1',
    })
    expect(result).toMatchObject({
      organization_id: 'org-1',
      vehicles_deleted: 3,
      customers_deleted: 2,
      rentals_deleted: 5,
      storage_removed: 4,
    })
  })

  it('falls back to platform_wipe_agency_data RPC if edge function lacks the action yet', async () => {
    vi.mocked(invokeEdgeFunction).mockRejectedValueOnce(
      new AppError('validation', 'That is not something admin accounts can do.'),
    )
    const rpc = vi.fn().mockResolvedValueOnce({
      data: { organization_id: 'org-2', vehicles_deleted: 1, rentals_deleted: 2 },
      error: null,
    })
    vi.mocked(getSupabaseClient).mockReturnValueOnce({ rpc } as never)

    const result = await wipeAgencyData('org-2')
    expect(rpc).toHaveBeenCalledWith('platform_wipe_agency_data', {
      p_organization_id: 'org-2',
    })
    expect(result.vehicles_deleted).toBe(1)
    expect(result.rentals_deleted).toBe(2)
  })

  it('rethrows permission errors without falling back silently', async () => {
    vi.mocked(invokeEdgeFunction).mockRejectedValueOnce(
      new AppError('permission', 'Only an admin account can do this.'),
    )

    await expect(wipeAgencyData('org-3')).rejects.toThrow('Only an admin account can do this.')
  })
})
