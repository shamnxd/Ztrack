// @vitest-environment node
/**
 * Plan feature toggles: normalization, member-scoped reading, and database triggers.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { TestDatabase, signUp } from './support/harness'

let db: TestDatabase

beforeAll(async () => {
  db = await TestDatabase.create()
}, 120_000)

afterAll(async () => {
  await db?.close()
})

describe('plan feature toggles', () => {
  it('stores all 8 feature toggles and enforces disabled modules in Postgres', async () => {
    const admin = await signUp(db, { email: 'admin@features.test', fullName: 'Admin' })
    const owner = await signUp(db, {
      email: 'owner@features.test',
      fullName: 'Agency Owner',
      organizationName: 'Basic Desk Rentals',
      currency: 'INR',
      timeZone: 'Asia/Kolkata',
    })
    const orgId = owner.organizationId!

    await db.asServiceRole(admin.userId, (session) =>
      session.sql(`select public.platform_service_grant_operator($1)`, [admin.userId]),
    )

    const [restrictedPlan] = await db.asUser(admin.userId, (session) =>
      session.sql<{ platform_create_plan: string }>(
        `select public.platform_create_plan(
           'Restricted Starter',
           'Core desk only',
           0,
           'INR',
           'month',
           0,
           null,
           false,
           '["Rentals only"]'::jsonb,
           $1::jsonb
         )`,
        [
          JSON.stringify({
            max_vehicles: 5,
            max_team_members: 2,
            calendar: false,
            expenses: false,
            financing: false,
            gps_tracking: false,
            reports: false,
            pdf_contracts: false,
            csv_exports: false,
            custom_branding: false,
          }),
        ],
      ),
    )

    await db.asUser(owner.userId, (session) =>
      session.sql(`select public.agency_select_free_plan($1, $2)`, [
        orgId,
        restrictedPlan!.platform_create_plan,
      ]),
    )

    const limitsRows = await db.asUser(owner.userId, (session) =>
      session.sql<{ organization_id: string; limits: Record<string, unknown> }>(
        `select * from public.my_agency_plan_limits()`,
      ),
    )
    expect(limitsRows).toHaveLength(1)
    expect(limitsRows[0]?.limits).toEqual({
      max_vehicles: 5,
      max_team_members: 2,
      calendar: false,
      expenses: false,
      financing: false,
      gps_tracking: false,
      reports: false,
      pdf_contracts: false,
      csv_exports: false,
      custom_branding: false,
    })

    const [category] = await db.sql<{ id: string }>(
      `select id from public.expense_categories where organization_id = $1 limit 1`,
      [orgId],
    )
    const [vehicle] = await db.sql<{ id: string }>(
      `insert into public.vehicles (organization_id, make, model, registration_plate, currency, daily_rate_minor)
       values ($1, 'Tata', 'Nexon', 'MH01AA0001', 'INR', 250000) returning id`,
      [orgId],
    )
    const [lender] = await db.sql<{ id: string }>(
      `insert into public.lenders (organization_id, name, kind)
       values ($1, 'HDFC Bank', 'bank') returning id`,
      [orgId],
    )

    // Database triggers block inserting into disabled modules even directly.
    await db.asUser(owner.userId, (session) =>
      session.expectRejection(
        () =>
          session.sql(
            `insert into public.expenses (organization_id, category_id, allocation, amount_minor, currency, incurred_on)
             values ($1, $2, 'overhead', 5000, 'INR', current_date)`,
            [orgId, category!.id],
          ),
        /Fleet expenses is not included in your current plan/i,
      ),
    )

    await db.asUser(owner.userId, (session) =>
      session.expectRejection(
        () =>
          session.sql(
            `insert into public.financing_agreements (
               organization_id, vehicle_id, lender_id, agreement_type, mode, currency,
               financed_amount_minor, installment_amount_minor, installments_count,
               payment_frequency, first_payment_on, schedule_anchor_day, starts_on
             ) values (
               $1, $2, $3, 'loan', 'simple', 'INR',
               100000, 10000, 10, 'monthly', current_date, 1, current_date
             )`,
            [orgId, vehicle!.id, lender!.id],
          ),
        /Vehicle financing is not included in your current plan/i,
      ),
    )

    await db.asServiceRole(owner.userId, (session) =>
      session.expectRejection(
        () =>
          session.sql(
            `insert into public.gps_provider_connections (organization_id, provider, label, base_url)
             values ($1, 'traccar', 'Main Traccar', 'https://gps.example.com')`,
            [orgId],
          ),
        /GPS tracking is not included in your current plan/i,
      ),
    )

    // Re-enabling a feature on the plan immediately lifts the restriction.
    await db.asUser(admin.userId, (session) =>
      session.sql(
        `select public.platform_update_plan($1, 'Restricted Starter', 'Now with expenses', 1, 0, null, false, null, $2::jsonb)`,
        [
          restrictedPlan!.platform_create_plan,
          JSON.stringify({
            max_vehicles: 5,
            max_team_members: 2,
            expenses: true,
            financing: false,
            gps_tracking: false,
          }),
        ],
      ),
    )

    await db.asUser(owner.userId, (session) =>
      session.sql(
        `insert into public.expenses (organization_id, category_id, allocation, amount_minor, currency, incurred_on)
         values ($1, $2, 'overhead', 5000, 'INR', current_date)`,
        [orgId, category!.id],
      ),
    )
  })
})
