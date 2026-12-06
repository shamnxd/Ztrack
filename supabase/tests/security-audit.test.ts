// @vitest-environment node
/**
 * Security audit regression tests.
 *
 * Verifies tenant-scoped composite foreign keys for `rental_line_item_id`,
 * `BEFORE INSERT` derived financial guards on `rentals` and `ap_bills`,
 * voided payable/invoice immutability, invoice arithmetic integrity, and
 * `submit_demo_request` flood/duplicate throttling under real RLS roles.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { TestDatabase, addMember, signUp } from './support/harness'

let db: TestDatabase

let agencyA: {
  ownerId: string
  managerId: string
  staffId: string
  organizationId: string
  vehicleId: string
  customerId: string
  rental1Id: string
  rental2Id: string
  lineItem1Id: string
  lineItem2Id: string
}

let agencyB: {
  ownerId: string
  organizationId: string
  vehicleId: string
  customerId: string
  rentalId: string
  lineItemId: string
}

beforeAll(async () => {
  db = await TestDatabase.create()

  const aOwner = await signUp(db, {
    email: 'owner-a@sec-audit.test',
    fullName: 'Owner A',
    organizationName: 'Audit Fleet A',
    currency: 'EUR',
  })
  const bOwner = await signUp(db, {
    email: 'owner-b@sec-audit.test',
    fullName: 'Owner B',
    organizationName: 'Audit Fleet B',
    currency: 'EUR',
  })
  if (!aOwner.organizationId || !bOwner.organizationId) {
    throw new Error('Organization provisioning failed during security audit setup.')
  }

  const aManager = await signUp(db, { email: 'manager-a@sec-audit.test', fullName: 'Manager A' })
  const aStaff = await signUp(db, { email: 'staff-a@sec-audit.test', fullName: 'Staff A' })
  await addMember(db, aOwner.organizationId, aManager.userId, 'manager')
  await addMember(db, aOwner.organizationId, aStaff.userId, 'staff')

  // Enable all plan features on the default active plan for both agencies.
  await db.sql(
    `update public.platform_plans
        set limits = jsonb_build_object(
          'tolls_and_fines', true,
          'accounts_payable', true,
          'invoices', true,
          'expenses', true
        )
      where id in (select plan_id from public.platform_subscriptions where organization_id in ($1, $2))`,
    [aOwner.organizationId, bOwner.organizationId],
  )

  const seedAgency = async (orgId: string, prefix: string) => {
    const [vehicle] = await db.sql<{ id: string }>(
      `insert into public.vehicles (organization_id, make, model, registration_plate, currency, daily_rate_minor)
       values ($1, 'Toyota', 'Camry', $2, 'EUR', 10000) returning id`,
      [orgId, `${prefix}-001`],
    )
    const [customer] = await db.sql<{ id: string }>(
      `insert into public.customers (organization_id, first_name, last_name, email)
       values ($1, 'Alice', $2, $3) returning id`,
      [orgId, prefix, `${prefix.toLowerCase()}@example.test`],
    )
    const [r1] = await db.sql<{ id: string }>(
      `insert into public.rentals
         (organization_id, vehicle_id, customer_id, starts_at, ends_at, currency, daily_rate_minor, total_minor, status)
       values ($1, $2, $3, '2030-01-01T09:00:00Z', '2030-01-04T09:00:00Z', 'EUR', 10000, 30000, 'reserved')
       returning id`,
      [orgId, vehicle!.id, customer!.id],
    )
    const [li1] = await db.sql<{ id: string }>(
      `insert into public.rental_line_items
         (organization_id, rental_id, kind, description, quantity, unit_amount_minor, amount_minor)
       values ($1, $2, 'other', 'Toll pass', 1, 2500, 2500) returning id`,
      [orgId, r1!.id],
    )
    return {
      vehicleId: vehicle!.id,
      customerId: customer!.id,
      rental1Id: r1!.id,
      lineItem1Id: li1!.id,
    }
  }

  const seededA = await seedAgency(aOwner.organizationId, 'AUD-A')
  const [r2] = await db.sql<{ id: string }>(
    `insert into public.rentals
       (organization_id, vehicle_id, customer_id, starts_at, ends_at, currency, daily_rate_minor, total_minor, status)
     values ($1, $2, $3, '2030-02-01T09:00:00Z', '2030-02-04T09:00:00Z', 'EUR', 10000, 30000, 'reserved')
     returning id`,
    [aOwner.organizationId, seededA.vehicleId, seededA.customerId],
  )
  const [li2] = await db.sql<{ id: string }>(
    `insert into public.rental_line_items
       (organization_id, rental_id, kind, description, quantity, unit_amount_minor, amount_minor)
     values ($1, $2, 'other', 'Second hire fee', 1, 4000, 4000) returning id`,
    [aOwner.organizationId, r2!.id],
  )

  const seededB = await seedAgency(bOwner.organizationId, 'AUD-B')

  agencyA = {
    ownerId: aOwner.userId,
    managerId: aManager.userId,
    staffId: aStaff.userId,
    organizationId: aOwner.organizationId,
    vehicleId: seededA.vehicleId,
    customerId: seededA.customerId,
    rental1Id: seededA.rental1Id,
    rental2Id: r2!.id,
    lineItem1Id: seededA.lineItem1Id,
    lineItem2Id: li2!.id,
  }
  agencyB = {
    ownerId: bOwner.userId,
    organizationId: bOwner.organizationId,
    vehicleId: seededB.vehicleId,
    customerId: seededB.customerId,
    rentalId: seededB.rental1Id,
    lineItemId: seededB.lineItem1Id,
  }
}, 120_000)

afterAll(async () => {
  await db?.close()
})

describe('cross-tenant composite rental_line_item_id isolation', () => {
  it('blocks tolls_and_fines from referencing another agency rental_line_item_id', async () => {
    await db.asUser(agencyA.staffId, async (session) => {
      await session.expectRejection(
        () =>
          session.sql(
            `insert into public.tolls_and_fines
               (organization_id, vehicle_id, rental_line_item_id, occurred_at, description, currency, amount_minor)
             values ($1, $2, $3, '2030-01-02T10:00:00Z', 'Cross-org toll', 'EUR', 1500)`,
            [agencyA.organizationId, agencyA.vehicleId, agencyB.lineItemId],
          ),
        /tolls_and_fines_rental_line_item_org_fkey|violates foreign key constraint/i,
      )
    })
  })

  it('blocks invoices from referencing another agency rental_line_item_id or mismatched rental', async () => {
    await db.asUser(agencyA.managerId, async (session) => {
      await session.expectRejection(
        () =>
          session.sql(
            `insert into public.invoices
               (organization_id, customer_id, rental_line_item_id, invoice_number, currency, issued_on,
                subtotal_minor, tax_rate_bps, tax_minor, total_minor, line_summary)
             values ($1, $2, $3, 'INV-XORG-1', 'EUR', '2030-01-05', 2500, 0, 0, 2500, 'Cross-org')`,
            [agencyA.organizationId, agencyA.customerId, agencyB.lineItemId],
          ),
        /violates foreign key constraint|does not belong to this organization/i,
      )

      await session.expectRejection(
        () =>
          session.sql(
            `insert into public.invoices
               (organization_id, customer_id, rental_id, rental_line_item_id, invoice_number, currency, issued_on,
                subtotal_minor, tax_rate_bps, tax_minor, total_minor, line_summary)
             values ($1, $2, $3, $4, 'INV-MISMATCH-1', 'EUR', '2030-01-05', 4000, 0, 0, 4000, 'Mismatch')`,
            [agencyA.organizationId, agencyA.customerId, agencyA.rental1Id, agencyA.lineItem2Id],
          ),
        /belongs to a different rental contract/i,
      )
    })
  })

  it('auto-links rental_id from same-org line item and sets only rental_line_item_id null on delete', async () => {
    const [liTemp] = await db.sql<{ id: string }>(
      `insert into public.rental_line_items
         (organization_id, rental_id, kind, description, quantity, unit_amount_minor, amount_minor)
       values ($1, $2, 'other', 'Temp fee', 1, 1200, 1200) returning id`,
      [agencyA.organizationId, agencyA.rental1Id],
    )

    const [inv] = await db.asUser(agencyA.managerId, (session) =>
      session.sql<{ id: string; rental_id: string | null; rental_line_item_id: string | null }>(
        `insert into public.invoices
           (organization_id, customer_id, rental_line_item_id, invoice_number, currency, issued_on,
            subtotal_minor, tax_rate_bps, tax_minor, total_minor, line_summary)
         values ($1, $2, $3, 'INV-AUTO-1', 'EUR', '2030-01-05', 1200, 0, 0, 1200, 'Auto link')
         returning id, rental_id, rental_line_item_id`,
        [agencyA.organizationId, agencyA.customerId, liTemp!.id],
      ),
    )

    expect(inv?.rental_id).toBe(agencyA.rental1Id)
    expect(inv?.rental_line_item_id).toBe(liTemp!.id)

    await db.sql(`delete from public.rental_line_items where id = $1`, [liTemp!.id])

    const [afterDelete] = await db.sql<{
      organization_id: string
      rental_line_item_id: string | null
    }>(`select organization_id, rental_line_item_id from public.invoices where id = $1`, [inv!.id])
    expect(afterDelete?.organization_id).toBe(agencyA.organizationId)
    expect(afterDelete?.rental_line_item_id).toBeNull()
  })
})

describe('derived settlement INSERT guards and voided immutability', () => {
  it('forces rentals.amount_paid_minor and deposit_held_minor to 0 on authenticated INSERT', async () => {
    const [inserted] = await db.asUser(agencyA.staffId, (session) =>
      session.sql<{
        id: string
        amount_paid_minor: number
        deposit_held_minor: number
        payment_status: string
      }>(
        `insert into public.rentals
           (organization_id, vehicle_id, customer_id, starts_at, ends_at, currency, daily_rate_minor,
            total_minor, amount_paid_minor, deposit_minor, deposit_held_minor, status)
         values ($1, $2, $3, '2030-03-01T09:00:00Z', '2030-03-03T09:00:00Z', 'EUR', 10000,
                 20000, 20000, 5000, 5000, 'draft')
         returning id, amount_paid_minor, deposit_held_minor, payment_status`,
        [agencyA.organizationId, agencyA.vehicleId, agencyA.customerId],
      ),
    )

    expect(Number(inserted?.amount_paid_minor)).toBe(0)
    expect(Number(inserted?.deposit_held_minor)).toBe(0)
    expect(inserted?.payment_status).toBe('unpaid')
  })

  it('forces ap_bills derived fields on INSERT, blocks direct status forging, and freezes voided bills', async () => {
    const [bill] = await db.asUser(agencyA.managerId, (session) =>
      session.sql<{
        id: string
        amount_paid_minor: number
        status: string
        voided_at: string | null
      }>(
        `insert into public.ap_bills
           (organization_id, payee_name, description, currency, issued_on, due_on, total_minor,
            amount_paid_minor, status, voided_at, void_reason)
         values ($1, 'Brake Shop', 'Pad replacement', 'EUR', '2030-01-05', '2030-01-20', 10000,
                 10000, 'paid', now(), 'forged')
         returning id, amount_paid_minor, status, voided_at`,
        [agencyA.organizationId],
      ),
    )

    expect(Number(bill?.amount_paid_minor)).toBe(0)
    expect(bill?.status).toBe('unpaid')
    expect(bill?.voided_at).toBeNull()

    // Direct status forging on open bill UPDATE stays unpaid.
    const [forgedUpdate] = await db.asUser(agencyA.managerId, (session) =>
      session.sql<{ status: string }>(
        `update public.ap_bills set status = 'paid' where id = $1 returning status`,
        [bill!.id],
      ),
    )
    expect(forgedUpdate?.status).toBe('unpaid')

    // Legitimate voiding freezes the bill and blocks subsequent edits or payments.
    await db.asUser(agencyA.managerId, (session) =>
      session.sql(
        `update public.ap_bills set status = 'voided', void_reason = 'Duplicate' where id = $1`,
        [bill!.id],
      ),
    )

    await db.asUser(agencyA.managerId, async (session) => {
      await session.expectRejection(
        () => session.sql(`update public.ap_bills set total_minor = 500 where id = $1`, [bill!.id]),
        /voided payable bill cannot be changed/i,
      )
      await session.expectRejection(
        () => session.sql(`update public.ap_bills set status = 'unpaid' where id = $1`, [bill!.id]),
        /voided payable bill cannot be changed/i,
      )
      await session.expectRejection(
        () =>
          session.sql(
            `insert into public.ap_bill_payments
               (organization_id, bill_id, amount_minor, currency, paid_on, method)
             values ($1, $2, 1000, 'EUR', '2030-01-06', 'bank_transfer')`,
            [agencyA.organizationId, bill!.id],
          ),
        /voided (payable )?bill/i,
      )
    })

    // Deleting an actor account (ON DELETE SET NULL on created_by) still works cleanly on voided bills.
    const disposable = await signUp(db, {
      email: 'void-actor@sec-audit.test',
      fullName: 'Void Actor',
    })
    await db.sql(`update public.ap_bills set created_by = $1 where id = $2`, [
      disposable.userId,
      bill!.id,
    ])
    await db.sql(`delete from auth.users where id = $1`, [disposable.userId])
    const [afterActorDelete] = await db.sql<{ created_by: string | null }>(
      `select created_by from public.ap_bills where id = $1`,
      [bill!.id],
    )
    expect(afterActorDelete?.created_by).toBeNull()
  })

  it('rejects inconsistent invoice totals and locks voided invoices', async () => {
    await db.asUser(agencyA.managerId, async (session) => {
      await session.expectRejection(
        () =>
          session.sql(
            `insert into public.invoices
               (organization_id, customer_id, invoice_number, currency, issued_on,
                subtotal_minor, tax_rate_bps, tax_minor, total_minor, line_summary)
             values ($1, $2, 'INV-BAD-MATH', 'EUR', '2030-01-05', 10000, 1800, 1800, 10000, 'Tampered')`,
            [agencyA.organizationId, agencyA.customerId],
          ),
        /total must equal subtotal plus tax/i,
      )
    })

    const [inv] = await db.asUser(agencyA.managerId, (session) =>
      session.sql<{ id: string }>(
        `insert into public.invoices
           (organization_id, customer_id, invoice_number, currency, issued_on,
            subtotal_minor, tax_rate_bps, tax_minor, total_minor, line_summary, status)
         values ($1, $2, 'INV-VOID-LOCK', 'EUR', '2030-01-05', 10000, 0, 0, 10000, 'Void check', 'voided')
         returning id`,
        [agencyA.organizationId, agencyA.customerId],
      ),
    )

    await db.asUser(agencyA.managerId, async (session) => {
      await session.expectRejection(
        () => session.sql(`update public.invoices set status = 'paid' where id = $1`, [inv!.id]),
        /voided invoice cannot be changed/i,
      )
    })
  })
})

describe('demo request flood and duplicate throttling', () => {
  it('allows initial anonymous inquiry and throttles immediate repeat for the same email', async () => {
    await db.asAnon((session) =>
      session.sql(`select public.submit_demo_request($1, $2, $3, $4, $5, $6)`, [
        'Jane Fleet',
        'jane@fleetops.test',
        '+15550101',
        'FleetOps LLC',
        '10-25',
        'Need demo',
      ]),
    )

    await db.asAnon((session) =>
      session.expectRejection(
        () =>
          session.sql(`select public.submit_demo_request($1, $2, $3, $4, $5, $6)`, [
            'Jane Fleet',
            'JANE@fleetops.test',
            '+15550101',
            'FleetOps LLC',
            '10-25',
            'Spam',
          ]),
        /already received/i,
      ),
    )
  })
})
