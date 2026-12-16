// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { TestDatabase, signUp } from './support/harness'

let db: TestDatabase

beforeAll(async () => {
  db = await TestDatabase.create()
}, 120_000)

afterAll(async () => {
  await db?.close()
})

describe('temporary 1-hour demo accounts & auto-cleanup', () => {
  it('provisions custom features & limits (limited or unlimited), enforces 1-hour expiry, and deletes account + all records', async () => {
    const admin = await signUp(db, { email: 'admin@demo-ttl.test', fullName: 'Platform Admin' })
    const realAgency = await signUp(db, {
      email: 'real@demo-ttl.test',
      fullName: 'Real Agency',
      organizationName: 'Real Fleet LLC',
      currency: 'USD',
    })
    await db.asServiceRole(admin.userId, (session) =>
      session.sql(`select public.platform_service_grant_operator($1)`, [admin.userId]),
    )

    const demoEmail = 'demo-abc1234@demo.ztrack.local'
    const demoAuth = await signUp(db, { email: demoEmail, fullName: 'Temp Demo' })
    const demoUserId = demoAuth.userId

    // Non-operator cannot list or provision demos.
    await expect(
      db.asUser(realAgency.userId, (session) =>
        session.sql(`select * from public.platform_demo_list()`),
      ),
    ).rejects.toThrow(/admin/i)

    // Provision demo with quotations enabled, gps_tracking disabled, max_vehicles = 2, unlimited drivers/members.
    const overrides = {
      quotations: true,
      gps_tracking: false,
      calendar: true,
      max_vehicles: 2,
      max_team_members: null,
      max_drivers: null,
    }
    const [demoRow] = await db.sql<{
      id: string
      organization_id: string
      user_id: string
      demo_email: string
      expires_at: string
    }>(
      `select id, organization_id, user_id, demo_email, expires_at::text
       from public.platform_service_provision_demo($1, $2, 'Explore Demo', $3::jsonb, $3::jsonb, $4::jsonb, $5)`,
      [
        demoUserId,
        demoEmail,
        JSON.stringify(overrides),
        JSON.stringify({ max_vehicles: 2, max_team_members: null, max_drivers: null }),
        admin.userId,
      ],
    )

    expect(demoRow?.demo_email).toBe(demoEmail)
    const demoOrgId = demoRow!.organization_id
    const ttlMs = new Date(demoRow!.expires_at).getTime() - Date.now()
    expect(ttlMs).toBeGreaterThan(50 * 60_000)
    expect(ttlMs).toBeLessThanOrEqual(65 * 60_000)

    // Admin sees the demo in platform_demo_list().
    const listed = await db.asUser(admin.userId, (session) =>
      session.sql<{ id: string; demo_email: string }>(
        `select id, demo_email from public.platform_demo_list()`,
      ),
    )
    expect(listed.some((row) => row.id === demoRow!.id)).toBe(true)

    // Demo user creates records (2 vehicles allowed, 3rd hits max_vehicles=2; quotation allowed).
    await db.asUser(demoUserId, async (session) => {
      await session.sql(
        `insert into public.vehicles (organization_id, make, model, registration_plate, currency)
         values ($1, 'Toyota', 'Corolla', 'DEMO-1', 'OMR'),
                ($1, 'Nissan', 'Sunny', 'DEMO-2', 'OMR')`,
        [demoOrgId],
      )

      await expect(
        session.sql(
          `insert into public.vehicles (organization_id, make, model, registration_plate, currency)
           values ($1, 'Kia', 'Cerato', 'DEMO-3', 'OMR')`,
          [demoOrgId],
        ),
      ).rejects.toThrow()

      await session.sql(
        `insert into public.quotations (organization_id, quotation_number, recipient_name, currency, items)
         values ($1, '', 'Prospect Co', 'OMR', '[{"vehicle_id":null,"vehicle_model":"Nissan Sunny","unit":"1 Month","price_minor":140000}]'::jsonb)`,
        [demoOrgId],
      )
    })

    // Simulate 1 hour passing -> expires_at <= now().
    await db.sql(
      `update public.platform_demo_accounts set expires_at = now() - interval '1 minute' where id = $1`,
      [demoRow!.id],
    )

    // Expired demo writes are immediately blocked even before cleanup runs.
    await expect(
      db.asUser(demoUserId, (session) =>
        session.sql(
          `insert into public.customers (organization_id, first_name, last_name)
           values ($1, 'Late', 'Customer')`,
          [demoOrgId],
        ),
      ),
    ).rejects.toThrow(/expired/i)

    // Run cleanup -> removes demo records, organization, profile, demo row, and auth.users account.
    const [cleanupRes] = await db.asUser(admin.userId, (session) =>
      session.sql<{ count: number }>(`select public.platform_cleanup_expired_demos() as count`),
    )
    expect(cleanupRes?.count).toBe(1)

    const [remaining] = await db.sql<{
      orgs: number
      vehicles: number
      quotations: number
      demos: number
      profiles: number
      auth_users: number
    }>(
      `select
         (select count(*)::int from public.organizations where id = $1) as orgs,
         (select count(*)::int from public.vehicles where organization_id = $1) as vehicles,
         (select count(*)::int from public.quotations where organization_id = $1) as quotations,
         (select count(*)::int from public.platform_demo_accounts where id = $2) as demos,
         (select count(*)::int from public.profiles where id = $3) as profiles,
         (select count(*)::int from auth.users where id = $3) as auth_users`,
      [demoOrgId, demoRow!.id, demoUserId],
    )

    expect(remaining).toEqual({
      orgs: 0,
      vehicles: 0,
      quotations: 0,
      demos: 0,
      profiles: 0,
      auth_users: 0,
    })

    // Non-demo agency remains untouched.
    const [realOrgCount] = await db.sql<{ count: number }>(
      `select count(*)::int as count from public.organizations where id = $1`,
      [realAgency.organizationId],
    )
    expect(realOrgCount?.count).toBe(1)
  })
})
