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

describe('email verification method setting & storage path hardening', () => {
  it('supports switching verification method between otp and link and rejects traversal storage paths', async () => {
    const admin = await signUp(db, { email: 'admin@verify-mode.test', fullName: 'Platform Admin' })
    await db.asServiceRole(admin.userId, (session) =>
      session.sql(`select public.platform_service_grant_operator($1)`, [admin.userId]),
    )

    // Default policy uses otp.
    const [initialPolicy] = await db.sql<{
      require_email_verification: boolean
      email_verification_method: string
    }>(`select * from public.auth_signup_policy()`)
    expect(initialPolicy?.require_email_verification).toBe(true)
    expect(initialPolicy?.email_verification_method).toBe('otp')

    // Admin switches to link.
    await db.asUser(admin.userId, (session) =>
      session.sql(
        `select public.platform_update_settings('Ztrack Cloud', 'support@ztrack.test', true, 'link')`,
      ),
    )

    const [updatedPolicy] = await db.sql<{
      require_email_verification: boolean
      email_verification_method: string
    }>(`select * from public.auth_signup_policy()`)
    expect(updatedPolicy?.email_verification_method).toBe('link')

    // Invalid method is rejected cleanly.
    await expect(
      db.asUser(admin.userId, (session) =>
        session.sql(
          `select public.platform_update_settings('Ztrack Cloud', 'support@ztrack.test', true, 'magic')`,
        ),
      ),
    ).rejects.toThrow(/OTP code or verification link/i)

    // Storage path helper extracts valid org UUIDs and rejects traversal/malformed paths.
    const sampleOrg = '11111111-1111-4111-8111-111111111111'
    const [validRes] = await db.sql<{ org_id: string | null }>(
      `select app.organization_id_from_storage_path($1) as org_id`,
      [`${sampleOrg}/doc.pdf`],
    )
    expect(validRes?.org_id).toBe(sampleOrg)

    for (const badPath of [
      `${sampleOrg}/../other/doc.pdf`,
      `/${sampleOrg}/doc.pdf`,
      `${sampleOrg}//doc.pdf`,
      `${sampleOrg}\\doc.pdf`,
      '',
    ]) {
      const [badRes] = await db.sql<{ org_id: string | null }>(
        `select app.organization_id_from_storage_path($1) as org_id`,
        [badPath],
      )
      expect(badRes?.org_id).toBeNull()
    }
  })
})
