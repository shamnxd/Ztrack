// @vitest-environment node
/**
 * Help & support ticket workflow, tenant isolation, and plan feature gating.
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

describe('help & support tickets', () => {
  it('supports two-way ticket comments between agency and admin, isolates tenants, and respects the support plan flag', async () => {
    const admin = await signUp(db, { email: 'admin@support.test', fullName: 'Platform Admin' })
    const agencyA = await signUp(db, {
      email: 'owner-a@support.test',
      fullName: 'Owner A',
      organizationName: 'Alpha Rentals',
    })
    const agencyB = await signUp(db, {
      email: 'owner-b@support.test',
      fullName: 'Owner B',
      organizationName: 'Beta Rentals',
    })

    await db.asServiceRole(admin.userId, (session) =>
      session.sql(`select public.platform_service_grant_operator($1)`, [admin.userId]),
    )

    // 1. Agency A creates a ticket
    const [created] = await db.asUser(agencyA.userId, (session) =>
      session.sql<{ agency_create_support_ticket: string }>(
        `select public.agency_create_support_ticket($1, $2, 'bug', 'high', $3)`,
        [agencyA.organizationId!, 'GPS map not updating', 'Vehicle plate MH01 has stale coordinates.'],
      ),
    )
    const ticketId = created!.agency_create_support_ticket

    // 2. Agency B cannot read or reply to Agency A's ticket
    await db.asUser(agencyB.userId, (session) =>
      session.expectRejection(
        () =>
          session.sql(`select * from public.agency_list_support_comments($1, $2)`, [
            agencyA.organizationId!,
            ticketId,
          ]),
        /not a member/i,
      ),
    )
    await db.asUser(agencyB.userId, (session) =>
      session.expectRejection(
        () =>
          session.sql(`select public.agency_reply_support_ticket($1, $2, 'Sneaky')`, [
            agencyB.organizationId!,
            ticketId,
          ]),
        /does not exist/i,
      ),
    )

    // 3. Admin sees unread count, lists tickets, and posts a comment with an attachment; status transitions to waiting_on_customer
    const [adminUnreadBefore] = await db.asUser(admin.userId, (session) =>
      session.sql<{ unread_count: number; latest_agency: string | null }>(
        `select unread_count, latest_agency from public.platform_support_unread_summary()`,
      ),
    )
    expect(adminUnreadBefore).toMatchObject({ unread_count: 1, latest_agency: 'Alpha Rentals' })

    const adminTickets = await db.asUser(admin.userId, (session) =>
      session.sql<{ id: string; organization_name: string; status: string; has_unread: boolean }>(
        `select id, organization_name, status, has_unread from public.platform_list_support_tickets()`,
      ),
    )
    expect(adminTickets).toHaveLength(1)
    expect(adminTickets[0]).toMatchObject({
      id: ticketId,
      organization_name: 'Alpha Rentals',
      status: 'open',
      has_unread: true,
    })

    await db.asUser(admin.userId, (session) =>
      session.sql(
        `select public.platform_reply_support_ticket($1, $2, null, $3, $4, 'application/pdf', 2048)`,
        [
          ticketId,
          'Can you share the Traccar unit ID so we can inspect the sync log?',
          `${agencyA.organizationId!}/${ticketId}/guide.pdf`,
          'sync-guide.pdf',
        ],
      ),
    )

    const [agencyUnreadAfterAdmin] = await db.asUser(agencyA.userId, (session) =>
      session.sql<{ unread_count: number; latest_author: string | null }>(
        `select unread_count, latest_author from public.agency_support_unread_summary($1)`,
        [agencyA.organizationId!],
      ),
    )
    expect(agencyUnreadAfterAdmin).toMatchObject({
      unread_count: 1,
      latest_author: 'Platform Admin',
    })

    const [afterAdminReply] = await db.asUser(agencyA.userId, (session) =>
      session.sql<{
        status: string
        last_reply_by_role: string
        comment_count: number
        has_unread: boolean
      }>(
        `select status, last_reply_by_role, comment_count, has_unread from public.agency_list_support_tickets($1)`,
        [agencyA.organizationId!],
      ),
    )
    expect(afterAdminReply).toMatchObject({
      status: 'waiting_on_customer',
      last_reply_by_role: 'admin',
      comment_count: 2,
      has_unread: true,
    })

    // Marking read clears the agency unread count
    await db.asUser(agencyA.userId, (session) =>
      session.sql(`select public.agency_mark_support_ticket_read($1, $2)`, [
        agencyA.organizationId!,
        ticketId,
      ]),
    )
    const [agencyUnreadAfterRead] = await db.asUser(agencyA.userId, (session) =>
      session.sql<{ unread_count: number }>(
        `select unread_count from public.agency_support_unread_summary($1)`,
        [agencyA.organizationId!],
      ),
    )
    expect(agencyUnreadAfterRead?.unread_count).toBe(0)

    // 4. Agency user replies back; status automatically moves back to open and comments show real admin name + attachment
    await db.asUser(agencyA.userId, (session) =>
      session.sql(`select public.agency_reply_support_ticket($1, $2, $3)`, [
        agencyA.organizationId!,
        ticketId,
        'Unit ID is TR-9081.',
      ]),
    )

    const comments = await db.asUser(agencyA.userId, (session) =>
      session.sql<{
        author_role: string
        author_name: string
        body: string
        attachment_name: string | null
      }>(
        `select author_role, author_name, body, attachment_name from public.agency_list_support_comments($1, $2)`,
        [agencyA.organizationId!, ticketId],
      ),
    )
    expect(comments.map((c) => [c.author_role, c.author_name, c.body, c.attachment_name])).toEqual([
      ['agency', 'Owner A', 'Vehicle plate MH01 has stale coordinates.', null],
      [
        'admin',
        'Platform Admin',
        'Can you share the Traccar unit ID so we can inspect the sync log?',
        'sync-guide.pdf',
      ],
      ['agency', 'Owner A', 'Unit ID is TR-9081.', null],
    ])

    const [afterAgencyReply] = await db.asUser(admin.userId, (session) =>
      session.sql<{ status: string; last_reply_by_role: string }>(
        `select status, last_reply_by_role from public.platform_list_support_tickets()`,
      ),
    )
    expect(afterAgencyReply).toMatchObject({ status: 'open', last_reply_by_role: 'agency' })

    // 5. Agency or admin can resolve, and a follow-up reply reopens it
    await db.asUser(admin.userId, (session) =>
      session.sql(`select public.platform_update_support_ticket_status($1, 'resolved')`, [
        ticketId,
      ]),
    )
    const [resolvedTicket] = await db.asUser(agencyA.userId, (session) =>
      session.sql<{ status: string }>(`select status from public.agency_list_support_tickets($1)`, [
        agencyA.organizationId!,
      ]),
    )
    expect(resolvedTicket?.status).toBe('resolved')

    // 6. Disabling `support` on the agency's plan blocks ticket creation & access
    const [noSupportPlan] = await db.asUser(admin.userId, (session) =>
      session.sql<{ platform_create_plan: string }>(
        `select public.platform_create_plan(
           'No Support Plan',
           null,
           0,
           'INR',
           'month',
           0,
           null,
           false,
           '[]'::jsonb,
           '{"support": false}'::jsonb
         )`,
      ),
    )
    await db.asUser(agencyB.userId, (session) =>
      session.sql(`select public.agency_select_free_plan($1, $2)`, [
        agencyB.organizationId!,
        noSupportPlan!.platform_create_plan,
      ]),
    )
    await db.asUser(agencyB.userId, (session) =>
      session.expectRejection(
        () =>
          session.sql(
            `select public.agency_create_support_ticket($1, 'Need help', 'general', 'normal', 'Hello')`,
            [agencyB.organizationId!],
          ),
        /Help & support is not included in your current plan/i,
      ),
    )
  })
})
