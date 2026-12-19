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

describe('platform admin finance: partners, expenses, account balances, and refunds', () => {
  it('blocks non-admins and tracks partner spending, balances, transfers, manual collections, and subscription refunds', async () => {
    const admin = await signUp(db, { email: 'admin@finance.test', fullName: 'Founder One' })
    const agency = await signUp(db, {
      email: 'agency@finance.test',
      fullName: 'Agency Owner',
      organizationName: 'Horizon Rent A Car',
      currency: 'INR',
    })

    await db.asServiceRole(admin.userId, (session) =>
      session.sql(`select public.platform_service_grant_operator($1)`, [admin.userId]),
    )

    // Agency user is rejected from platform finance RPCs.
    await expect(
      db.asUser(agency.userId, (session) =>
        session.sql(`select * from public.platform_finance_summary()`),
      ),
    ).rejects.toThrow(/admin/i)
    await expect(
      db.asUser(agency.userId, (session) =>
        session.sql(`select public.platform_finance_upsert_partner(null, 'Intruder')`),
      ),
    ).rejects.toThrow(/admin/i)

    // Add two partners.
    const [p1] = await db.asUser(admin.userId, (session) =>
      session.sql<{ id: string }>(
        `select public.platform_finance_upsert_partner(null, 'Shamnad', 'Co-founder', null, 'HDFC', true) as id`,
      ),
    )
    const [p2] = await db.asUser(admin.userId, (session) =>
      session.sql<{ id: string }>(
        `select public.platform_finance_upsert_partner(null, 'Partner Two', 'Co-founder', null, 'ICICI', true) as id`,
      ),
    )
    const partner1 = p1!.id
    const partner2 = p2!.id

    // Partner 1 deposits ₹20,000.00 (2000000 paise) and spends ₹4,500.00 (450000 paise).
    // Partner 2 spends ₹1,500.00 (150000 paise) out-of-pocket without deposit.
    // Partner 1 transfers ₹2,000.00 (200000 paise) to Partner 2.
    await db.asUser(admin.userId, async (session) => {
      await session.sql(
        `select public.platform_finance_create_entry('deposit', $1, null, 2000000, 'INR', null, 'Initial capital', 'TXN-1', '2026-12-01')`,
        [partner1],
      )
      await session.sql(
        `select public.platform_finance_create_entry('expense', $1, null, 450000, 'INR', 'hosting_cloud', 'Cloud & Supabase', 'INV-10', '2026-12-05')`,
        [partner1],
      )
      await session.sql(
        `select public.platform_finance_create_entry('expense', $1, null, 150000, 'INR', 'domains_tools', 'Domain renewal', 'INV-11', '2026-12-06')`,
        [partner2],
      )
      await session.sql(
        `select public.platform_finance_create_entry('transfer', $1, $2, 200000, 'INR', null, 'Settle domain share', 'UPI-22', '2026-12-07')`,
        [partner1, partner2],
      )
    })

    // Record a manual subscription payment of ₹3,000.00 (300000) credited into Partner 2's account.
    const [paidRow] = await db.asUser(admin.userId, (session) =>
      session.sql<{ id: string }>(
        `select public.platform_finance_record_payment($1, null, 300000, 'INR', now(), $2, 'UTR-998', 'Direct bank transfer') as id`,
        [agency.organizationId, partner2],
      ),
    )

    // Refund ₹1,000.00 (100000) of that subscription out of Partner 2's account (partial refund).
    await db.asUser(admin.userId, (session) =>
      session.sql(
        `select public.platform_finance_refund_payment($1, 100000, 'Partial promo adjustment', $2, false)`,
        [paidRow!.id, partner2],
      ),
    )

    const partners = await db.asUser(admin.userId, (session) =>
      session.sql<{
        id: string
        name: string
        balances: Array<{
          currency: string
          deposited_minor: number
          collections_minor: number
          transfers_in_minor: number
          spent_minor: number
          refunded_by_partner_minor: number
          transfers_out_minor: number
          balance_minor: number
        }>
      }>(`select id, name, balances from public.platform_finance_list_partners()`),
    )

    const b1 = partners.find((row) => row.id === partner1)?.balances[0]
    const b2 = partners.find((row) => row.id === partner2)?.balances[0]

    // Partner 1: +20,000 - 4,500 spent - 2,000 transfer out = 13,500 (1,350,000)
    expect(b1?.spent_minor).toBe(450000)
    expect(b1?.balance_minor).toBe(1350000)

    // Partner 2: +2,000 transfer in + 3,000 collection - 1,500 spent - 1,000 refund = 2,500 (250,000)
    expect(b2?.spent_minor).toBe(150000)
    expect(b2?.collections_minor).toBe(300000)
    expect(b2?.refunded_by_partner_minor).toBe(100000)
    expect(b2?.balance_minor).toBe(250000)

    // Overall summary: collected 3,000 - refunded 1,000 = 2,000 net revenue; expenses 6,000; net -4,000; combined partner balances 16,000 (1,600,000).
    const [summary] = await db.asUser(admin.userId, (session) =>
      session.sql<{
        currency: string
        collected_total_minor: string
        refunded_total_minor: string
        net_revenue_minor: string
        total_expenses_minor: string
        net_profit_minor: string
        combined_partner_balance_minor: string
      }>(`select * from public.platform_finance_summary()`),
    )
    expect(summary?.currency).toBe('INR')
    expect(Number(summary?.collected_total_minor)).toBe(300000)
    expect(Number(summary?.refunded_total_minor)).toBe(100000)
    expect(Number(summary?.net_revenue_minor)).toBe(200000)
    expect(Number(summary?.total_expenses_minor)).toBe(600000)
    expect(Number(summary?.net_profit_minor)).toBe(-400000)
    expect(Number(summary?.combined_partner_balance_minor)).toBe(1600000)

    // Deleting a partner with transactions is blocked safely.
    await expect(
      db.asUser(admin.userId, (session) =>
        session.sql(`select public.platform_finance_delete_partner($1)`, [partner1]),
      ),
    ).rejects.toThrow(/inactive instead/i)

    // Verify seeded Cash (1010) and Company Bank (1020), transfer Bank -> Cash,
    // record a company bank expense with GST input split, and check CA Trial Balance & Balance Sheet.
    const accounts = await db.asUser(admin.userId, (session) =>
      session.sql<{ id: string; code: string; sub_type: string }>(
        `select id, code, sub_type from public.platform_finance_list_accounts(true)`,
      ),
    )
    const cashAcct = accounts.find((a) => a.code === '1010')!
    const bankAcct = accounts.find((a) => a.code === '1020')!
    expect(cashAcct.sub_type).toBe('cash')
    expect(bankAcct.sub_type).toBe('bank')

    await db.asUser(admin.userId, async (session) => {
      // Partner 1 adds 500,000 (₹5,000) directly into Company Bank
      await session.sql(
        `select public.platform_finance_create_entry('deposit', $1, null, 500000, 'INR', null, 'Bank capital', 'BANK-CAP', '2026-12-08', $2, null, null, 0, null)`,
        [partner1, bankAcct.id],
      )
      // Transfer 150,000 (₹1,500) from Company Bank to Petty Cash
      await session.sql(
        `select public.platform_finance_create_entry('transfer', null, null, 150000, 'INR', null, 'ATM cash withdrawal', 'ATM-1', '2026-12-09', $1, $2, null, 0, null)`,
        [bankAcct.id, cashAcct.id],
      )
      // Expense 118,000 (₹1,180 incl ₹180 GST) paid from Company Bank by Partner 2
      await session.sql(
        `select public.platform_finance_create_entry('expense', $1, null, 118000, 'INR', 'taxes_legal', 'CA Retainer', 'CA-01', '2026-12-10', $2, null, null, 18000, 'GST 18%')`,
        [partner2, bankAcct.id],
      )
    })

    // Unbalanced manual journal must be rejected.
    await expect(
      db.asUser(admin.userId, (session) =>
        session.sql(
          `select public.platform_finance_create_journal('2026-12-10', 'INR', 'Bad JV', null, $1::jsonb)`,
          [
            JSON.stringify([
              { account_id: bankAcct.id, debit_minor: 10000, credit_minor: 0 },
              { account_id: cashAcct.id, debit_minor: 0, credit_minor: 5000 },
            ]),
          ],
        ),
      ),
    ).rejects.toThrow(/equal total credits/i)

    // Trial Balance debits and credits must match identically.
    const tbRows = await db.asUser(admin.userId, (session) =>
      session.sql<{
        code: string
        closing_debit_minor: string
        closing_credit_minor: string
      }>(
        `select code, closing_debit_minor, closing_credit_minor from public.platform_finance_trial_balance(null, null, 'INR')`,
      ),
    )
    const sumClosingDr = tbRows.reduce((s, r) => s + Number(r.closing_debit_minor), 0)
    const sumClosingCr = tbRows.reduce((s, r) => s + Number(r.closing_credit_minor), 0)
    expect(sumClosingDr).toBeGreaterThan(0)
    expect(sumClosingDr).toBe(sumClosingCr)

    // Balance Sheet Assets == Liabilities + Equity.
    const bsRows = await db.asUser(admin.userId, (session) =>
      session.sql<{ section: string; account_type: string; amount_minor: string }>(
        `select section, account_type, amount_minor from public.platform_finance_statements(null, null, 'INR')`,
      ),
    )
    const bsOnly = bsRows.filter((r) => r.section === 'balance_sheet')
    const assets = bsOnly
      .filter((r) => r.account_type === 'asset')
      .reduce((s, r) => s + Number(r.amount_minor), 0)
    const liabEq = bsOnly
      .filter((r) => r.account_type === 'liability' || r.account_type === 'equity')
      .reduce((s, r) => s + Number(r.amount_minor), 0)
    expect(assets).toBeGreaterThan(0)
    expect(assets).toBe(liabEq)

    // AP vendor bill + partial pay, AR invoice + collect, Fixed Asset purchase, Cash Flow, Tax & Lock date.
    const expAcct = accounts.find((a) => a.code === '5010')!
    const incAcct = accounts.find((a) => a.code === '4010')!
    const faAcct = accounts.find((a) => a.code === '1510')!

    const [billRow] = await db.asUser(admin.userId, (session) =>
      session.sql<{ id: string }>(
        `select public.platform_finance_create_bill('AWS Cloud', 'AWS-01', '2026-12-11', '2026-12-25', 'INR', $1, 200000, 36000, 'GST 18%', 'EC2 servers', null, null) as id`,
        [expAcct.id],
      ),
    )
    await db.asUser(admin.userId, (session) =>
      session.sql(
        `select public.platform_finance_pay_bill($1, 100000, $2, '2026-12-12', null, 'UTR-B1', null)`,
        [billRow!.id, bankAcct.id],
      ),
    )

    const [recRow] = await db.asUser(admin.userId, (session) =>
      session.sql<{ id: string }>(
        `select public.platform_finance_create_receivable('Enterprise Fleet Co', $1, 'INV-ENT-1', '2026-12-12', '2026-12-27', 'INR', $2, 400000, 72000, 'GST 18%', 'Annual contract', null) as id`,
        [agency.organizationId, incAcct.id],
      ),
    )
    await db.asUser(admin.userId, (session) =>
      session.sql(
        `select public.platform_finance_collect_receivable($1, 200000, $2, '2026-12-13', null, 'NEFT-R1', null)`,
        [recRow!.id, bankAcct.id],
      ),
    )

    // Capitalize a Fixed Asset (MacBook 1,000,000 minor = ₹10,000).
    await db.asUser(admin.userId, (session) =>
      session.sql(
        `select public.platform_finance_create_entry('asset_purchase', null, null, 1000000, 'INR', null, 'MacBook Air', 'APPL-1', '2026-12-13', $1, null, $2, 0, null)`,
        [bankAcct.id, faAcct.id],
      ),
    )

    const [fullSummary] = await db.asUser(admin.userId, (session) =>
      session.sql<{
        accounts_payable_minor: string
        accounts_receivable_minor: string
        fixed_assets_minor: string
        net_tax_payable_minor: string
        cash_and_bank_balance_minor: string
      }>(`select * from public.platform_finance_summary()`),
    )
    // Open AP: 236,000 - 100,000 = 136,000; Open AR: 472,000 - 200,000 = 272,000; Fixed Asset = 1,000,000
    expect(Number(fullSummary?.accounts_payable_minor)).toBe(136000)
    expect(Number(fullSummary?.accounts_receivable_minor)).toBe(272000)
    expect(Number(fullSummary?.fixed_assets_minor)).toBe(1000000)
    // Output tax 72,000 - Input tax (18,000 + 36,000) = 18,000 net payable
    expect(Number(fullSummary?.net_tax_payable_minor)).toBe(18000)

    const [cashFlow] = await db.asUser(admin.userId, (session) =>
      session.sql<{
        investing_net_minor: string
        closing_cash_minor: string
      }>(`select * from public.platform_finance_cash_flow(null, null, 'INR')`),
    )
    expect(Number(cashFlow?.investing_net_minor)).toBe(-1000000)
    expect(Number(cashFlow?.closing_cash_minor)).toBe(
      Number(fullSummary?.cash_and_bank_balance_minor),
    )

    // Books lock date blocks backdated postings.
    await db.asUser(admin.userId, (session) =>
      session.sql(`select public.platform_finance_set_lock_date('2026-12-10')`),
    )
    await expect(
      db.asUser(admin.userId, (session) =>
        session.sql(
          `select public.platform_finance_create_entry('expense', $1, null, 5000, 'INR', null, 'Backdated coffee', null, '2026-12-09', $2, null, null, 0, null)`,
          [partner1, cashAcct.id],
        ),
      ),
    ).rejects.toThrow(/locked through/i)

    // Deferred balance constraint trigger must be SECURITY DEFINER so COMMIT-time checks do not fail as `authenticated`.
    const [triggerFn] = await db.asServiceRole(admin.userId, (session) =>
      session.sql<{ prosecdef: boolean }>(
        `select p.prosecdef
           from pg_proc p
           join pg_namespace n on n.oid = p.pronamespace
          where n.nspname = 'app' and p.proname = 'assert_platform_journal_balanced'`,
      ),
    )
    expect(triggerFn?.prosecdef).toBe(true)
  }, 60_000)
})
