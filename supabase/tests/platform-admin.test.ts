// @vitest-environment node
/**
 * The admin account is not an agency account.
 *
 * An agency owner cannot register, cannot list agencies, and cannot be given
 * the seat. An account with no agency can register once, then create a plan
 * and assign it. The directory still contains no renter.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { TestDatabase, signUp } from './support/harness'

let db: TestDatabase

interface Cast {
  owner: string
  ownerOrg: string
  admin: string
  rival: string
  rivalOrg: string
}

let cast: Cast

const DIRECTORY_COLUMNS = [
  'organization_id',
  'name',
  'owner_email',
  'signed_up_at',
  'plan_id',
  'plan_name',
  'amount_minor',
  'currency',
  'billing_interval',
  'interval_count',
  'status',
  'provider',
] as const

interface DirectoryRow {
  organization_id: string
  name: string
  owner_email: string | null
  plan_id: string | null
  plan_name: string | null
  amount_minor: number | string | null
  currency: string | null
  billing_interval: string | null
  status: string | null
}

beforeAll(async () => {
  db = await TestDatabase.create()

  const owner = await signUp(db, {
    email: 'owner@platform.test',
    fullName: 'Agency Owner',
    organizationName: 'First Agency',
    currency: 'EUR',
    timeZone: 'Europe/Paris',
  })
  const rival = await signUp(db, {
    email: 'rival@platform.test',
    organizationName: 'Second Agency',
    currency: 'USD',
    timeZone: 'America/New_York',
  })
  const admin = await signUp(db, {
    email: 'admin@platform.test',
    fullName: 'Platform Admin',
  })
  if (!owner.organizationId || !rival.organizationId || admin.organizationId) {
    throw new Error('provisioning did not match an admin account and two agencies')
  }

  await db.sql(
    `insert into public.customers (organization_id, first_name, last_name)
     values ($1, 'Secret', 'Renter')`,
    [rival.organizationId],
  )

  cast = {
    owner: owner.userId,
    ownerOrg: owner.organizationId,
    admin: admin.userId,
    rival: rival.userId,
    rivalOrg: rival.organizationId,
  }
}, 180_000)

afterAll(async () => {
  await db?.close()
})

describe('who may be the admin', () => {
  it('refuses an agency owner and blocks self-registration from authenticated clients', async () => {
    await db.asUser(cast.owner, (session) =>
      session.expectRejection(
        () => session.sql(`select public.register_platform_operator()`),
        /permission denied/i,
      ),
    )
    await db.asUser(cast.admin, (session) =>
      session.expectRejection(
        () => session.sql(`select public.register_platform_operator()`),
        /permission denied/i,
      ),
    )
    await db.asUser(cast.owner, (session) =>
      session.expectRejection(
        () => session.sql(`select * from public.platform_agency_directory()`),
        /agency account/i,
      ),
    )
  })

  it('bootstraps an account with no agency via service_role only', async () => {
    await db.asUser(cast.admin, (session) =>
      session.expectRejection(
        () => session.sql(`select public.platform_service_grant_operator($1)`, [cast.admin]),
        /permission denied/i,
      ),
    )
    await db.asServiceRole(cast.admin, (session) =>
      session.expectRejection(
        () => session.sql(`select public.platform_service_grant_operator($1)`, [cast.owner]),
        /agency account/i,
      ),
    )
    await db.asServiceRole(cast.admin, (session) =>
      session.sql(`select public.platform_service_grant_operator($1)`, [cast.admin]),
    )

    const second = await signUp(db, { email: 'second-admin@platform.test', fullName: 'Second' })
    await db.asUser(second.userId, (session) =>
      session.expectRejection(
        () => session.sql(`select * from public.platform_list_admins()`),
        /admin account/i,
      ),
    )
  })

  it('lets an admin add another account that has no agency, and remove it', async () => {
    await db.asServiceRole(cast.admin, (session) =>
      session.sql(`select public.platform_service_grant_operator($1)`, [cast.admin]),
    )
    const colleague = await signUp(db, {
      email: 'colleague@platform.test',
      fullName: 'Colleague Admin',
    })

    await db.asUser(cast.owner, (session) =>
      session.expectRejection(
        () => session.sql(`select public.platform_grant_operator($1)`, [colleague.userId]),
        /agency account/i,
      ),
    )
    await db.asUser(cast.admin, (session) =>
      session.expectRejection(
        () => session.sql(`select public.platform_grant_operator($1)`, [cast.owner]),
        /agency account/i,
      ),
    )

    await db.asUser(cast.admin, (session) =>
      session.sql(`select public.platform_grant_operator($1)`, [colleague.userId]),
    )

    const listed = await db.asUser(cast.admin, (session) =>
      session.sql<{ user_id: string; email: string; full_name: string }>(
        `select user_id, email, full_name from public.platform_list_admins()`,
      ),
    )
    const emails = listed.map((row) => row.email).sort()
    expect(emails).toEqual(['admin@platform.test', 'colleague@platform.test'])
    expect(listed.find((row) => row.email === 'colleague@platform.test')?.full_name).toBe(
      'Colleague Admin',
    )

    await db.asUser(colleague.userId, (session) =>
      session.sql(`select user_id from public.platform_list_admins()`),
    )
    await db.asUser(cast.admin, (session) =>
      session.expectRejection(
        () => session.sql(`select public.platform_revoke_operator($1)`, [cast.admin]),
        /your own admin/i,
      ),
    )
    await db.asUser(cast.admin, (session) =>
      session.sql(`select public.platform_revoke_operator($1)`, [colleague.userId]),
    )

    const remaining = await db.asUser(cast.admin, (session) =>
      session.sql<{ email: string }>(`select email from public.platform_list_admins()`),
    )
    expect(remaining.map((row) => row.email)).toEqual(['admin@platform.test'])

    await db.asUser(colleague.userId, (session) =>
      session.expectRejection(
        () => session.sql(`select * from public.platform_list_admins()`),
        /admin account/i,
      ),
    )

    const events = await db.sql<{ event_type: string; target_user_id: string | null }>(
      `select event_type, target_user_id from public.platform_admin_events order by created_at`,
    )
    expect(events.map((e) => e.event_type)).toContain('operator_granted')
    expect(events.map((e) => e.event_type)).toContain('operator_revoked')
  })

  it('refuses to put the admin into an agency on insert or update', async () => {
    await db.expectRejection(
      () =>
        db.sql(
          `insert into public.organization_members (organization_id, user_id, role)
           values ($1, $2, 'staff')`,
          [cast.ownerOrg, cast.admin],
        ),
      /cannot join an agency/i,
    )

    const bystander = await signUp(db, { email: 'bystander@platform.test', fullName: 'Bystander' })
    await db.sql(
      `insert into public.organization_members (organization_id, user_id, role)
       values ($1, $2, 'staff')`,
      [cast.ownerOrg, bystander.userId],
    )
    await db.expectRejection(
      () =>
        db.sql(
          `update public.organization_members set user_id = $1 where organization_id = $2 and user_id = $3`,
          [cast.admin, cast.ownerOrg, bystander.userId],
        ),
      /cannot join an agency/i,
    )
  })

  it('refuses the anonymous role', async () => {
    await db.asAnon((session) =>
      session.expectRejection(
        () => session.sql(`select * from public.platform_agency_directory()`),
        /permission denied/i,
      ),
    )
  })
})

describe('plans the admin assigns', () => {
  let growthId: string
  let yearlyId: string

  beforeAll(async () => {
    const [growth] = await db.asUser(cast.admin, (session) =>
      session.sql<{ platform_create_plan: string }>(
        `select public.platform_create_plan('Growth', 'For a growing agency', 9900, 'USD', 'month')`,
      ),
    )
    const [yearly] = await db.asUser(cast.admin, (session) =>
      session.sql<{ platform_create_plan: string }>(
        `select public.platform_create_plan('Scale', 'Yearly', 120000, 'USD', 'year')`,
      ),
    )
    growthId = growth!.platform_create_plan
    yearlyId = yearly!.platform_create_plan

    await db.asUser(cast.admin, (session) =>
      session.sql(`select public.platform_set_agency_plan($1, $2, 'active')`, [
        cast.ownerOrg,
        growthId,
      ]),
    )
    await db.asUser(cast.admin, (session) =>
      session.sql(`select public.platform_set_agency_plan($1, $2, 'trialing')`, [
        cast.rivalOrg,
        yearlyId,
      ]),
    )
  })

  it('shows the assigned plan and hides the renter', async () => {
    const rows = await db.asUser(cast.admin, (session) =>
      session.sql<DirectoryRow>(`select * from public.platform_agency_directory()`),
    )

    expect(Object.keys(rows[0] ?? {}).sort()).toEqual([...DIRECTORY_COLUMNS].sort())
    expect(JSON.stringify(rows)).not.toContain('Secret')

    const byName = new Map(rows.map((row) => [row.name, row]))
    expect(byName.get('First Agency')).toMatchObject({
      owner_email: 'owner@platform.test',
      plan_name: 'Growth',
      currency: 'USD',
      billing_interval: 'month',
      status: 'active',
    })
    expect(Number(byName.get('First Agency')?.amount_minor)).toBe(9900)
    expect(byName.get('Second Agency')).toMatchObject({
      plan_name: 'Scale',
      billing_interval: 'year',
      status: 'trialing',
    })
  })

  it('counts monthly value from the assigned plans', async () => {
    const rows = await db.asUser(cast.admin, (session) =>
      session.sql<{
        currency: string
        monthly_recurring_minor: number
        subscription_count: number
      }>(`select * from public.platform_revenue_summary()`),
    )

    expect(rows).toHaveLength(1)
    expect(rows[0]?.currency).toBe('USD')
    expect(Number(rows[0]?.monthly_recurring_minor)).toBe(9900 + 10000)
    expect(Number(rows[0]?.subscription_count)).toBe(2)
  })

  it('refuses an agency owner who tries to create a plan', async () => {
    await db.asUser(cast.owner, (session) =>
      session.expectRejection(
        () =>
          session.sql(`select public.platform_create_plan('Stolen', null, 100, 'USD', 'month')`),
        /agency account/i,
      ),
    )
  })

  it('never changes the price of a plan that exists', async () => {
    await db.expectRejection(
      () => db.sql(`update public.platform_plans set amount_minor = 1 where id = $1`, [growthId]),
      /cannot change/i,
    )
    await db.asUser(cast.admin, (session) =>
      session.sql(`select public.platform_update_plan($1, 'Growth', 'Renamed copy', 5)`, [
        growthId,
      ]),
    )
    const [plan] = await db.sql<{ description: string; amount_minor: number | string }>(
      `select description, amount_minor from public.platform_plans where id = $1`,
      [growthId],
    )
    expect(plan?.description).toBe('Renamed copy')
    expect(Number(plan?.amount_minor)).toBe(9900)
  })

  it('keeps one free default plan while allowing admin to hide or show it', async () => {
    const [free] = await db.sql<{ id: string }>(
      `select id from public.platform_plans where is_default`,
    )
    await db.asUser(cast.admin, (session) =>
      session.expectRejection(
        () => session.sql(`select public.platform_set_default_plan($1)`, [growthId]),
        /visible and free/i,
      ),
    )

    // Admin can hide the default Free plan from public pricing and onboarding.
    await db.asUser(cast.admin, (session) =>
      session.sql(`select public.platform_set_plan_active($1, false)`, [free!.id]),
    )
    const hiddenFromPublic = await db.sql<{ id: string }>(
      `select id from public.public_pricing_plans() where id = $1`,
      [free!.id],
    )
    expect(hiddenFromPublic).toEqual([])

    // Restoring visibility brings Free back to the public catalog.
    await db.asUser(cast.admin, (session) =>
      session.sql(`select public.platform_set_plan_active($1, true)`, [free!.id]),
    )
    const visibleAgain = await db.sql<{ id: string }>(
      `select id from public.public_pricing_plans() where id = $1`,
      [free!.id],
    )
    expect(visibleAgain).toHaveLength(1)
  })
})

describe('agency subscriptions through Razorpay', () => {
  let thirdOwner: string
  let thirdOrg: string
  let thirdStaff: string
  let growthId: string
  let freeId: string

  beforeAll(async () => {
    const third = await signUp(db, {
      email: 'third@platform.test',
      fullName: 'Third Owner',
      organizationName: 'Third Agency',
      currency: 'INR',
      timeZone: 'Asia/Kolkata',
    })
    const staff = await signUp(db, { email: 'third-staff@platform.test', fullName: 'Staff' })
    if (!third.organizationId) throw new Error('third agency was not provisioned')
    thirdOwner = third.userId
    thirdOrg = third.organizationId
    thirdStaff = staff.userId

    await db.sql(
      `insert into public.organization_members (organization_id, user_id, role, status)
       values ($1, $2, 'staff', 'active')`,
      [thirdOrg, thirdStaff],
    )

    const [growth] = await db.sql<{ id: string }>(
      `select id from public.platform_plans where name = 'Growth'`,
    )
    const [free] = await db.sql<{ id: string }>(
      `select id from public.platform_plans where is_default`,
    )
    growthId = growth!.id
    freeId = free!.id
  })

  it('puts a new agency on the free default plan', async () => {
    const [overview] = await db.asUser(thirdOwner, (session) =>
      session.sql<{
        plan_id: string
        amount_minor: number | string
        provider: string
        status: string
      }>(`select * from public.agency_plan_overview($1)`, [thirdOrg]),
    )
    expect(overview?.plan_id).toBe(freeId)
    expect(Number(overview?.amount_minor)).toBe(0)
    expect(overview).toMatchObject({ provider: 'free', status: 'active' })

    const plans = await db.asUser(thirdOwner, (session) =>
      session.sql<{ id: string; is_current: boolean }>(
        `select id, is_current from public.agency_available_plans($1)`,
        [thirdOrg],
      ),
    )
    expect(plans.find((plan) => plan.id === freeId)?.is_current).toBe(true)
    expect(plans.some((plan) => plan.id === growthId)).toBe(true)
  })

  it('shows the plan to the owner only', async () => {
    await db.asUser(thirdStaff, (session) =>
      session.expectRejection(
        () => session.sql(`select * from public.agency_plan_overview($1)`, [thirdOrg]),
        /only the agency owner/i,
      ),
    )
    for (const fn of ['agency_plan_overview', 'agency_available_plans', 'agency_payment_history']) {
      await db.asUser(cast.owner, (session) =>
        session.expectRejection(
          () => session.sql(`select * from public.${fn}($1)`, [thirdOrg]),
          /not a member/i,
        ),
      )
    }
    await db.asAnon((session) =>
      session.expectRejection(
        () => session.sql(`select * from public.agency_plan_overview($1)`, [thirdOrg]),
        /permission denied/i,
      ),
    )
  })

  it('keeps the Razorpay writers away from signed-in users', async () => {
    await db.asUser(thirdOwner, (session) =>
      session.expectRejection(
        () =>
          session.sql(
            `select * from public.platform_service_record_subscription($1, $2, 'sub_forged', 'active')`,
            [thirdOrg, growthId],
          ),
        /permission denied/i,
      ),
    )
    await db.asUser(cast.admin, (session) =>
      session.expectRejection(
        () =>
          session.sql(
            `select public.platform_service_record_payment('pay_forged', null, 1, 'INR', 'captured')`,
          ),
        /permission denied/i,
      ),
    )
    await db.asUser(thirdOwner, (session) =>
      session.expectRejection(
        () => session.sql(`select public.platform_service_claim_webhook('evt', 'x')`),
        /permission denied/i,
      ),
    )
  })

  it('moves the agency to a paid plan only once Razorpay confirms it', async () => {
    await db.asServiceRole(thirdOwner, (session) =>
      session.sql(
        `select * from public.platform_service_record_subscription($1, $2, 'sub_A', 'incomplete')`,
        [thirdOrg, growthId],
      ),
    )
    const [pending] = await db.asUser(thirdOwner, (session) =>
      session.sql<{ plan_id: string; pending_plan_name: string }>(
        `select plan_id, pending_plan_name from public.agency_plan_overview($1)`,
        [thirdOrg],
      ),
    )
    expect(pending).toMatchObject({ plan_id: freeId, pending_plan_name: 'Growth' })

    await db.asServiceRole(thirdOwner, async (session) => {
      const [recorded] = await session.sql<{ platform_service_record_payment: boolean }>(
        `select public.platform_service_record_payment('pay_1', 'sub_A', 9900, 'USD', 'captured', now())`,
      )
      expect(recorded?.platform_service_record_payment).toBe(true)
      await session.sql(
        `select * from public.platform_service_record_subscription(null, null, 'sub_A', 'active', now() + interval '30 days')`,
      )
    })

    const [active] = await db.asUser(thirdOwner, (session) =>
      session.sql<{
        plan_id: string
        provider: string
        status: string
        pending_plan_id: string | null
      }>(`select plan_id, provider, status, pending_plan_id from public.agency_plan_overview($1)`, [
        thirdOrg,
      ]),
    )
    expect(active).toMatchObject({
      plan_id: growthId,
      provider: 'razorpay',
      status: 'active',
      pending_plan_id: null,
    })

    const history = await db.asUser(thirdOwner, (session) =>
      session.sql<{ razorpay_payment_id: string; status: string; plan_name: string }>(
        `select razorpay_payment_id, status, plan_name from public.agency_payment_history($1)`,
        [thirdOrg],
      ),
    )
    expect(history).toEqual([
      { razorpay_payment_id: 'pay_1', status: 'captured', plan_name: 'Growth' },
    ])
  })

  it('does not downgrade a captured payment when an older event arrives', async () => {
    await db.asServiceRole(thirdOwner, (session) =>
      session.sql(
        `select public.platform_service_record_payment('pay_1', 'sub_A', 9900, 'USD', 'authorized')`,
      ),
    )
    const [row] = await db.sql<{ status: string }>(
      `select status from public.platform_payments where razorpay_payment_id = 'pay_1'`,
    )
    expect(row?.status).toBe('captured')
  })

  it('gives the admin the agency, its payments and the dashboard', async () => {
    const [detail] = await db.asUser(cast.admin, (session) =>
      session.sql<{
        name: string
        owner_email: string
        member_count: number
        vehicle_count: number
        razorpay_subscription_id: string
      }>(`select * from public.platform_agency_detail($1)`, [thirdOrg]),
    )
    expect(detail).toMatchObject({
      name: 'Third Agency',
      owner_email: 'third@platform.test',
      member_count: 2,
      vehicle_count: 0,
      razorpay_subscription_id: 'sub_A',
    })

    const payments = await db.asUser(cast.admin, (session) =>
      session.sql<{ organization_name: string; status: string }>(
        `select organization_name, status from public.platform_list_payments('captured')`,
      ),
    )
    expect(payments).toEqual([{ organization_name: 'Third Agency', status: 'captured' }])

    const [summary] = await db.asUser(cast.admin, (session) =>
      session.sql<{ total_agencies: number; paying_agencies: number }>(
        `select * from public.platform_dashboard_summary()`,
      ),
    )
    expect(Number(summary?.total_agencies)).toBe(3)
    expect(Number(summary?.paying_agencies)).toBe(3)

    const revenue = await db.asUser(cast.admin, (session) =>
      session.sql<{ currency: string; collected_this_month_minor: number | string }>(
        `select currency, collected_this_month_minor from public.platform_revenue_summary()`,
      ),
    )
    expect(Number(revenue.find((row) => row.currency === 'USD')?.collected_this_month_minor)).toBe(
      9900,
    )

    for (const query of [
      `select * from public.platform_dashboard_summary()`,
      `select * from public.platform_agency_detail('${thirdOrg}')`,
      `select * from public.platform_list_payments()`,
      `select * from public.platform_get_settings()`,
    ]) {
      await db.asUser(thirdOwner, (session) =>
        session.expectRejection(() => session.sql(query), /agency account/i),
      )
    }
  })

  it('marks the agency canceled on expiry, blocks operational writes, and preserves past_due grace', async () => {
    // Retry grace (`past_due`) keeps operational writes working while Razorpay retries.
    await db.asServiceRole(thirdOwner, (session) =>
      session.sql(
        `select * from public.platform_service_record_subscription(null, null, 'sub_A', 'past_due')`,
      ),
    )
    const [pastDueState] = await db.asUser(thirdOwner, (session) =>
      session.sql<{ status: string; is_expired: boolean }>(
        `select status, is_expired from public.my_agency_subscription_states() where organization_id = $1`,
        [thirdOrg],
      ),
    )
    expect(pastDueState).toMatchObject({ status: 'past_due', is_expired: false })
    await db.asUser(thirdOwner, (session) =>
      session.sql(
        `insert into public.customers (organization_id, first_name, last_name) values ($1, 'Grace', 'Period')`,
        [thirdOrg],
      ),
    )

    // Expiration/cancellation stops silent Free fallback and locks operational writes until renewed.
    await db.asServiceRole(thirdOwner, (session) =>
      session.sql(
        `select * from public.platform_service_record_subscription(null, null, 'sub_A', 'canceled')`,
      ),
    )
    const [overview] = await db.asUser(thirdOwner, (session) =>
      session.sql<{ plan_id: string; status: string }>(
        `select plan_id, status from public.agency_plan_overview($1)`,
        [thirdOrg],
      ),
    )
    expect(overview).toMatchObject({ plan_id: growthId, status: 'canceled' })

    const [expiredState] = await db.asUser(thirdStaff, (session) =>
      session.sql<{ status: string; is_expired: boolean }>(
        `select status, is_expired from public.my_agency_subscription_states() where organization_id = $1`,
        [thirdOrg],
      ),
    )
    expect(expiredState).toMatchObject({ status: 'canceled', is_expired: true })

    // Even the previously active Growth plan now offers Buy/Renew instead of is_current = true.
    const [growthAvailable] = await db.asUser(thirdOwner, (session) =>
      session.sql<{ is_current: boolean }>(
        `select is_current from public.agency_available_plans($1) where id = $2`,
        [thirdOrg, growthId],
      ),
    )
    expect(growthAvailable?.is_current).toBe(false)

    await db.asUser(thirdOwner, async (session) => {
      await session.expectRejection(
        () =>
          session.sql(
            `insert into public.vehicles (organization_id, make, model, registration_plate, currency)
             values ($1, 'Honda', 'City', 'EXP-001', 'INR')`,
            [thirdOrg],
          ),
        /subscription has expired/i,
      )
    })

    // Explicitly switching back to Free restores access (unless Free is hidden).
    await db.asUser(thirdOwner, (session) =>
      session.sql(`select public.agency_select_free_plan($1, $2)`, [thirdOrg, freeId]),
    )
    const [restoredState] = await db.asUser(thirdOwner, (session) =>
      session.sql<{ status: string; is_expired: boolean }>(
        `select status, is_expired from public.my_agency_subscription_states() where organization_id = $1`,
        [thirdOrg],
      ),
    )
    expect(restoredState).toMatchObject({ status: 'active', is_expired: false })
  })

  it('applies a webhook event once', async () => {
    const claims = await db.asServiceRole(thirdOwner, async (session) => [
      await session.sql<{ platform_service_claim_webhook: boolean }>(
        `select public.platform_service_claim_webhook('evt_1', 'subscription.charged')`,
      ),
      await session.sql<{ platform_service_claim_webhook: boolean }>(
        `select public.platform_service_claim_webhook('evt_1', 'subscription.charged')`,
      ),
    ])
    expect(claims.map(([row]) => row?.platform_service_claim_webhook)).toEqual([true, false])
  })

  it('shows the admin settings to the agency billing page', async () => {
    await db.asUser(cast.admin, (session) =>
      session.sql(`select public.platform_update_settings('Ztrack Ltd', 'Help@Ztrack.test')`),
    )
    const [settings] = await db.asUser(cast.admin, (session) =>
      session.sql<{ support_email: string; last_webhook_event: string }>(
        `select support_email, last_webhook_event from public.platform_get_settings()`,
      ),
    )
    expect(settings).toMatchObject({
      support_email: 'help@ztrack.test',
      last_webhook_event: 'subscription.charged',
    })

    const [overview] = await db.asUser(thirdOwner, (session) =>
      session.sql<{ company_name: string }>(
        `select company_name from public.agency_plan_overview($1)`,
        [thirdOrg],
      ),
    )
    expect(overview?.company_name).toBe('Ztrack Ltd')
  })

  it('ignores out-of-order and late authenticated webhooks once active', async () => {
    await db.asServiceRole(thirdOwner, async (session) => {
      await session.sql(
        `select * from public.platform_service_record_subscription($1, $2, 'sub_order', 'incomplete', null, '2026-12-01T10:00:00Z'::timestamptz)`,
        [thirdOrg, growthId],
      )
      await session.sql(
        `select * from public.platform_service_record_subscription(null, null, 'sub_order', 'active', now() + interval '30 days', '2026-12-01T10:01:00Z'::timestamptz)`,
      )
      // Older event arriving late
      await session.sql(
        `select * from public.platform_service_record_subscription(null, null, 'sub_order', 'past_due', null, '2026-12-01T10:00:30Z'::timestamptz)`,
      )
      // Same-second late authenticated event
      await session.sql(
        `select * from public.platform_service_record_subscription(null, null, 'sub_order', 'incomplete', null, '2026-12-01T10:01:00Z'::timestamptz)`,
      )
    })

    const [row] = await db.asUser(thirdOwner, (session) =>
      session.sql<{ status: string; provider: string }>(
        `select status, provider from public.agency_plan_overview($1)`,
        [thirdOrg],
      ),
    )
    expect(row).toMatchObject({ status: 'active', provider: 'razorpay' })
  })

  it('supports trial days, features, public pricing catalog, and vehicle/team limits', async () => {
    const [limitedPlanId] = await db.asUser(cast.admin, (session) =>
      session.sql<{ platform_create_plan: string }>(
        `select public.platform_create_plan(
           'Micro Desk',
           'Capped plan',
           49900,
           'INR',
           'month',
           14,
           'Starter cap',
           true,
           '["Up to 1 vehicle", "Up to 1 seat"]'::jsonb,
           '{"max_vehicles": 1, "max_team_members": 1}'::jsonb
         )`,
      ),
    )
    expect(limitedPlanId?.platform_create_plan).toBeTruthy()

    const catalog = await db.sql<{ name: string; trial_days: number }>(
      `select name, trial_days from public.public_pricing_plans() where id = $1`,
      [limitedPlanId!.platform_create_plan],
    )
    expect(catalog[0]).toMatchObject({ name: 'Micro Desk', trial_days: 14 })

    // Move thirdOrg onto Micro Desk and verify vehicle cap is enforced on insert
    await db.asUser(cast.admin, (session) =>
      session.sql(`select public.platform_set_agency_plan($1, $2, 'trialing')`, [
        thirdOrg,
        limitedPlanId!.platform_create_plan,
      ]),
    )
    await db.asUser(thirdOwner, async (session) => {
      await session.sql(
        `insert into public.vehicles (organization_id, make, model, registration_plate, currency)
         values ($1, 'Tata', 'Nexon', 'LIM-001', 'INR')`,
        [thirdOrg],
      )
      await session.expectRejection(
        () =>
          session.sql(
            `insert into public.vehicles (organization_id, make, model, registration_plate, currency)
             values ($1, 'Tata', 'Punch', 'LIM-002', 'INR')`,
            [thirdOrg],
          ),
        /allows up to 1 active vehicles/i,
      )
    })
  })

  it('allows reusing hidden plan names, tracks single trials, manual expiries, cancel-at-period-end, and blocks un-onboarded access when Free is hidden', async () => {
    // 1. Hide an existing paid plan and create a new active plan with the same name.
    const [legacyPlanRow] = await db.asUser(cast.admin, (session) =>
      session.sql<{ platform_create_plan: string }>(
        `select public.platform_create_plan('Repriceable Plan', 'Old price', 29900, 'INR', 'month', 7)`,
      ),
    )
    const legacyPlanId = legacyPlanRow!.platform_create_plan
    await db.asUser(cast.admin, (session) =>
      session.sql(`select public.platform_set_plan_active($1, false)`, [legacyPlanId]),
    )

    const [repricedPlanRow] = await db.asUser(cast.admin, (session) =>
      session.sql<{ platform_create_plan: string }>(
        `select public.platform_create_plan('Repriceable Plan', 'New price', 39900, 'INR', 'month', 7)`,
      ),
    )
    const repricedPlanId = repricedPlanRow!.platform_create_plan
    expect(repricedPlanId).toBeTruthy()
    expect(repricedPlanId).not.toBe(legacyPlanId)

    // Unhiding the legacy plan while the active plan uses that name must fail cleanly.
    await db.asUser(cast.admin, (session) =>
      session.expectRejection(
        () => session.sql(`select public.platform_set_plan_active($1, true)`, [legacyPlanId]),
        /active plan with that name already exists/i,
      ),
    )

    // 2. Trial usage is marked once per agency and exposed on agency_plan_overview.
    const freshAgency = await signUp(db, {
      email: 'edgecases@platform.test',
      fullName: 'Edge Owner',
      organizationName: 'Edge Cases Agency',
      currency: 'INR',
      timeZone: 'Asia/Kolkata',
    })
    const freshOrg = freshAgency.organizationId!
    const [defaultFreeRow] = await db.sql<{ id: string }>(
      `select id from public.platform_plans where is_default = true limit 1`,
    )
    const freePlanId = defaultFreeRow!.id

    // New agency with Free active and plan_selected_at NULL is not expired.
    let [freshState] = await db.asUser(freshAgency.userId, (session) =>
      session.sql<{ is_expired: boolean }>(`select is_expired from public.my_agency_subscription_states()`),
    )
    expect(freshState?.is_expired).toBe(false)

    // Hiding Free while plan_selected_at IS NULL blocks operational writes at DB layer too.
    await db.asUser(cast.admin, (session) =>
      session.sql(`select public.platform_set_plan_active($1, false)`, [freePlanId]),
    )
    ;[freshState] = await db.asUser(freshAgency.userId, (session) =>
      session.sql<{ is_expired: boolean }>(`select is_expired from public.my_agency_subscription_states()`),
    )
    expect(freshState?.is_expired).toBe(true)
    await db.asUser(freshAgency.userId, (session) =>
      session.expectRejection(
        () =>
          session.sql(
            `insert into public.vehicles (organization_id, make, model, registration_plate, currency)
             values ($1, 'Honda', 'City', 'BLK-001', 'INR')`,
            [freshOrg],
          ),
        /subscription has expired|choose an active plan/i,
      ),
    )

    // Even while Free is hidden, Step 2 onboarding (public.create_organization) must still succeed
    // so the new user can reach Step 3 (Select a plan), while vehicle writes stay blocked until paid.
    const onboardingUser = await signUp(db, {
      email: 'onboarding-hidden-free@platform.test',
      fullName: 'New Founder',
    })
    expect(onboardingUser.organizationId).toBeNull()
    const [createdOrg] = await db.asUser(onboardingUser.userId, (session) =>
      session.sql<{ id: string }>(
        `select id from public.create_organization('Zkqy Hidden Free Test', 'IN', 'INR', 'Asia/Kolkata', 'en')`,
      ),
    )
    expect(createdOrg?.id).toBeTruthy()
    await db.asUser(onboardingUser.userId, (session) =>
      session.expectRejection(
        () =>
          session.sql(
            `insert into public.vehicles (organization_id, make, model, registration_plate, currency)
             values ($1, 'Honda', 'Amaze', 'BLK-002', 'INR')`,
            [createdOrg!.id],
          ),
        /subscription has expired|choose an active plan/i,
      ),
    )

    await db.asUser(cast.admin, (session) =>
      session.sql(`select public.platform_set_plan_active($1, true)`, [freePlanId]),
    )

    // Trialing records trial_used_at permanently; switching back keeps trial_used = true.
    await db.asServiceRole(freshAgency.userId, async (session) => {
      await session.sql(
        `select * from public.platform_service_record_subscription($1, $2, 'sub_edge_trial', 'incomplete', null, now())`,
        [freshOrg, repricedPlanId],
      )
      await session.sql(
        `select * from public.platform_service_record_subscription(null, null, 'sub_edge_trial', 'trialing', now() + interval '7 days', now() + interval '1 second')`,
      )
    })

    // Non-service roles cannot call service-only helpers.
    await db.asUser(freshAgency.userId, (session) =>
      session.expectRejection(
        () => session.sql(`select public.platform_service_mark_cancel_at_period_end($1)`, [freshOrg]),
        /permission denied/i,
      ),
    )
    await db.asUser(freshAgency.userId, (session) =>
      session.expectRejection(
        () =>
          session.sql(`select public.platform_service_clear_pending_subscription($1)`, [freshOrg]),
        /permission denied/i,
      ),
    )

    // Scheduled cancel_at_period_end stays accessible until current_period_end, then expires.
    await db.asServiceRole(freshAgency.userId, (session) =>
      session.sql(`select public.platform_service_mark_cancel_at_period_end($1)`, [freshOrg]),
    )
    const [overviewBefore] = await db.asUser(freshAgency.userId, (session) =>
      session.sql<{ cancel_at_period_end: boolean; trial_used: boolean }>(
        `select cancel_at_period_end, trial_used from public.agency_plan_overview($1)`,
        [freshOrg],
      ),
    )
    expect(overviewBefore).toEqual({ cancel_at_period_end: true, trial_used: true })

    // Pending checkout can be cleared cleanly by service_role.
    await db.asServiceRole(freshAgency.userId, async (session) => {
      await session.sql(
        `select * from public.platform_service_record_subscription($1, $2, 'sub_pending_clear', 'incomplete', null, now() + interval '5 seconds')`,
        [freshOrg, repricedPlanId],
      )
      await session.sql(`select public.platform_service_clear_pending_subscription($1)`, [freshOrg])
    })
    const [afterClear] = await db.asUser(freshAgency.userId, (session) =>
      session.sql<{ pending_plan_id: string | null; pending_razorpay_subscription_id: string | null }>(
        `select pending_plan_id, pending_razorpay_subscription_id from public.agency_plan_overview($1)`,
        [freshOrg],
      ),
    )
    expect(afterClear).toEqual({
      pending_plan_id: null,
      pending_razorpay_subscription_id: null,
    })

    // Admin can set manual period end dates (expired past date pauses workspace) and edit grandfathered hidden plans.
    await db.asUser(cast.admin, (session) =>
      session.sql(`select public.platform_set_plan_active($1, false)`, [repricedPlanId]),
    )
    await db.asUser(cast.admin, (session) =>
      session.sql(
        `select public.platform_set_agency_plan($1, $2, 'active', now() - interval '1 day')`,
        [freshOrg, repricedPlanId],
      ),
    )
    const [expiredManualState] = await db.asUser(freshAgency.userId, (session) =>
      session.sql<{ is_expired: boolean }>(`select is_expired from public.my_agency_subscription_states()`),
    )
    expect(expiredManualState?.is_expired).toBe(true)

    // Extending manual period_end into the future while keeping the grandfathered hidden plan restores access.
    await db.asUser(cast.admin, (session) =>
      session.sql(
        `select public.platform_set_agency_plan($1, $2, 'active', now() + interval '10 days')`,
        [freshOrg, repricedPlanId],
      ),
    )
    const [restoredState] = await db.asUser(freshAgency.userId, (session) =>
      session.sql<{ is_expired: boolean }>(`select is_expired from public.my_agency_subscription_states()`),
    )
    expect(restoredState?.is_expired).toBe(false)
  })

  it('controls signup email verification policy in platform_settings and protects email_verified_at', async () => {
    // Defaults to required.
    const [initialPolicy] = await db.asAnon((session) =>
      session.sql<{ require_email_verification: boolean }>(
        `select * from public.auth_signup_policy()`,
      ),
    )
    expect(initialPolicy?.require_email_verification).toBe(true)

    // Non-admins cannot change the setting.
    await db.asUser(cast.owner, (session) =>
      session.expectRejection(
        () =>
          session.sql(
            `select public.platform_update_settings('Ztrack Ltd', 'help@ztrack.test', false)`,
          ),
        /admin/i,
      ),
    )

    // Admin can disable email verification on signup, and the public policy reflects it immediately.
    await db.asUser(cast.admin, (session) =>
      session.sql(
        `select public.platform_update_settings('Ztrack Ltd', 'help@ztrack.test', false)`,
      ),
    )
    const [disabledPolicy] = await db.asAnon((session) =>
      session.sql<{ require_email_verification: boolean }>(
        `select * from public.auth_signup_policy()`,
      ),
    )
    expect(disabledPolicy?.require_email_verification).toBe(false)

    // Subsequent settings update without the 3rd param preserves require_email_verification = false.
    await db.asUser(cast.admin, (session) =>
      session.sql(`select public.platform_update_settings('Ztrack Ltd', 'support@ztrack.test')`),
    )
    const [preserved] = await db.asUser(cast.admin, (session) =>
      session.sql<{ require_email_verification: boolean; support_email: string }>(
        `select require_email_verification, support_email from public.platform_get_settings()`,
      ),
    )
    expect(preserved).toEqual({
      require_email_verification: false,
      support_email: 'support@ztrack.test',
    })

    // Clients cannot call the service-only unverified helper or forge profiles.email_verified_at.
    await db.asUser(cast.owner, (session) =>
      session.expectRejection(
        () => session.sql(`select public.auth_service_mark_email_unverified($1)`, [cast.owner]),
        /permission denied/i,
      ),
    )

    await db.asServiceRole(cast.owner, (session) =>
      session.sql(`select public.auth_service_mark_email_unverified($1)`, [cast.owner]),
    )
    const [unverified] = await db.asUser(cast.owner, (session) =>
      session.sql<{ email_verified_at: string | null }>(
        `select email_verified_at from public.profiles where id = $1`,
        [cast.owner],
      ),
    )
    expect(unverified?.email_verified_at).toBeNull()

    // Direct profile update cannot forge email_verified_at.
    await db.asUser(cast.owner, (session) =>
      session.sql(`update public.profiles set email_verified_at = now() where id = $1`, [
        cast.owner,
      ]),
    )
    const [stillUnverified] = await db.asUser(cast.owner, (session) =>
      session.sql<{ email_verified_at: string | null }>(
        `select email_verified_at from public.profiles where id = $1`,
        [cast.owner],
      ),
    )
    expect(stillUnverified?.email_verified_at).toBeNull()

    // A password-only JWT cannot bypass verification via complete_my_email_verification().
    await db.asUser(cast.owner, async (session) => {
      await session.exec(
        `set request.jwt.claims = '${JSON.stringify({ sub: cast.owner, amr: [{ method: 'password', timestamp: 1 }] })}'`,
      )
      try {
        await session.expectRejection(
          () => session.sql(`select public.complete_my_email_verification()`),
          /confirmation code or link/i,
        )
      } finally {
        await session.exec(`reset request.jwt.claims`)
      }
    })

    // An OTP-verified JWT completes verification and stamps email_verified_at.
    await db.asUser(cast.owner, async (session) => {
      await session.exec(
        `set request.jwt.claims = '${JSON.stringify({ sub: cast.owner, amr: [{ method: 'otp', timestamp: 2 }] })}'`,
      )
      try {
        await session.sql(`select public.complete_my_email_verification()`)
      } finally {
        await session.exec(`reset request.jwt.claims`)
      }
    })
    const [verified] = await db.asUser(cast.owner, (session) =>
      session.sql<{ email_verified_at: string | null }>(
        `select email_verified_at from public.profiles where id = $1`,
        [cast.owner],
      ),
    )
    expect(verified?.email_verified_at).not.toBeNull()

    // Reset back to enabled for downstream clarity.
    await db.asUser(cast.admin, (session) =>
      session.sql(
        `select public.platform_update_settings('Ztrack Ltd', 'support@ztrack.test', true)`,
      ),
    )
  })

  it('allows platform admin to assign hidden/archived plans to an agency without expiring access', async () => {
    const [hiddenPlanRow] = await db.asUser(cast.admin, (session) =>
      session.sql<{ platform_create_plan: string }>(
        `select public.platform_create_plan('VIP Private Plan', 'Custom offline plan', 49000, 'OMR', 'month', 0)`,
      ),
    )
    const hiddenPlanId = hiddenPlanRow!.platform_create_plan

    await db.asUser(cast.admin, (session) =>
      session.sql(`select public.platform_set_plan_active($1, false)`, [hiddenPlanId]),
    )

    // Hidden plans remain absent from public pricing catalog,
    const publicPlans = await db.sql<{ id: string }>(
      `select id from public.public_pricing_plans()`,
    )
    expect(publicPlans.some((p) => p.id === hiddenPlanId)).toBe(false)

    // but platform admin can assign the hidden plan to an agency.
    await db.asUser(cast.admin, (session) =>
      session.sql(`select public.platform_set_agency_plan($1, $2, 'active')`, [
        cast.ownerOrg,
        hiddenPlanId,
      ]),
    )

    const [overview] = await db.asUser(cast.owner, (session) =>
      session.sql<{ plan_id: string; plan_name: string; status: string }>(
        `select plan_id, plan_name, status::text from public.agency_plan_overview($1)`,
        [cast.ownerOrg],
      ),
    )
    expect(overview?.plan_id).toBe(hiddenPlanId)
    expect(overview?.plan_name).toBe('VIP Private Plan')
    expect(overview?.status).toBe('active')

    const [subState] = await db.asUser(cast.owner, (session) =>
      session.sql<{ is_expired: boolean }>(
        `select is_expired from public.my_agency_subscription_states() where organization_id = $1`,
        [cast.ownerOrg],
      ),
    )
    expect(subState?.is_expired).toBe(false)
  })
})
