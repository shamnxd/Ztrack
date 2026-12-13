import { describe, expect, it } from 'vitest'

import type { PlatformPlanRow } from '@/types/database'

import { sanitizeAgencyOverrides, toAdminPlanSelectOptions } from './api'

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
