// @vitest-environment node
/**
 * Mandatory plan selection after sign-up.
 *
 * Ensures newly created agencies cannot bypass plan selection:
 *   - Newly created organizations have `plan_selected_at IS NULL` and are excluded
 *     from `my_plan_selected_organizations()`.
 *   - Owners can confirm an active zero-price plan via `agency_select_free_plan`.
 *   - Paid checkouts keep `plan_selected_at IS NULL` while `incomplete`, and set
 *     it once confirmed (`active` / `trialing`).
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

describe('mandatory plan selection gate', () => {
  it('starts new agencies with plan_selected_at null until the owner selects a plan', async () => {
    const owner = await signUp(db, {
      email: 'new-owner@plans.test',
      fullName: 'New Owner',
      organizationName: 'Pending Plan Rentals',
    })
    const staff = await signUp(db, { email: 'staff@plans.test', fullName: 'Desk Staff' })
    const admin = await signUp(db, { email: 'admin@plans.test', fullName: 'Platform Admin' })

    const orgId = owner.organizationId!
    expect(orgId).toBeTruthy()

    await db.sql(
      `insert into public.organization_members (organization_id, user_id, role, status)
       values ($1, $2, 'staff', 'active')`,
      [orgId, staff.userId],
    )

    const [sub] = await db.sql<{ plan_selected_at: string | null }>(
      `select plan_selected_at from public.platform_subscriptions where organization_id = $1`,
      [orgId],
    )
    expect(sub?.plan_selected_at).toBeNull()

    const beforeSelect = await db.asUser(owner.userId, (session) =>
      session.sql<{ my_plan_selected_organizations: string }>(
        `select * from public.my_plan_selected_organizations()`,
      ),
    )
    expect(beforeSelect).toHaveLength(0)

    const [freePlan] = await db.sql<{ id: string }>(
      `select id from public.platform_plans where is_default`,
    )
    expect(freePlan?.id).toBeTruthy()

    // Non-owners cannot select the agency plan.
    await db.asUser(staff.userId, (session) =>
      session.expectRejection(
        () =>
          session.sql(`select public.agency_select_free_plan($1, $2)`, [orgId, freePlan!.id]),
        /only the agency owner/i,
      ),
    )

    // Create a paid plan via admin and verify agency_select_free_plan rejects it.
    await db.asServiceRole(admin.userId, (session) =>
      session.sql(`select public.platform_service_grant_operator($1)`, [admin.userId]),
    )
    const [paid] = await db.asUser(admin.userId, (session) =>
      session.sql<{ platform_create_plan: string }>(
        `select public.platform_create_plan('Pro', 'Paid plan', 199900, 'INR', 'month', 14)`,
      ),
    )
    await db.asUser(owner.userId, (session) =>
      session.expectRejection(
        () =>
          session.sql(`select public.agency_select_free_plan($1, $2)`, [
            orgId,
            paid!.platform_create_plan,
          ]),
        /require payment checkout/i,
      ),
    )

    // Confirming the free plan sets plan_selected_at and unlocks the workspace.
    await db.asUser(owner.userId, (session) =>
      session.sql(`select public.agency_select_free_plan($1, $2)`, [orgId, freePlan!.id]),
    )

    const afterSelect = await db.asUser(owner.userId, (session) =>
      session.sql<{ my_plan_selected_organizations: string }>(
        `select * from public.my_plan_selected_organizations()`,
      ),
    )
    expect(afterSelect.map((r) => r.my_plan_selected_organizations)).toEqual([orgId])

    // Active members also see the organization as ready.
    const staffReady = await db.asUser(staff.userId, (session) =>
      session.sql<{ my_plan_selected_organizations: string }>(
        `select * from public.my_plan_selected_organizations()`,
      ),
    )
    expect(staffReady.map((r) => r.my_plan_selected_organizations)).toEqual([orgId])
  })

  it('keeps plan_selected_at null while paid checkout is incomplete, then sets it when confirmed', async () => {
    const owner = await signUp(db, {
      email: 'paid-owner@plans.test',
      fullName: 'Paid Owner',
      organizationName: 'Paid Pending Rentals',
    })
    const orgId = owner.organizationId!
    const [paid] = await db.sql<{ id: string }>(
      `select id from public.platform_plans where amount_minor > 0 limit 1`,
    )

    // Starting checkout creates an incomplete pending subscription — still locked.
    await db.asServiceRole(owner.userId, (session) =>
      session.sql(
        `select * from public.platform_service_record_subscription($1, $2, 'sub_pending_1', 'incomplete')`,
        [orgId, paid!.id],
      ),
    )

    const whileIncomplete = await db.asUser(owner.userId, (session) =>
      session.sql<{ my_plan_selected_organizations: string }>(
        `select * from public.my_plan_selected_organizations()`,
      ),
    )
    expect(whileIncomplete).toHaveLength(0)

    // Confirming the subscription marks plan_selected_at and unlocks the workspace.
    await db.asServiceRole(owner.userId, (session) =>
      session.sql(
        `select * from public.platform_service_record_subscription(null, null, 'sub_pending_1', 'trialing', now() + interval '14 days')`,
      ),
    )

    const afterConfirm = await db.asUser(owner.userId, (session) =>
      session.sql<{ my_plan_selected_organizations: string }>(
        `select * from public.my_plan_selected_organizations()`,
      ),
    )
    expect(afterConfirm.map((r) => r.my_plan_selected_organizations)).toEqual([orgId])
  })
})
