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

describe('sales quotations module & feature gating', () => {
  it('defaults quotations off, unlocks via admin override, auto-numbers quotes, updates in place, and isolates tenants', async () => {
    const admin = await signUp(db, { email: 'admin@quotes.test', fullName: 'Platform Admin' })
    const owner = await signUp(db, {
      email: 'owner@quotes.test',
      fullName: 'Al Yusr Owner',
      organizationName: 'Al Yusr Rent a Car',
      currency: 'OMR',
      timeZone: 'Asia/Muscat',
      countryCode: 'OM',
    })
    const otherOwner = await signUp(db, {
      email: 'other@quotes.test',
      fullName: 'Other Owner',
      organizationName: 'Other Agency',
      currency: 'OMR',
      timeZone: 'Asia/Muscat',
      countryCode: 'OM',
    })

    const orgId = owner.organizationId!
    const otherOrgId = otherOwner.organizationId!

    await db.asServiceRole(admin.userId, (session) =>
      session.sql(`select public.platform_service_grant_operator($1)`, [admin.userId]),
    )

    // 1. Default feature state is false.
    const [flagBefore] = await db.asUser(owner.userId, (session) =>
      session.sql<{ enabled: boolean }>(
        `select app.agency_has_feature($1, 'quotations') as enabled`,
        [orgId],
      ),
    )
    expect(flagBefore?.enabled).toBe(false)

    // 2. Quotation insert and settings RPC are blocked while disabled.
    await expect(
      db.asUser(owner.userId, (session) =>
        session.sql(
          `insert into public.quotations (organization_id, quotation_number, recipient_name, currency, items)
           values ($1, '', 'Global Travel', 'OMR', '[{"vehicle_id":null,"vehicle_model":"Nissan Sunny","unit":"1 Month","price_minor":140000}]'::jsonb)`,
          [orgId],
        ),
      ),
    ).rejects.toThrow()

    await expect(
      db.asUser(owner.userId, (session) =>
        session.sql(
          `select public.quotation_update_settings($1, 'ALY', 10, '1. Free 3000km/month')`,
          [orgId],
        ),
      ),
    ).rejects.toThrow(/Quotations are not enabled/i)

    // 3. Platform Admin enables quotations for this agency.
    await db.asUser(admin.userId, (session) =>
      session.sql(`select public.platform_set_agency_feature_overrides($1, $2::jsonb)`, [
        orgId,
        JSON.stringify({ quotations: true }),
      ]),
    )

    const [flagAfter] = await db.asUser(owner.userId, (session) =>
      session.sql<{ enabled: boolean }>(
        `select app.agency_has_feature($1, 'quotations') as enabled`,
        [orgId],
      ),
    )
    expect(flagAfter?.enabled).toBe(true)

    // Still disabled for the second agency.
    const [otherFlag] = await db.asUser(otherOwner.userId, (session) =>
      session.sql<{ enabled: boolean }>(
        `select app.agency_has_feature($1, 'quotations') as enabled`,
        [otherOrgId],
      ),
    )
    expect(otherFlag?.enabled).toBe(false)

    // 4. Configure prefix, next sequence number & default terms via RPC.
    const [updatedSettings] = await db.asUser(owner.userId, (session) =>
      session.sql<{
        quotation_prefix: string
        quotation_next_number: number
        quotation_terms: string | null
      }>(
        `select quotation_prefix, quotation_next_number, quotation_terms
         from public.quotation_update_settings($1, 'ALY', 5, $2)`,
        [orgId, '1. 3000kms free for 1 month\n2. Fuel excluded'],
      ),
    )
    expect(updatedSettings?.quotation_prefix).toBe('ALY')
    expect(updatedSettings?.quotation_next_number).toBe(5)
    expect(updatedSettings?.quotation_terms).toContain('3000kms free')

    // 5. Creating a quotation with blank number auto-assigns ALY-0005 & bumps counter to 6.
    const [createdQuote] = await db.asUser(owner.userId, (session) =>
      session.sql<{ id: string; quotation_number: string; recipient_name: string }>(
        `insert into public.quotations (
           organization_id, quotation_number, quote_date, recipient_name, currency, items, terms
         ) values (
           $1, '', '2026-07-15', 'Global Travel', 'OMR',
           '[{"vehicle_id":null,"vehicle_model":"Nissan Sunny","unit":"1 Month","price_minor":140000}]'::jsonb,
           '1. 3000kms free for 1 month'
         )
         returning id, quotation_number, recipient_name`,
        [orgId],
      ),
    )
    expect(createdQuote?.quotation_number).toBe('ALY-0005')
    expect(createdQuote?.recipient_name).toBe('Global Travel')

    const [settingsAfterInsert] = await db.asUser(owner.userId, (session) =>
      session.sql<{ quotation_next_number: number }>(
        `select quotation_next_number from public.organization_settings where organization_id = $1`,
        [orgId],
      ),
    )
    expect(settingsAfterInsert?.quotation_next_number).toBe(6)

    // 6. Updating the same quotation updates it in place (no versioning).
    const [updatedQuote] = await db.asUser(owner.userId, (session) =>
      session.sql<{ id: string; recipient_name: string }>(
        `update public.quotations
         set recipient_name = 'Global Travel LLC'
         where id = $1
         returning id, recipient_name`,
        [createdQuote!.id],
      ),
    )
    expect(updatedQuote?.id).toBe(createdQuote!.id)
    expect(updatedQuote?.recipient_name).toBe('Global Travel LLC')

    // 7. Cross-tenant isolation holds even if another agency enables quotations later.
    await db.asUser(admin.userId, (session) =>
      session.sql(`select public.platform_set_agency_feature_overrides($1, $2::jsonb)`, [
        otherOrgId,
        JSON.stringify({ quotations: true }),
      ]),
    )
    const crossTenantRows = await db.asUser(otherOwner.userId, (session) =>
      session.sql<{ id: string }>(`select id from public.quotations where id = $1`, [
        createdQuote!.id,
      ]),
    )
    expect(crossTenantRows).toHaveLength(0)
  })
})
