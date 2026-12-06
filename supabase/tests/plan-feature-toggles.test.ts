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
  it('stores all 17 feature toggles + max_drivers and enforces disabled modules & quotas in Postgres', async () => {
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
            max_drivers: 1,
            calendar: false,
            drivers: false,
            maintenance: false,
            compliance: false,
            tolls_and_fines: false,
            accounts_receivable: false,
            accounts_payable: false,
            invoices: false,
            security_deposits: false,
            expenses: false,
            financing: false,
            gps_tracking: false,
            reports: false,
            pdf_contracts: false,
            csv_exports: false,
            custom_branding: false,
            support: false,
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
      max_drivers: 1,
      calendar: false,
      drivers: false,
      maintenance: false,
      compliance: false,
      tolls_and_fines: false,
      accounts_receivable: false,
      accounts_payable: false,
      invoices: false,
      security_deposits: false,
      expenses: false,
      financing: false,
      gps_tracking: false,
      reports: false,
      pdf_contracts: false,
      csv_exports: false,
      custom_branding: false,
      support: false,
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
    const [customer] = await db.sql<{ id: string }>(
      `insert into public.customers (organization_id, customer_type, first_name, last_name)
       values ($1, 'individual', 'Asha', 'Nair') returning id`,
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

    await db.asUser(owner.userId, (session) =>
      session.expectRejection(
        () =>
          session.sql(
            `insert into public.drivers (organization_id, full_name, currency)
             values ($1, 'Ravi Kumar', 'INR')`,
            [orgId],
          ),
        /Driver management is not included in your current plan/i,
      ),
    )

    await db.asUser(owner.userId, (session) =>
      session.expectRejection(
        () =>
          session.sql(
            `insert into public.ap_bills (organization_id, payee_name, description, currency, issued_on, due_on, total_minor)
             values ($1, 'City Garage', 'Brake pads', 'INR', current_date, current_date + 7, 15000)`,
            [orgId],
          ),
        /Accounts payable is not included in your current plan/i,
      ),
    )

    await db.asUser(owner.userId, (session) =>
      session.expectRejection(
        () =>
          session.sql(
            `insert into public.maintenance_records (organization_id, vehicle_id, service_type, title, currency)
             values ($1, $2, 'preventive', '40k service', 'INR')`,
            [orgId, vehicle!.id],
          ),
        /Maintenance & service is not included in your current plan/i,
      ),
    )

    await db.asUser(owner.userId, (session) =>
      session.expectRejection(
        () =>
          session.sql(
            `insert into public.tolls_and_fines (organization_id, vehicle_id, kind, occurred_at, description, currency, amount_minor)
             values ($1, $2, 'toll', now(), 'Airport toll', 'INR', 1500)`,
            [orgId, vehicle!.id],
          ),
        /Tolls & traffic fines is not included in your current plan/i,
      ),
    )

    await db.asUser(owner.userId, (session) =>
      session.expectRejection(
        () =>
          session.sql(
            `insert into public.invoices (organization_id, customer_id, invoice_number, currency, issued_on, subtotal_minor, tax_rate_bps, tax_minor, total_minor, line_summary)
             values ($1, $2, 'INV-0001', 'INR', current_date, 10000, 0, 0, 10000, 'Hire')`,
            [orgId, customer!.id],
          ),
        /Invoices & credit notes is not included in your current plan/i,
      ),
    )

    // Re-enabling a feature on the plan immediately lifts the restriction, while max_drivers still enforces the active driver cap.
    await db.asUser(admin.userId, (session) =>
      session.sql(
        `select public.platform_update_plan($1, 'Restricted Starter', 'Now with expenses & 1 driver', 1, 0, null, false, null, $2::jsonb)`,
        [
          restrictedPlan!.platform_create_plan,
          JSON.stringify({
            max_vehicles: 5,
            max_team_members: 2,
            max_drivers: 1,
            expenses: true,
            drivers: true,
            financing: false,
            gps_tracking: false,
          }),
        ],
      ),
    )

    await db.asUser(owner.userId, (session) =>
      session.sql(
        `insert into public.drivers (organization_id, full_name, currency)
         values ($1, 'Ravi Kumar', 'INR')`,
        [orgId],
      ),
    )

    await db.asUser(owner.userId, (session) =>
      session.expectRejection(
        () =>
          session.sql(
            `insert into public.drivers (organization_id, full_name, currency)
             values ($1, 'Second Driver', 'INR')`,
            [orgId],
          ),
        /Your current plan allows up to 1 active drivers/i,
      ),
    )

    const [overview] = await db.asUser(owner.userId, (session) =>
      session.sql<{ driver_count: number }>(
        `select driver_count from public.agency_plan_overview($1)`,
        [orgId],
      ),
    )
    expect(Number(overview?.driver_count)).toBe(1)

    await db.asUser(owner.userId, (session) =>
      session.sql(
        `insert into public.expenses (organization_id, category_id, allocation, amount_minor, currency, incurred_on)
         values ($1, $2, 'overhead', 5000, 'INR', current_date)`,
        [orgId, category!.id],
      ),
    )
  })
})
