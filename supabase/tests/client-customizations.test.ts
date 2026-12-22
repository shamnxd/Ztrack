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

describe('client customizations, commission AP sync, movements & receipts', () => {
  it('enforces per-agency feature toggles, syncs rental commission payables, allows non-blocking movements, and assigns receipt numbers', async () => {
    const admin = await signUp(db, { email: 'admin@custom.test', fullName: 'Admin User' })
    const owner = await signUp(db, {
      email: 'owner@custom.test',
      fullName: 'Oman Owner',
      organizationName: 'Al Arabia Rentals',
      currency: 'OMR',
      timeZone: 'Asia/Muscat',
      countryCode: 'OM',
    })
    const orgId = owner.organizationId!

    await db.asServiceRole(admin.userId, (session) =>
      session.sql(`select public.platform_service_grant_operator($1)`, [admin.userId]),
    )

    // Non-operator cannot read or modify overrides.
    await expect(
      db.asUser(owner.userId, (session) =>
        session.sql(`select public.platform_set_agency_feature_overrides($1, $2::jsonb)`, [
          orgId,
          JSON.stringify({ commission_pricing: true }),
        ]),
      ),
    ).rejects.toThrow(/admin area/i)

    const [veh] = await db.sql<{ id: string }>(
      `insert into public.vehicles (organization_id, make, model, registration_plate, currency, daily_rate_minor)
       values ($1, 'Toyota', 'Yaris', '5444 TH', 'OMR', 8000) returning id`,
      [orgId],
    )
    const [cust] = await db.sql<{ id: string }>(
      `insert into public.customers (organization_id, customer_type, first_name, last_name, name_ar)
       values ($1, 'individual', 'Ahmed', 'Harthy', 'أحمد الحارثي') returning id`,
      [orgId],
    )

    // Create a rental (8.000 OMR for 2 days = 16.000 OMR) while commission add-on is still disabled.
    const [rental] = await db.asUser(owner.userId, (session) =>
      session.sql<{ id: string }>(
        `select id from public.rental_create(
          $1, $2, $3, $3, '{}'::uuid[],
          '2027-01-10T09:00:00Z'::timestamptz,
          '2027-01-12T09:00:00Z'::timestamptz,
          'Muscat', 'Muscat', 'OMR', 8000, 2, 50000, 0, null, null,
          '[{"kind":"base_rental","description":"Rental 2 days","quantity":2,"unit_amount_minor":8000,"amount_minor":16000,"is_taxable":true,"sort_order":0}]'::jsonb,
          true
        )`,
        [orgId, veh!.id, cust!.id],
      ),
    )

    // Commission RPC refuses while disabled.
    await expect(
      db.asUser(owner.userId, (session) =>
        session.sql(
          `select public.rental_set_commission($1, 'per_day', 2000, 4000, 'Hotel Partner', null, null)`,
          [rental!.id],
        ),
      ),
    ).rejects.toThrow(/Commission pricing is not enabled/i)

    // Enable commission_pricing + bilingual_arabic_agreement for this agency via Platform Admin.
    await db.asUser(admin.userId, (session) =>
      session.sql(`select public.platform_set_agency_feature_overrides($1, $2::jsonb)`, [
        orgId,
        JSON.stringify({ commission_pricing: true, bilingual_arabic_agreement: true }),
      ]),
    )

    const [limitsRow] = await db.asUser(owner.userId, (session) =>
      session.sql<{ limits: Record<string, unknown> }>(
        `select limits from public.my_agency_plan_limits()`,
      ),
    )
    expect(limitsRow?.limits.commission_pricing).toBe(true)
    expect(limitsRow?.limits.bilingual_arabic_agreement).toBe(true)

    // Now set commission: 2.000 OMR/day * 2 days = 4.000 OMR total.
    await db.asUser(owner.userId, (session) =>
      session.sql(
        `select public.rental_set_commission($1, 'per_day', 2000, 4000, 'Grand Hotel Desk', null, null)`,
        [rental!.id],
      ),
    )

    const bills = await db.sql<{ payee_name: string; total_minor: number; rental_id: string }>(
      `select payee_name, total_minor::int, rental_id from public.ap_bills where organization_id = $1`,
      [orgId],
    )
    expect(bills).toHaveLength(1)
    expect(bills[0]?.payee_name).toBe('Grand Hotel Desk')
    expect(bills[0]?.total_minor).toBe(4000)
    expect(bills[0]?.rental_id).toBe(rental!.id)

    // Issue contract and check bilingual Arabic snapshot fields.
    const [contractRow] = await db.asUser(owner.userId, (session) =>
      session.sql<{
        snapshot: { agency: { bilingual_agreement_enabled: boolean }; renter: { name_ar: string } }
      }>(`select snapshot from public.rental_issue_contract($1, null)`, [rental!.id]),
    )
    expect(contractRow?.snapshot.agency.bilingual_agreement_enabled).toBe(true)
    expect(contractRow?.snapshot.renter.name_ar).toBe('أحمد الحارثي')

    // Non-revenue movement on another window (or even overlapping) does NOT block vehicle availability!
    await db.asUser(owner.userId, (session) =>
      session.sql(
        `insert into public.vehicle_movements (organization_id, vehicle_id, operator_name, movement_type, status, started_at, ended_at)
         values ($1, $2, 'Staff Driver', 'workshop', 'returned', '2027-02-01T08:00:00Z', '2027-02-03T18:00:00Z')`,
        [orgId, veh!.id],
      ),
    )

    const avail = await db.asUser(owner.userId, (session) =>
      session.sql<{ vehicles_available_between: string }>(
        `select public.vehicles_available_between($1, '2027-02-02T09:00:00Z'::timestamptz, '2027-02-04T09:00:00Z'::timestamptz)`,
        [orgId],
      ),
    )
    expect(avail.map((r) => r.vehicles_available_between)).toContain(veh!.id)

    // Payments inbound auto-assign sequential receipt_number.
    const [p1] = await db.asUser(owner.userId, (session) =>
      session.sql<{ receipt_number: string }>(
        `insert into public.payments (organization_id, rental_id, customer_id, direction, purpose, method, amount_minor, currency)
         values ($1, $2, $3, 'inbound', 'rental_charge', 'cash', 16000, 'OMR')
         returning receipt_number`,
        [orgId, rental!.id, cust!.id],
      ),
    )
    expect(p1?.receipt_number).toBe('RCP-0001')

    const [p2] = await db.asUser(owner.userId, (session) =>
      session.sql<{ receipt_number: string }>(
        `insert into public.payments (organization_id, customer_id, direction, purpose, method, amount_minor, currency)
         values ($1, $2, 'inbound', 'deposit', 'card', 50000, 'OMR')
         returning receipt_number`,
        [orgId, cust!.id],
      ),
    )
    expect(p2?.receipt_number).toBe('RCP-0002')
  }, 60_000)

  it('supports rental rate plans, editable allowed KM, and mid-rental replacement vehicles with combined KM', async () => {
    const owner = await signUp(db, {
      email: 'swap-owner@custom.test',
      fullName: 'Swap Owner',
      organizationName: 'Muscat Fleet',
      currency: 'OMR',
      timeZone: 'Asia/Muscat',
      countryCode: 'OM',
    })
    const orgId = owner.organizationId!

    const [carA] = await db.sql<{ id: string }>(
      `insert into public.vehicles (organization_id, make, model, registration_plate, currency, daily_rate_minor, odometer)
       values ($1, 'Toyota', 'Corolla', '1001 AA', 'OMR', 10000, 50000) returning id`,
      [orgId],
    )
    const [carB] = await db.sql<{ id: string }>(
      `insert into public.vehicles (organization_id, make, model, registration_plate, currency, daily_rate_minor, odometer)
       values ($1, 'Hyundai', 'Elantra', '2002 BB', 'OMR', 10000, 12000) returning id`,
      [orgId],
    )
    const [cust] = await db.sql<{ id: string }>(
      `insert into public.customers (organization_id, customer_type, first_name, last_name)
       values ($1, 'individual', 'Salim', 'Al-Busaidi') returning id`,
      [orgId],
    )

    // Create a weekly rental with custom higher KM limit (1600 KM) and OMR 0.050/km excess rate.
    const [rental] = await db.asUser(owner.userId, (session) =>
      session.sql<{
        id: string
        rate_plan: string
        kms_allowed: number
        excess_km_rate_minor: number
      }>(
        `select id, rate_plan::text, kms_allowed, excess_km_rate_minor::int
         from public.rental_create(
          $1, $2, $3, $3, '{}'::uuid[],
          now() - interval '2 days',
          now() + interval '5 days',
          'Muscat', 'Muscat', 'OMR', 10000, 7, 50000, 0, null, null,
          '[{"kind":"base_rental","description":"7 days","quantity":7,"unit_amount_minor":10000,"amount_minor":70000,"is_taxable":true,"sort_order":0}]'::jsonb,
          true, null, 0,
          'weekly'::public.rental_rate_plan, 1600, 50
        )`,
        [orgId, carA!.id, cust!.id],
      ),
    )
    expect(rental?.rate_plan).toBe('weekly')
    expect(rental?.kms_allowed).toBe(1600)
    expect(rental?.excess_km_rate_minor).toBe(50)

    // Check out Car A at 50,000 km.
    await db.asUser(owner.userId, (session) =>
      session.sql(
        `select public.rental_check_out($1, 50000, 100::smallint, 'Clean', now() - interval '2 days')`,
        [rental!.id],
      ),
    )

    // Swap mid-rental to Car B (maintenance): Car A driven 50,000 -> 50,500 (500 km), Car B starts at 12,000.
    await db.asUser(owner.userId, (session) =>
      session.sql(
        `select public.rental_swap_vehicle(
          $1, $2, 50500, 12000, 75::smallint, 100::smallint,
          'maintenance', '20k service', now() - interval '1 hour', true
        )`,
        [rental!.id, carB!.id],
      ),
    )

    const [carAState] = await db.sql<{ status: string; odometer: number }>(
      `select status::text, odometer from public.vehicles where id = $1`,
      [carA!.id],
    )
    expect(carAState?.status).toBe('maintenance')
    expect(carAState?.odometer).toBe(50500)

    // Check in Car B at 13,350 km (1,350 km on Car B, even though 13,350 < Car A's 50,000!).
    await db.asUser(owner.userId, (session) =>
      session.sql(
        `select public.rental_check_in($1, 13350, 100::smallint, 'Returned clean', now())`,
        [rental!.id],
      ),
    )

    // Combined KM = 500 (Car A) + 1,350 (Car B) = 1,850 KM.
    const [board] = await db.asUser(owner.userId, (session) =>
      session.sql<{ total_driven_km: number; vehicle_leg_count: number; rate_plan: string }>(
        `select total_driven_km, vehicle_leg_count, rate_plan::text from public.rental_board where id = $1`,
        [rental!.id],
      ),
    )
    expect(board?.total_driven_km).toBe(1850)
    expect(board?.vehicle_leg_count).toBe(2)
    expect(board?.rate_plan).toBe('weekly')

    // Contract snapshot includes both vehicle legs and combined total_driven_km.
    const [contract] = await db.asUser(owner.userId, (session) =>
      session.sql<{
        snapshot: {
          rental: { rate_plan: string; kms_allowed: number }
          handover: { total_driven_km: number }
          vehicle_assignments: Array<{ registration_plate: string; driven_km: number }>
        }
      }>(`select snapshot from public.rental_issue_contract($1, 'Post-swap summary')`, [
        rental!.id,
      ]),
    )
    expect(contract?.snapshot.rental.rate_plan).toBe('weekly')
    expect(contract?.snapshot.rental.kms_allowed).toBe(1600)
    expect(contract?.snapshot.handover.total_driven_km).toBe(1850)
    expect(contract?.snapshot.vehicle_assignments).toHaveLength(2)
    expect(contract?.snapshot.vehicle_assignments[0]?.registration_plate).toBe('1001 AA')
    expect(contract?.snapshot.vehicle_assignments[0]?.driven_km).toBe(500)
    expect(contract?.snapshot.vehicle_assignments[1]?.registration_plate).toBe('2002 BB')
    expect(contract?.snapshot.vehicle_assignments[1]?.driven_km).toBe(1350)
  }, 60_000)

  it('keeps contract templates private and lets only platform admin assign them to an agency', async () => {
    const admin = await signUp(db, { email: 'tpl-admin@custom.test', fullName: 'Template Admin' })
    const owner = await signUp(db, {
      email: 'tpl-owner@custom.test',
      fullName: 'Template Owner',
      organizationName: 'Private Templates Agency',
      currency: 'OMR',
      timeZone: 'Asia/Muscat',
      countryCode: 'OM',
    })
    const orgId = owner.organizationId!

    await db.asServiceRole(admin.userId, (session) =>
      session.sql(`select public.platform_service_grant_operator($1)`, [admin.userId]),
    )

    // Agency users cannot read or set private contract templates.
    await expect(
      db.asUser(owner.userId, (session) =>
        session.sql(
          `select public.platform_set_agency_contract_template($1, 'classic_corporate')`,
          [orgId],
        ),
      ),
    ).rejects.toThrow(/admin area/i)

    const [veh] = await db.sql<{ id: string }>(
      `insert into public.vehicles (organization_id, make, model, registration_plate, currency, daily_rate_minor)
       values ($1, 'Nissan', 'Altima', '7788 CC', 'OMR', 9000) returning id`,
      [orgId],
    )
    const [cust] = await db.sql<{ id: string }>(
      `insert into public.customers (organization_id, customer_type, first_name, last_name)
       values ($1, 'individual', 'Tariq', 'Al-Lawati') returning id`,
      [orgId],
    )
    const [rental] = await db.asUser(owner.userId, (session) =>
      session.sql<{ id: string }>(
        `select id from public.rental_create(
          $1, $2, $3, $3, '{}'::uuid[],
          '2027-03-01T09:00:00Z'::timestamptz,
          '2027-03-04T09:00:00Z'::timestamptz,
          'Muscat', 'Muscat', 'OMR', 9000, 3, 50000, 0, null, null,
          '[{"kind":"base_rental","description":"3 days","quantity":3,"unit_amount_minor":9000,"amount_minor":27000,"is_taxable":true,"sort_order":0}]'::jsonb,
          true
        )`,
        [orgId, veh!.id, cust!.id],
      ),
    )

    // Platform Admin assigns 'classic_corporate' template.
    const [assigned] = await db.asUser(admin.userId, (session) =>
      session.sql<{ template: string }>(
        `select public.platform_set_agency_contract_template($1, 'classic_corporate') as template`,
        [orgId],
      ),
    )
    expect(assigned?.template).toBe('classic_corporate')

    // Issuing contract resolves the private admin-assigned template.
    const [contract1] = await db.asUser(owner.userId, (session) =>
      session.sql<{
        snapshot: { agency: { agreement_template: string; bilingual_agreement_enabled: boolean } }
      }>(`select snapshot from public.rental_issue_contract($1, null)`, [rental!.id]),
    )
    expect(contract1?.snapshot.agency.agreement_template).toBe('classic_corporate')
    expect(contract1?.snapshot.agency.bilingual_agreement_enabled).toBe(false)

    // Agency owner can edit contract terms & policies at any time in organization_settings.
    await db.asUser(owner.userId, (session) =>
      session.sql(
        `update public.organization_settings set contract_terms = 'Always editable terms' where organization_id = $1`,
        [orgId],
      ),
    )
    const [updatedSettings] = await db.asUser(owner.userId, (session) =>
      session.sql<{ contract_terms: string }>(
        `select contract_terms from public.organization_settings where organization_id = $1`,
        [orgId],
      ),
    )
    expect(updatedSettings?.contract_terms).toBe('Always editable terms')
  }, 60_000)

  it('matches Arabic customers and assigned drivers across hamza and ta-marbuta variants', async () => {
    const owner = await signUp(db, {
      email: 'arabic-search@custom.test',
      fullName: 'Arabic Search Owner',
      organizationName: 'Arabic Search Agency',
      currency: 'OMR',
      timeZone: 'Asia/Muscat',
      countryCode: 'OM',
    })
    const orgId = owner.organizationId!
    const userId = owner.userId

    const [cust] = await db.asUser(userId, (session) =>
      session.sql<{ id: string }>(
        `insert into public.customers (organization_id, customer_type, first_name, last_name, name_ar, created_by)
         values ($1, 'individual', 'Ahmed', 'Al Harthy', 'أحمد الحارثي', $2) returning id`,
        [orgId, userId],
      ),
    )

    const [driver] = await db.asUser(userId, (session) =>
      session.sql<{ id: string }>(
        `insert into public.drivers (organization_id, full_name, name_ar, currency, created_by)
         values ($1, 'Elite Driver', 'شركة النخبة', 'OMR', $2) returning id`,
        [orgId, userId],
      ),
    )

    const [veh] = await db.asUser(userId, (session) =>
      session.sql<{ id: string }>(
        `insert into public.vehicles (organization_id, make, model, registration_plate, odometer, daily_rate_minor, currency)
         values ($1, 'Toyota', 'Corolla', 'AR-909', 1000, 9000, 'OMR') returning id`,
        [orgId],
      ),
    )

    const [rental] = await db.asUser(userId, (session) =>
      session.sql<{ id: string }>(
        `select id from public.rental_create(
          $1, $2, $3, $3, '{}'::uuid[],
          '2027-04-01T09:00:00Z'::timestamptz,
          '2027-04-04T09:00:00Z'::timestamptz,
          'Muscat', 'Muscat', 'OMR', 9000, 3, 50000, 0, null, null,
          '[{"kind":"base_rental","description":"3 days","quantity":3,"unit_amount_minor":9000,"amount_minor":27000,"is_taxable":true,"sort_order":0}]'::jsonb,
          true, $4, 0, 'daily'::public.rental_rate_plan
        )`,
        [orgId, veh!.id, cust!.id, driver!.id],
      ),
    )

    // Querying without hamza (`احمد`) matches `أحمد الحارثي` in customer_directory & rental_board
    const dirRows = await db.asUser(userId, (session) =>
      session.sql<{ customer_id: string; name_ar: string }>(
        `select customer_id, name_ar from public.customer_directory
         where organization_id = $1 and name_search_normalized ilike '%احمد%'`,
        [orgId],
      ),
    )
    expect(dirRows).toHaveLength(1)
    expect(dirRows[0]?.customer_id).toBe(cust!.id)

    // Querying without hamza / ta marbuta (`احمد`, `نخبه`) matches rental_board
    const boardRows = await db.asUser(userId, (session) =>
      session.sql<{ id: string; customer_name_ar: string; assigned_driver_name_ar: string }>(
        `select id, customer_name_ar, assigned_driver_name_ar from public.rental_board
         where organization_id = $1
           and customer_name_search_normalized ilike '%احمد%'
           and assigned_driver_name_search_normalized ilike '%نخبه%'`,
        [orgId],
      ),
    )
    expect(boardRows).toHaveLength(1)
    expect(boardRows[0]?.id).toBe(rental!.id)
    expect(boardRows[0]?.assigned_driver_name_ar).toBe('شركة النخبة')
  }, 60_000)

  it('grants extra vehicle/driver limits and unlocks extra features on top of the same plan', async () => {
    const admin = await signUp(db, { email: 'limits-admin@custom.test', fullName: 'Limits Admin' })
    const owner = await signUp(db, {
      email: 'limits-owner@custom.test',
      fullName: 'Limits Owner',
      organizationName: 'Quota Override Agency',
      currency: 'OMR',
      timeZone: 'Asia/Muscat',
      countryCode: 'OM',
    })
    const orgId = owner.organizationId!

    await db.asServiceRole(admin.userId, (session) =>
      session.sql(`select public.platform_service_grant_operator($1)`, [admin.userId]),
    )

    // Create a capped plan (1 vehicle, 1 driver, 1 team member, invoices disabled) and assign it.
    const [cappedPlan] = await db.asUser(admin.userId, (session) =>
      session.sql<{ id: string }>(
        `select public.platform_create_plan(
           'Micro Plan', 'Single car plan', 15000, 'OMR', 'month', 0,
           null, false, '["1 car"]'::jsonb,
           '{"max_vehicles": 1, "max_drivers": 1, "max_team_members": 1, "invoices": false}'::jsonb
         ) as id`,
      ),
    )
    await db.asUser(admin.userId, (session) =>
      session.sql(`select public.platform_set_agency_plan($1, $2, 'active')`, [
        orgId,
        cappedPlan!.id,
      ]),
    )

    // Vehicle #1 succeeds, vehicle #2 is rejected by plan limit, invoice is rejected by plan feature.
    await db.asUser(owner.userId, (session) =>
      session.sql(
        `insert into public.vehicles (organization_id, make, model, registration_plate, odometer, daily_rate_minor, currency)
         values ($1, 'Toyota', 'Yaris', 'LIM-1', 1000, 8000, 'OMR')`,
        [orgId],
      ),
    )
    await db.asUser(owner.userId, (session) =>
      session.expectRejection(
        () =>
          session.sql(
            `insert into public.vehicles (organization_id, make, model, registration_plate, odometer, daily_rate_minor, currency)
             values ($1, 'Toyota', 'Corolla', 'LIM-2', 1000, 9000, 'OMR')`,
            [orgId],
          ),
        /up to 1 active vehicles/i,
      ),
    )

    const [cust] = await db.asUser(owner.userId, (session) =>
      session.sql<{ id: string }>(
        `insert into public.customers (organization_id, customer_type, first_name, last_name, created_by)
         values ($1, 'individual', 'Hamed', 'Al-Kindi', $2) returning id`,
        [orgId, owner.userId],
      ),
    )
    await db.asUser(owner.userId, (session) =>
      session.expectRejection(
        () =>
          session.sql(
            `insert into public.invoices (organization_id, customer_id, invoice_number, currency, subtotal_minor, tax_minor, total_minor, line_summary, created_by)
             values ($1, $2, 'INV-0001', 'OMR', 9000, 0, 9000, 'Rental', $3)`,
            [orgId, cust!.id, owner.userId],
          ),
        /not included in your current plan/i,
      ),
    )

    // Keep the agency on the same Micro Plan, add +1 extra vehicle (+2 drivers) and enable invoices.
    await db.asUser(admin.userId, (session) =>
      session.sql(`select public.platform_set_agency_feature_overrides($1, $2::jsonb)`, [
        orgId,
        JSON.stringify({
          extra_vehicles: 1,
          extra_drivers: 2,
          invoices: true,
        }),
      ]),
    )

    // Effective limits are reflected immediately in my_agency_plan_limits & agency_plan_overview
    const [limitRow] = await db.asUser(owner.userId, (session) =>
      session.sql<{ limits: { max_vehicles: number; max_drivers: number; invoices: boolean } }>(
        `select limits from public.my_agency_plan_limits() where organization_id = $1`,
        [orgId],
      ),
    )
    expect(limitRow?.limits.max_vehicles).toBe(2)
    expect(limitRow?.limits.max_drivers).toBe(3)
    expect(limitRow?.limits.invoices).toBe(true)

    const [overviewRow] = await db.asUser(owner.userId, (session) =>
      session.sql<{ plan_name: string; limits: { max_vehicles: number; invoices: boolean } }>(
        `select plan_name, limits from public.agency_plan_overview($1)`,
        [orgId],
      ),
    )
    expect(overviewRow?.plan_name).toBe('Micro Plan')
    expect(overviewRow?.limits.max_vehicles).toBe(2)
    expect(overviewRow?.limits.invoices).toBe(true)

    // Vehicle #2 and Invoice creation now succeed on the same plan, while Vehicle #3 hits the new cap of 2.
    await db.asUser(owner.userId, (session) =>
      session.sql(
        `insert into public.vehicles (organization_id, make, model, registration_plate, odometer, daily_rate_minor, currency)
         values ($1, 'Toyota', 'Corolla', 'LIM-2', 1000, 9000, 'OMR')`,
        [orgId],
      ),
    )
    await db.asUser(owner.userId, (session) =>
      session.sql(
        `insert into public.invoices (organization_id, customer_id, invoice_number, currency, subtotal_minor, tax_minor, total_minor, line_summary, created_by)
         values ($1, $2, 'INV-0001', 'OMR', 9000, 0, 9000, 'Rental', $3)`,
        [orgId, cust!.id, owner.userId],
      ),
    )
    await db.asUser(owner.userId, (session) =>
      session.expectRejection(
        () =>
          session.sql(
            `insert into public.vehicles (organization_id, make, model, registration_plate, odometer, daily_rate_minor, currency)
             values ($1, 'Kia', 'K5', 'LIM-3', 1000, 11000, 'OMR')`,
            [orgId],
          ),
        /up to 2 active vehicles/i,
      ),
    )

    // Overriding `max_vehicles` to null makes vehicles unlimited without changing plan.
    await db.asUser(admin.userId, (session) =>
      session.sql(`select public.platform_set_agency_feature_overrides($1, $2::jsonb)`, [
        orgId,
        JSON.stringify({ max_vehicles: null, invoices: true }),
      ]),
    )
    await db.asUser(owner.userId, (session) =>
      session.sql(
        `insert into public.vehicles (organization_id, make, model, registration_plate, odometer, daily_rate_minor, currency)
         values ($1, 'Kia', 'K5', 'LIM-3', 1000, 11000, 'OMR')`,
        [orgId],
      ),
    )
  }, 60_000)

  it('deletes a checked-out/demo rental along with all related records and releases the vehicle', async () => {
    const owner = await signUp(db, {
      email: 'del-owner@custom.test',
      fullName: 'Delete Owner',
      organizationName: 'Delete Demo Agency',
      currency: 'OMR',
      timeZone: 'Asia/Muscat',
      countryCode: 'OM',
    })
    const outsider = await signUp(db, {
      email: 'del-outsider@custom.test',
      fullName: 'Outsider',
      organizationName: 'Other Delete Agency',
      currency: 'OMR',
      timeZone: 'Asia/Muscat',
      countryCode: 'OM',
    })
    const orgId = owner.organizationId!

    const [veh] = await db.sql<{ id: string }>(
      `insert into public.vehicles (organization_id, make, model, registration_plate, odometer, daily_rate_minor, currency)
       values ($1, 'Mazda', '6', 'DEMO-6', 10000, 12000, 'OMR') returning id`,
      [orgId],
    )
    const [cust] = await db.sql<{ id: string }>(
      `insert into public.customers (organization_id, customer_type, first_name, last_name, created_by)
       values ($1, 'individual', 'Demo', 'Renter', $2) returning id`,
      [orgId, owner.userId],
    )

    // Create, confirm, check out, issue contract, record payment, add commission bill, invoice, and toll/fine.
    const [rental] = await db.asUser(owner.userId, (session) =>
      session.sql<{ id: string }>(
        `select id from public.rental_create(
          $1, $2, $3, $3, '{}'::uuid[],
          now() - interval '1 day',
          now() + interval '2 days',
          'Muscat', 'Muscat', 'OMR', 12000, 3, 25000, 0, null, null,
          '[{"kind":"base_rental","description":"3 days","quantity":3,"unit_amount_minor":12000,"amount_minor":36000,"is_taxable":true,"sort_order":0}]'::jsonb,
          true
        )`,
        [orgId, veh!.id, cust!.id],
      ),
    )

    await db.asUser(owner.userId, async (session) => {
      await session.sql(`select public.rental_check_out($1, 10000, 100::smallint, 'Demo out')`, [
        rental!.id,
      ])
      await session.sql(`select public.rental_issue_contract($1)`, [rental!.id])
      await session.sql(
        `select public.rental_record_payment($1, 12000, 'inbound', 'rental_charge')`,
        [rental!.id],
      )
      await session.sql(
        `insert into public.ap_bills (organization_id, rental_id, payee_name, description, currency, due_on, total_minor, created_by)
         values ($1, $2, 'Broker', 'Commission', 'OMR', current_date, 3000, $3)`,
        [orgId, rental!.id, owner.userId],
      )
      await session.sql(
        `insert into public.invoices (organization_id, customer_id, rental_id, invoice_number, currency, subtotal_minor, tax_minor, total_minor, line_summary, created_by)
         values ($1, $2, $3, 'INV-DEL-1', 'OMR', 36000, 0, 36000, 'Demo', $4)`,
        [orgId, cust!.id, rental!.id, owner.userId],
      )
      await session.sql(
        `insert into public.tolls_and_fines (organization_id, vehicle_id, rental_id, kind, occurred_at, description, currency, amount_minor, created_by)
         values ($1, $2, $3, 'toll', now(), 'Salik', 'OMR', 1000, $4)`,
        [orgId, veh!.id, rental!.id, owner.userId],
      )
    })

    // Confirm impact report detects every attached child/linked record
    const [impact] = await db.asUser(owner.userId, (session) =>
      session.sql<{
        rental_status: string
        line_item_count: number
        payment_count: number
        contract_count: number
        assignment_count: number
        invoice_count: number
        ap_bill_count: number
        toll_fine_count: number
      }>(`select * from public.rental_delete_impact($1)`, [rental!.id]),
    )
    expect(impact?.rental_status).toBe('active')
    expect(Number(impact?.line_item_count)).toBe(1)
    expect(Number(impact?.payment_count)).toBe(1)
    expect(Number(impact?.contract_count)).toBe(1)
    expect(Number(impact?.assignment_count)).toBe(1)
    expect(Number(impact?.invoice_count)).toBe(1)
    expect(Number(impact?.ap_bill_count)).toBe(1)
    expect(Number(impact?.toll_fine_count)).toBe(1)

    // Outsider cannot see impact or delete another agency's rental
    const outsiderImpact = await db.asUser(outsider.userId, (session) =>
      session.sql(`select * from public.rental_delete_impact($1)`, [rental!.id]),
    )
    expect(outsiderImpact).toHaveLength(0)
    await db.asUser(outsider.userId, (session) =>
      session.expectRejection(
        () => session.sql(`select public.rental_delete_record($1)`, [rental!.id]),
        /rental not found/i,
      ),
    )

    // Owner deletes the rental and all related records cleanly
    await db.asUser(owner.userId, (session) =>
      session.sql(`select public.rental_delete_record($1)`, [rental!.id]),
    )

    // Verify all tables are cleaned up and the vehicle is immediately available again
    const [counts] = await db.sql<{
      rentals: number
      payments: number
      contracts: number
      invoices: number
      ap_bills: number
      tolls: number
      assignments: number
    }>(
      `select
         (select count(*)::int from public.rentals where id = $1) as rentals,
         (select count(*)::int from public.payments where rental_id = $1) as payments,
         (select count(*)::int from public.rental_contracts where rental_id = $1) as contracts,
         (select count(*)::int from public.invoices where organization_id = $2) as invoices,
         (select count(*)::int from public.ap_bills where organization_id = $2) as ap_bills,
         (select count(*)::int from public.tolls_and_fines where organization_id = $2) as tolls,
         (select count(*)::int from public.rental_vehicle_assignments where rental_id = $1) as assignments`,
      [rental!.id, orgId],
    )
    expect(counts).toEqual({
      rentals: 0,
      payments: 0,
      contracts: 0,
      invoices: 0,
      ap_bills: 0,
      tolls: 0,
      assignments: 0,
    })

    const [fleet] = await db.asUser(owner.userId, (session) =>
      session.sql<{ current_rental_id: string | null; is_available_now: boolean }>(
        `select current_rental_id, is_available_now from public.vehicle_fleet where vehicle_id = $1`,
        [veh!.id],
      ),
    )
    expect(fleet?.current_rental_id).toBeNull()
    expect(fleet?.is_available_now).toBe(true)
  }, 60_000)

  it('automatically recalculates per-day agent commission and AP bill on rental extension and reschedule', async () => {
    const admin = await signUp(db, {
      email: 'ext-admin@custom.test',
      fullName: 'Ext Admin',
    })
    const owner = await signUp(db, {
      email: 'ext-owner@custom.test',
      fullName: 'Ext Owner',
      organizationName: 'Muscat Ext Co',
      currency: 'OMR',
      timeZone: 'Asia/Muscat',
      countryCode: 'OM',
    })
    const orgId = owner.organizationId!

    await db.asServiceRole(admin.userId, (session) =>
      session.sql(`select public.platform_service_grant_operator($1)`, [admin.userId]),
    )

    await db.asUser(admin.userId, (session) =>
      session.sql(`select public.platform_set_agency_feature_overrides($1, $2::jsonb)`, [
        orgId,
        JSON.stringify({ commission_pricing: true }),
      ]),
    )

    const [veh] = await db.sql<{ id: string }>(
      `insert into public.vehicles (organization_id, make, model, registration_plate, currency, daily_rate_minor, odometer)
       values ($1, 'Toyota', 'Camry', '7777 OO', 'OMR', 5000, 10000) returning id`,
      [orgId],
    )
    const [cust] = await db.sql<{ id: string }>(
      `insert into public.customers (organization_id, customer_type, first_name, last_name)
       values ($1, 'individual', 'Salim', 'Riyami') returning id`,
      [orgId],
    )

    // 2-day rental at 5.000 OMR/day (total 10.000 OMR), reserved.
    const [perDayRental] = await db.asUser(owner.userId, (session) =>
      session.sql<{ id: string }>(
        `select id from public.rental_create(
          $1, $2, $3, $3, '{}'::uuid[],
          '2027-04-01T09:00:00Z'::timestamptz,
          '2027-04-03T09:00:00Z'::timestamptz,
          'Muscat', 'Muscat', 'OMR', 5000, 2, 0, 0, null, null,
          '[{"kind":"base_rental","description":"Rental 2 days","quantity":2,"unit_amount_minor":5000,"amount_minor":10000,"is_taxable":true,"sort_order":0}]'::jsonb,
          true
        )`,
        [orgId, veh!.id, cust!.id],
      ),
    )

    // Per-day commission: 1.000 OMR/day * 2 days = 2.000 OMR.
    await db.asUser(owner.userId, (session) =>
      session.sql(
        `select public.rental_set_commission($1, 'per_day', 1000, 2000, 'Desk Partner', null, null)`,
        [perDayRental!.id],
      ),
    )

    // Pay the initial 2.000 OMR AP bill first to verify extensions still update an already-paid AP bill.
    const [initialBill] = await db.sql<{ id: string; total_minor: number }>(
      `select id, total_minor::int from public.ap_bills where rental_id = $1`,
      [perDayRental!.id],
    )
    expect(initialBill?.total_minor).toBe(2000)

    await db.asUser(owner.userId, (session) =>
      session.sql(
        `insert into public.ap_bill_payments (organization_id, bill_id, amount_minor, currency, method)
         values ($1, $2, 2000, 'OMR', 'cash')`,
        [orgId, initialBill!.id],
      ),
    )

    // Reschedule from 2 days to 3 days -> commission automatically updates to 3.000 OMR.
    await db.asUser(owner.userId, (session) =>
      session.sql(
        `select public.rental_reschedule($1, '2027-04-01T09:00:00Z'::timestamptz, '2027-04-04T09:00:00Z'::timestamptz)`,
        [perDayRental!.id],
      ),
    )

    const [afterReschedule] = await db.sql<{
      billable_days: number
      commission_amount_minor: number
    }>(`select billable_days, commission_amount_minor::int from public.rentals where id = $1`, [
      perDayRental!.id,
    ])
    expect(Number(afterReschedule?.billable_days)).toBe(3)
    expect(Number(afterReschedule?.commission_amount_minor)).toBe(3000)

    // Now extend by 2 more days (total 5 days) -> commission automatically becomes 5.000 OMR and AP bill becomes partially_paid.
    await db.asUser(owner.userId, (session) =>
      session.sql(
        `select public.rental_extend($1, '2027-04-06T09:00:00Z'::timestamptz, 10000, 'Extension — 2 days', 2)`,
        [perDayRental!.id],
      ),
    )

    const [afterExtend] = await db.sql<{
      billable_days: number
      commission_amount_minor: number
      total_minor: number
    }>(
      `select billable_days, commission_amount_minor::int, total_minor::int from public.rentals where id = $1`,
      [perDayRental!.id],
    )
    expect(Number(afterExtend?.billable_days)).toBe(5)
    expect(Number(afterExtend?.commission_amount_minor)).toBe(5000)
    expect(Number(afterExtend?.total_minor)).toBe(20000)

    const [updatedBill] = await db.sql<{
      total_minor: number
      balance_due_minor: number
      status: string
      due_on: string
    }>(
      `select total_minor::int, balance_due_minor::int, status::text, due_on::text from public.ap_bills where id = $1`,
      [initialBill!.id],
    )
    expect(updatedBill?.total_minor).toBe(5000)
    expect(updatedBill?.balance_due_minor).toBe(3000)
    expect(updatedBill?.status).toBe('partially_paid')
    expect(updatedBill?.due_on).toBe('2027-04-06')

    // Log first payout as an expense, then pay the added 3.000 OMR commission and log a second expense -> rental_expense_summary totals 5.000 OMR.
    const [commissionCat] = await db.sql<{ id: string }>(
      `select id from public.expense_categories where organization_id = $1 and system_key = 'commission'`,
      [orgId],
    )
    const [firstPayout] = await db.sql<{ id: string }>(
      `select id from public.ap_bill_payments where bill_id = $1 limit 1`,
      [initialBill!.id],
    )
    await db.asUser(owner.userId, (session) =>
      session.sql(
        `insert into public.expenses (organization_id, category_id, allocation, rental_id, amount_minor, currency, incurred_on, description, ap_bill_payment_id)
         values ($1, $2, 'rental', $3, 2000, 'OMR', '2027-04-01', 'Agent commission payout 1', $4)`,
        [orgId, commissionCat!.id, perDayRental!.id, firstPayout!.id],
      ),
    )
    const [secondPayout] = await db.asUser(owner.userId, (session) =>
      session.sql<{ id: string }>(
        `insert into public.ap_bill_payments (organization_id, bill_id, amount_minor, currency, paid_on, method)
         values ($1, $2, 3000, 'OMR', '2027-04-04', 'cash') returning id`,
        [orgId, initialBill!.id],
      ),
    )
    await db.asUser(owner.userId, (session) =>
      session.sql(
        `insert into public.expenses (organization_id, category_id, allocation, rental_id, amount_minor, currency, incurred_on, description, ap_bill_payment_id)
         values ($1, $2, 'rental', $3, 3000, 'OMR', '2027-04-04', 'Agent commission payout 2', $4)`,
        [orgId, commissionCat!.id, perDayRental!.id, secondPayout!.id],
      ),
    )

    const [settledBill] = await db.sql<{ status: string; balance_due_minor: number }>(
      `select status::text, balance_due_minor::int from public.ap_bills where id = $1`,
      [initialBill!.id],
    )
    expect(settledBill?.status).toBe('paid')
    expect(settledBill?.balance_due_minor).toBe(0)

    const [rentalCostSummary] = await db.asUser(owner.userId, (session) =>
      session.sql<{ total_minor: number }>(
        `select total_minor::int from public.rental_expense_summary($1)`,
        [perDayRental!.id],
      ),
    )
    expect(rentalCostSummary?.total_minor).toBe(5000)

    // Extending a flat commission rental must preserve the flat amount while updating due_on.
    const [flatRental] = await db.asUser(owner.userId, (session) =>
      session.sql<{ id: string }>(
        `select id from public.rental_create(
          $1, $2, $3, $3, '{}'::uuid[],
          '2027-05-01T09:00:00Z'::timestamptz,
          '2027-05-03T09:00:00Z'::timestamptz,
          'Muscat', 'Muscat', 'OMR', 5000, 2, 0, 0, null, null,
          '[{"kind":"base_rental","description":"Rental 2 days","quantity":2,"unit_amount_minor":5000,"amount_minor":10000,"is_taxable":true,"sort_order":0}]'::jsonb,
          true
        )`,
        [orgId, veh!.id, cust!.id],
      ),
    )
    await db.asUser(owner.userId, (session) =>
      session.sql(
        `select public.rental_set_commission($1, 'flat', 2500, 2500, 'Flat Broker', null, null)`,
        [flatRental!.id],
      ),
    )
    await db.asUser(owner.userId, (session) =>
      session.sql(
        `select public.rental_extend($1, '2027-05-04T09:00:00Z'::timestamptz, 5000, 'Extension — 1 day', 1)`,
        [flatRental!.id],
      ),
    )
    const [flatRow] = await db.sql<{ billable_days: number; commission_amount_minor: number }>(
      `select billable_days, commission_amount_minor::int from public.rentals where id = $1`,
      [flatRental!.id],
    )
    expect(Number(flatRow?.billable_days)).toBe(3)
    expect(Number(flatRow?.commission_amount_minor)).toBe(2500)

    // Per-month commission: 10.000 OMR/month on a 30-day rental -> extending +15 days scales to 15.000 OMR.
    const [monthlyRental] = await db.asUser(owner.userId, (session) =>
      session.sql<{ id: string }>(
        `select id from public.rental_create(
          $1, $2, $3, $3, '{}'::uuid[],
          '2027-06-01T09:00:00Z'::timestamptz,
          '2027-07-01T09:00:00Z'::timestamptz,
          'Muscat', 'Muscat', 'OMR', 4667, 30, 0, 0, null, null,
          '[{"kind":"base_rental","description":"1 month of hire","quantity":1,"unit_amount_minor":140000,"amount_minor":140000,"is_taxable":true,"sort_order":0}]'::jsonb,
          true
        )`,
        [orgId, veh!.id, cust!.id],
      ),
    )
    await db.asUser(owner.userId, (session) =>
      session.sql(
        `select public.rental_set_commission($1, 'per_month', 10000, 10000, 'Monthly Partner', null, null)`,
        [monthlyRental!.id],
      ),
    )
    await db.asUser(owner.userId, (session) =>
      session.sql(
        `select public.rental_extend($1, '2027-07-16T09:00:00Z'::timestamptz, 70000, 'Extension — 15 days', 15)`,
        [monthlyRental!.id],
      ),
    )
    const [monthlyAfterExtend] = await db.sql<{
      billable_days: number
      commission_amount_minor: number
    }>(`select billable_days, commission_amount_minor::int from public.rentals where id = $1`, [
      monthlyRental!.id,
    ])
    expect(Number(monthlyAfterExtend?.billable_days)).toBe(45)
    expect(Number(monthlyAfterExtend?.commission_amount_minor)).toBe(15000)
  }, 60_000)

  it('persists bilingual vehicle_check_report markings & checkboxes and syncs them to contract snapshots', async () => {
    const owner = await signUp(db, {
      email: 'vcr-owner@custom.test',
      fullName: 'Check Owner',
      organizationName: 'Check Report Fleet',
      currency: 'OMR',
      timeZone: 'Asia/Muscat',
      countryCode: 'OM',
    })
    const orgId = owner.organizationId!

    const [veh] = await db.sql<{ id: string }>(
      `insert into public.vehicles (organization_id, make, model, registration_plate, currency, daily_rate_minor)
       values ($1, 'Toyota', 'Land Cruiser', '5511 OM', 'OMR', 25000) returning id`,
      [orgId],
    )
    const [cust] = await db.sql<{ id: string }>(
      `insert into public.customers (organization_id, customer_type, first_name, last_name)
       values ($1, 'individual', 'Salim', 'Al-Busaidi') returning id`,
      [orgId],
    )

    const [rental] = await db.asUser(owner.userId, (session) =>
      session.sql<{ id: string }>(
        `select id from public.rental_create(
          $1, $2, $3, $3, '{}'::uuid[],
          '2027-08-01T09:00:00Z'::timestamptz,
          '2027-08-04T09:00:00Z'::timestamptz,
          'Muscat', 'Muscat', 'OMR', 25000, 3, 0, 0, null, null,
          '[{"kind":"base_rental","description":"3 days of hire","quantity":3,"unit_amount_minor":25000,"amount_minor":75000,"is_taxable":true,"sort_order":0}]'::jsonb,
          true
        )`,
        [orgId, veh!.id, cust!.id],
      ),
    )

    const report = {
      out_marks: [{ kind: 'dent', x: 40, y: 50 }],
      in_marks: [],
      checklist: [true, false, true, false, false],
    }

    await db.asUser(owner.userId, (session) =>
      session.sql(`update public.rentals set vehicle_check_report = $2::jsonb where id = $1`, [
        rental!.id,
        JSON.stringify(report),
      ]),
    )

    const [contract] = await db.sql<{
      snapshot: {
        handover: {
          vehicle_check_report: {
            out_marks: Array<{ kind: string; x: number; y: number }>
            checklist: boolean[]
          }
        }
      }
    }>(`select snapshot from public.rental_contracts where rental_id = $1 limit 1`, [rental!.id])

    expect(contract?.snapshot.handover.vehicle_check_report.out_marks).toEqual([
      { kind: 'dent', x: 40, y: 50 },
    ])
    expect(contract?.snapshot.handover.vehicle_check_report.checklist).toEqual([
      true,
      false,
      true,
      false,
      false,
    ])
  }, 60_000)

  it('allows reserving a vehicle during an open non-revenue movement but blocks check-out and active swap until closed', async () => {
    const owner = await signUp(db, {
      email: 'nrm-blocker-owner@custom.test',
      fullName: 'Movement Blocker Owner',
      organizationName: 'Muscat Dispatch Fleet',
      currency: 'OMR',
      timeZone: 'Asia/Muscat',
      countryCode: 'OM',
    })
    const orgId = owner.organizationId!

    const [vehA] = await db.sql<{ id: string }>(
      `insert into public.vehicles (organization_id, make, model, registration_plate, currency, daily_rate_minor, odometer)
       values ($1, 'Nissan', 'Sunny', '3030 OM', 'OMR', 12000, 10000) returning id`,
      [orgId],
    )
    const [vehB] = await db.sql<{ id: string }>(
      `insert into public.vehicles (organization_id, make, model, registration_plate, currency, daily_rate_minor, odometer)
       values ($1, 'Kia', 'Cerato', '4040 OM', 'OMR', 14000, 8000) returning id`,
      [orgId],
    )
    const [cust] = await db.sql<{ id: string }>(
      `insert into public.customers (organization_id, customer_type, first_name, last_name)
       values ($1, 'individual', 'Tariq', 'Al-Harthy') returning id`,
      [orgId],
    )

    // Log an open non-revenue movement (`status = 'out'`) on Vehicle A and Vehicle B.
    const [movA] = await db.asUser(owner.userId, (session) =>
      session.sql<{ id: string }>(
        `insert into public.vehicle_movements (organization_id, vehicle_id, operator_name, movement_type, status, started_at)
         values ($1, $2, 'Workshop Staff', 'workshop', 'out', now() - interval '2 hours')
         returning id`,
        [orgId, vehA!.id],
      ),
    )
    await db.asUser(owner.userId, (session) =>
      session.sql(
        `insert into public.vehicle_movements (organization_id, vehicle_id, operator_name, movement_type, status, started_at)
         values ($1, $2, 'Yard Runner', 'personal', 'out', now() - interval '1 hour')`,
        [orgId, vehB!.id],
      ),
    )

    // Creating & confirming a reservation on Vehicle A MUST succeed while movement is open.
    const [rental] = await db.asUser(owner.userId, (session) =>
      session.sql<{ id: string; status: string }>(
        `select id, status::text from public.rental_create(
          $1, $2, $3, $3, '{}'::uuid[],
          now() + interval '1 hour',
          now() + interval '2 days',
          'Muscat', 'Muscat', 'OMR', 12000, 2, 0, 0, null, null,
          '[{"kind":"base_rental","description":"2 days","quantity":2,"unit_amount_minor":12000,"amount_minor":24000,"is_taxable":true,"sort_order":0}]'::jsonb,
          true
        )`,
        [orgId, vehA!.id, cust!.id],
      ),
    )
    expect(rental?.status).toBe('reserved')

    // Checking out MUST be rejected until the open non-revenue movement on Vehicle A is closed.
    await db.expectRejection(
      () =>
        db.asUser(owner.userId, (session) =>
          session.sql(`select public.rental_check_out($1, 10000, 100::smallint, 'Attempt')`, [
            rental!.id,
          ]),
        ),
      /non-revenue movement.*Workshop Staff/i,
    )

    // Closing the movement (`status = 'returned'`) unlocks check-out immediately.
    await db.asUser(owner.userId, (session) =>
      session.sql(
        `update public.vehicle_movements set status = 'returned', ended_at = now() where id = $1`,
        [movA!.id],
      ),
    )

    const [checkedOut] = await db.asUser(owner.userId, (session) =>
      session.sql<{ status: string }>(
        `select status::text from public.rental_check_out($1, 10000, 100::smallint, 'Clean')`,
        [rental!.id],
      ),
    )
    expect(checkedOut?.status).toBe('active')

    // Swapping an active rental onto Vehicle B while Vehicle B has an open movement MUST also be blocked.
    await db.expectRejection(
      () =>
        db.asUser(owner.userId, (session) =>
          session.sql(
            `select public.rental_swap_vehicle($1, $2, 10050, 8000, 90::smallint, 100::smallint, 'maintenance', 'Try swap', now(), true)`,
            [rental!.id, vehB!.id],
          ),
        ),
      /non-revenue movement.*Yard Runner/i,
    )
  }, 60_000)

  it('advances vehicle odometer and rental_board.vehicle_odometer when a non-revenue movement is closed with final KM', async () => {
    const owner = await signUp(db, {
      email: 'owner@nrm-odometer.example',
      fullName: 'NRM Odometer Owner',
      organizationName: 'NRM Odometer Agency',
      currency: 'OMR',
      timeZone: 'Asia/Muscat',
      countryCode: 'OM',
    })
    const orgId = owner.organizationId!

    const [veh] = await db.sql<{ id: string }>(
      `insert into public.vehicles (organization_id, make, model, registration_plate, currency, daily_rate_minor, odometer)
       values ($1, 'Toyota', 'Yaris', '5444', 'OMR', 15000, 153599) returning id`,
      [orgId],
    )
    const [cust] = await db.sql<{ id: string }>(
      `insert into public.customers (organization_id, customer_type, first_name, last_name)
       values ($1, 'individual', 'Salim', 'Al-Harthy') returning id`,
      [orgId],
    )

    // Open a non-revenue movement at the initial odometer while creating a reservation.
    const [movement] = await db.asUser(owner.userId, (session) =>
      session.sql<{ id: string }>(
        `insert into public.vehicle_movements
           (organization_id, vehicle_id, operator_name, movement_type, status, started_at, odometer_out)
         values ($1, $2, 'Afshan', 'personal', 'out', now() - interval '3 days', 153599)
         returning id`,
        [orgId, veh!.id],
      ),
    )

    const [rental] = await db.asUser(owner.userId, (session) =>
      session.sql<{ id: string; status: string }>(
        `select id, status::text from public.rental_create(
          $1, $2, $3, $3, '{}'::uuid[],
          now() + interval '1 hour',
          now() + interval '2 days',
          'Muscat', 'Muscat', 'OMR', 15000, 2, 0, 0, null, null,
          '[{"kind":"base_rental","description":"2 days","quantity":2,"unit_amount_minor":15000,"amount_minor":30000,"is_taxable":true,"sort_order":0}]'::jsonb,
          true
        )`,
        [orgId, veh!.id, cust!.id],
      ),
    )
    expect(rental?.status).toBe('reserved')

    // Close the NRM with the higher final KM (`odometer_in = 153831`).
    await db.asUser(owner.userId, (session) =>
      session.sql(
        `update public.vehicle_movements
            set status = 'returned',
                ended_at = now(),
                odometer_in = 153831
          where id = $1`,
        [movement!.id],
      ),
    )

    const [vehAfterClose] = await db.sql<{ odometer: number }>(
      `select odometer from public.vehicles where id = $1`,
      [veh!.id],
    )
    expect(vehAfterClose?.odometer).toBe(153831)

    const [boardAfterClose] = await db.asUser(owner.userId, (session) =>
      session.sql<{ vehicle_odometer: number }>(
        `select vehicle_odometer from public.rental_board where id = $1`,
        [rental!.id],
      ),
    )
    expect(boardAfterClose?.vehicle_odometer).toBe(153831)

    // Cancelled movements must NOT advance vehicles.odometer.
    await db.asUser(owner.userId, (session) =>
      session.sql(
        `insert into public.vehicle_movements
           (organization_id, vehicle_id, operator_name, movement_type, status, started_at, odometer_out, odometer_in)
         values ($1, $2, 'Cancelled Run', 'personal', 'cancelled', now() - interval '1 hour', 153831, 159999)`,
        [orgId, veh!.id],
      ),
    )
    const [vehAfterCancelled] = await db.sql<{ odometer: number }>(
      `select odometer from public.vehicles where id = $1`,
      [veh!.id],
    )
    expect(vehAfterCancelled?.odometer).toBe(153831)

    // Check-out rejects the stale initial KM (153599) and succeeds with the closed NRM final KM (153831).
    await db.expectRejection(
      () =>
        db.asUser(owner.userId, (session) =>
          session.sql(`select public.rental_check_out($1, 153599, 100::smallint, 'Stale')`, [
            rental!.id,
          ]),
        ),
      /below|recorded/i,
    )

    const [checkedOut] = await db.asUser(owner.userId, (session) =>
      session.sql<{ status: string; pickup_odometer: number }>(
        `select status::text, pickup_odometer from public.rental_check_out($1, 153831, 100::smallint, 'Clean')`,
        [rental!.id],
      ),
    )
    expect(checkedOut?.status).toBe('active')
    expect(checkedOut?.pickup_odometer).toBe(153831)
  }, 60_000)

  it('keeps vehicle odometer and fuel_percent synchronized across movements, rentals, swaps, and maintenance', async () => {
    const owner = await signUp(db, {
      email: 'owner@meter-fuel-sync.example',
      fullName: 'Meter Fuel Sync Owner',
      organizationName: 'Meter Fuel Sync Agency',
      currency: 'OMR',
      timeZone: 'Asia/Muscat',
      countryCode: 'OM',
    })
    const orgId = owner.organizationId!

    const [vehA] = await db.sql<{ id: string }>(
      `insert into public.vehicles (organization_id, make, model, registration_plate, currency, daily_rate_minor, odometer)
       values ($1, 'Hyundai', 'Elantra', '7111', 'OMR', 15000, 10000) returning id`,
      [orgId],
    )
    const [vehB] = await db.sql<{ id: string }>(
      `insert into public.vehicles (organization_id, make, model, registration_plate, currency, daily_rate_minor, odometer)
       values ($1, 'Kia', 'Cerato', '7222', 'OMR', 16000, 5000) returning id`,
      [orgId],
    )
    const [cust] = await db.sql<{ id: string }>(
      `insert into public.customers (organization_id, customer_type, first_name, last_name)
       values ($1, 'individual', 'Tariq', 'Al-Lawati') returning id`,
      [orgId],
    )

    // 1. Open and close a non-revenue movement: advances both odometer and fuel_percent.
    const [mov] = await db.asUser(owner.userId, (session) =>
      session.sql<{ id: string }>(
        `insert into public.vehicle_movements
           (organization_id, vehicle_id, operator_name, movement_type, status, started_at, odometer_out, fuel_out)
         values ($1, $2, 'Fleet Runner', 'workshop', 'out', now() - interval '2 hours', 10100, 85)
         returning id`,
        [orgId, vehA!.id],
      ),
    )

    const [afterOpen] = await db.sql<{ odometer: number; fuel_percent: number | null }>(
      `select odometer, fuel_percent from public.vehicles where id = $1`,
      [vehA!.id],
    )
    expect(afterOpen).toEqual({ odometer: 10100, fuel_percent: 85 })

    await db.asUser(owner.userId, (session) =>
      session.sql(
        `update public.vehicle_movements
            set status = 'returned',
                ended_at = now() - interval '1 hour',
                odometer_in = 10140,
                fuel_in = 70
          where id = $1`,
        [mov!.id],
      ),
    )

    const [fleetAfterClose] = await db.asUser(owner.userId, (session) =>
      session.sql<{ odometer: number; fuel_percent: number | null }>(
        `select odometer, fuel_percent from public.vehicle_fleet where vehicle_id = $1`,
        [vehA!.id],
      ),
    )
    expect(fleetAfterClose).toEqual({ odometer: 10140, fuel_percent: 70 })

    // 2. Reservation + Check-out + Swap + Check-in sync both odometer and fuel_percent.
    const [rental] = await db.asUser(owner.userId, (session) =>
      session.sql<{ id: string }>(
        `select id from public.rental_create(
          $1, $2, $3, $3, '{}'::uuid[],
          now() + interval '1 hour',
          now() + interval '3 days',
          'Muscat', 'Muscat', 'OMR', 15000, 3, 0, 0, null, null,
          '[{"kind":"base_rental","description":"3 days","quantity":3,"unit_amount_minor":15000,"amount_minor":45000,"is_taxable":true,"sort_order":0}]'::jsonb,
          true
        )`,
        [orgId, vehA!.id, cust!.id],
      ),
    )

    const [boardBeforeCheckout] = await db.asUser(owner.userId, (session) =>
      session.sql<{ vehicle_odometer: number; vehicle_fuel_percent: number | null }>(
        `select vehicle_odometer, vehicle_fuel_percent from public.rental_board where id = $1`,
        [rental!.id],
      ),
    )
    expect(boardBeforeCheckout).toEqual({ vehicle_odometer: 10140, vehicle_fuel_percent: 70 })

    await db.asUser(owner.userId, (session) =>
      session.sql(
        `select public.rental_check_out($1, 10140, 75::smallint, 'Out', now() - interval '30 minutes')`,
        [rental!.id],
      ),
    )
    const [vehAAfterCheckout] = await db.sql<{ odometer: number; fuel_percent: number | null }>(
      `select odometer, fuel_percent from public.vehicles where id = $1`,
      [vehA!.id],
    )
    expect(vehAAfterCheckout).toEqual({ odometer: 10140, fuel_percent: 75 })

    // Swap from vehA to vehB updates both vehicles' odometer & fuel_percent.
    await db.asUser(owner.userId, (session) =>
      session.sql(
        `select public.rental_swap_vehicle($1, $2, 10300, 5200, 35::smallint, 95::smallint, 'customer_request', 'Swap', now() - interval '15 minutes', false)`,
        [rental!.id, vehB!.id],
      ),
    )
    const [vehAAfterSwap] = await db.sql<{ odometer: number; fuel_percent: number | null }>(
      `select odometer, fuel_percent from public.vehicles where id = $1`,
      [vehA!.id],
    )
    const [vehBAfterSwap] = await db.sql<{ odometer: number; fuel_percent: number | null }>(
      `select odometer, fuel_percent from public.vehicles where id = $1`,
      [vehB!.id],
    )
    expect(vehAAfterSwap).toEqual({ odometer: 10300, fuel_percent: 35 })
    expect(vehBAfterSwap).toEqual({ odometer: 5200, fuel_percent: 95 })

    await db.asUser(owner.userId, (session) =>
      session.sql(
        `select public.rental_check_in($1, 5400, 50::smallint, 'Back', now() - interval '5 minutes')`,
        [rental!.id],
      ),
    )
    const [vehBAfterCheckin] = await db.sql<{ odometer: number; fuel_percent: number | null }>(
      `select odometer, fuel_percent from public.vehicles where id = $1`,
      [vehB!.id],
    )
    expect(vehBAfterCheckin).toEqual({ odometer: 5400, fuel_percent: 50 })

    // 3. Logging maintenance with a higher odometer_km advances vehicles.odometer.
    await db.asUser(owner.userId, (session) =>
      session.sql(
        `insert into public.maintenance_records
           (organization_id, vehicle_id, title, service_type, status, scheduled_on, odometer_km, currency)
         values ($1, $2, 'Oil & Filter', 'preventive', 'completed', current_date, 5450, 'OMR')`,
        [orgId, vehB!.id],
      ),
    )
    const [vehBAfterMaint] = await db.sql<{ odometer: number; fuel_percent: number | null }>(
      `select odometer, fuel_percent from public.vehicles where id = $1`,
      [vehB!.id],
    )
    expect(vehBAfterMaint).toEqual({ odometer: 5450, fuel_percent: 50 })
  }, 60_000)

  it('stores separate vehicle_check_report marks on returning and replacement vehicle legs and updates bilingual contract snapshots', async () => {
    const owner = await signUp(db, {
      email: 'owner@swap-damage-report.example',
      fullName: 'Swap Damage Owner',
      organizationName: 'Swap Damage Agency',
      currency: 'OMR',
      timeZone: 'Asia/Muscat',
      countryCode: 'OM',
    })
    const orgId = owner.organizationId!

    await db.sql(
      `update public.organization_settings set agreement_template = 'bilingual_om' where organization_id = $1`,
      [orgId],
    )

    const [vehA] = await db.sql<{ id: string }>(
      `insert into public.vehicles (organization_id, make, model, registration_plate, currency, daily_rate_minor, odometer)
       values ($1, 'Nissan', 'Sunny', '8111', 'OMR', 12000, 2000) returning id`,
      [orgId],
    )
    const [vehB] = await db.sql<{ id: string }>(
      `insert into public.vehicles (organization_id, make, model, registration_plate, currency, daily_rate_minor, odometer)
       values ($1, 'Toyota', 'Corolla', '8222', 'OMR', 15000, 4500) returning id`,
      [orgId],
    )
    const [cust] = await db.sql<{ id: string }>(
      `insert into public.customers (organization_id, customer_type, first_name, last_name)
       values ($1, 'individual', 'Hamed', 'Al-Riyami') returning id`,
      [orgId],
    )

    const [rental] = await db.asUser(owner.userId, (session) =>
      session.sql<{ id: string }>(
        `select id from public.rental_create(
          $1, $2, $3, $3, '{}'::uuid[],
          now() - interval '2 days',
          now() + interval '3 days',
          'Muscat', 'Muscat', 'OMR', 12000, 5, 0, 0, null, null,
          '[{"kind":"base_rental","description":"5 days","quantity":5,"unit_amount_minor":12000,"amount_minor":60000,"is_taxable":true,"sort_order":0}]'::jsonb,
          true
        )`,
        [orgId, vehA!.id, cust!.id],
      ),
    )

    const initialOutReport = {
      out_marks: [{ kind: 'dent', x: 50, y: 19 }],
      in_marks: [],
      checklist: [true, false, false, false, false],
    }
    const returningInReport = {
      out_marks: [{ kind: 'dent', x: 50, y: 19 }],
      in_marks: [{ kind: 'scratch', zone: 'rear_bumper' }],
      checklist: [true, false, false, false, false],
    }
    const replacementOutReport = {
      out_marks: [{ kind: 'missing', zone: 'wheel_fl' }],
      in_marks: [],
      checklist: [true, true, true, true, true],
    }

    await db.asUser(owner.userId, (session) =>
      session.sql(
        `select public.rental_check_out($1, 2000, 80::smallint, 'Out', now() - interval '1 day')`,
        [rental!.id],
      ),
    )
    await db.asUser(owner.userId, (session) =>
      session.sql(`update public.rentals set vehicle_check_report = $2::jsonb where id = $1`, [
        rental!.id,
        JSON.stringify(initialOutReport),
      ]),
    )

    await db.asUser(owner.userId, (session) =>
      session.sql(
        `select public.rental_swap_vehicle($1, $2, 2250, 4500, 60::smallint, 95::smallint, 'maintenance', 'Swap', now() - interval '5 minutes', true, $3::jsonb, $4::jsonb, true)`,
        [
          rental!.id,
          vehB!.id,
          JSON.stringify(returningInReport),
          JSON.stringify(replacementOutReport),
        ],
      ),
    )

    const legs = await db.asUser(owner.userId, (session) =>
      session.sql<{
        sequence_no: number
        vehicle_id: string
        vehicle_check_report: {
          out_marks: unknown[]
          in_marks: unknown[]
          checklist: boolean[]
        } | null
      }>(
        `select sequence_no, vehicle_id, vehicle_check_report
           from public.rental_vehicle_assignments
          where rental_id = $1
          order by sequence_no`,
        [rental!.id],
      ),
    )
    expect(legs).toHaveLength(2)
    expect(legs[0]?.vehicle_check_report).toEqual(returningInReport)
    expect(legs[1]?.vehicle_check_report).toEqual(replacementOutReport)

    const [updatedRental] = await db.asUser(owner.userId, (session) =>
      session.sql<{
        vehicle_id: string
        vehicle_check_report: {
          out_marks: unknown[]
          in_marks: unknown[]
          checklist: boolean[]
        } | null
      }>(`select vehicle_id, vehicle_check_report from public.rentals where id = $1`, [rental!.id]),
    )
    expect(updatedRental?.vehicle_id).toBe(vehB!.id)
    expect(updatedRental?.vehicle_check_report).toEqual(replacementOutReport)

    const [reissued] = await db.asUser(owner.userId, (session) =>
      session.sql<{
        snapshot: {
          vehicle: { id: string }
          handover: {
            pickup_odometer: number
            pickup_fuel_percent: number | null
            vehicle_check_report: { out_marks: unknown[]; in_marks: unknown[] }
          }
          vehicle_assignments: Array<{
            sequence_no: number
            fuel_out: number | null
            vehicle_check_report: { out_marks: unknown[]; in_marks: unknown[] } | null
          }>
        }
      }>(`select snapshot from public.rental_issue_contract($1, 'Replacement')`, [rental!.id]),
    )
    expect(reissued?.snapshot.vehicle.id).toBe(vehB!.id)
    expect(reissued?.snapshot.handover.pickup_odometer).toBe(4500)
    expect(reissued?.snapshot.handover.pickup_fuel_percent).toBe(95)
    expect(reissued?.snapshot.handover.vehicle_check_report).toEqual(replacementOutReport)
    expect(reissued?.snapshot.vehicle_assignments[0]?.vehicle_check_report).toEqual(
      returningInReport,
    )
    expect(reissued?.snapshot.vehicle_assignments[1]?.fuel_out).toBe(95)
    expect(reissued?.snapshot.vehicle_assignments[1]?.vehicle_check_report).toEqual(
      replacementOutReport,
    )
  }, 60_000)
})
