import { describe, expect, it } from 'vitest'

import {
  isTreasuryAccount,
  summarizeFinancialStatements,
  summarizeTrialBalance,
} from './accounting-utils'

describe('platform accounting utils', () => {
  it('identifies treasury accounts (cash, bank, gateway, partner_wallet)', () => {
    expect(isTreasuryAccount({ sub_type: 'cash' })).toBe(true)
    expect(isTreasuryAccount({ sub_type: 'bank' })).toBe(true)
    expect(isTreasuryAccount({ sub_type: 'gateway' })).toBe(true)
    expect(isTreasuryAccount({ sub_type: 'partner_wallet' })).toBe(true)
    expect(isTreasuryAccount({ sub_type: 'operating_expense' })).toBe(false)
    expect(isTreasuryAccount({ sub_type: 'capital' })).toBe(false)
  })

  it('summarizes P&L and Balance Sheet and verifies Assets = Liabilities + Equity', () => {
    const { pnl, balanceSheet } = summarizeFinancialStatements(
      [
        {
          section: 'pnl',
          account_id: 'a-rev',
          code: '4010',
          name: 'Subscription Revenue',
          account_type: 'income',
          sub_type: 'subscription_revenue',
          currency: 'INR',
          amount_minor: 500_000,
        },
        {
          section: 'pnl',
          account_id: 'a-ref',
          code: '4090',
          name: 'Subscription Refunds',
          account_type: 'income',
          sub_type: 'sales_refund',
          currency: 'INR',
          amount_minor: -100_000,
        },
        {
          section: 'pnl',
          account_id: 'a-exp',
          code: '5010',
          name: 'Cloud & Hosting',
          account_type: 'expense',
          sub_type: 'operating_expense',
          currency: 'INR',
          amount_minor: 150_000,
        },
        {
          section: 'balance_sheet',
          account_id: 'a-bank',
          code: '1020',
          name: 'Company Bank Account',
          account_type: 'asset',
          sub_type: 'bank',
          currency: 'INR',
          amount_minor: 1_200_000,
        },
        {
          section: 'balance_sheet',
          account_id: 'a-cash',
          code: '1010',
          name: 'Cash in Hand',
          account_type: 'asset',
          sub_type: 'cash',
          currency: 'INR',
          amount_minor: 100_000,
        },
        {
          section: 'balance_sheet',
          account_id: 'a-tax',
          code: '2110',
          name: 'Output Tax Payable',
          account_type: 'liability',
          sub_type: 'tax_payable',
          currency: 'INR',
          amount_minor: 50_000,
        },
        {
          section: 'balance_sheet',
          account_id: 'a-cap',
          code: '3010',
          name: 'Partners Capital',
          account_type: 'equity',
          sub_type: 'capital',
          currency: 'INR',
          amount_minor: 1_000_000,
        },
        {
          section: 'balance_sheet',
          account_id: null,
          code: '3990',
          name: 'Retained Earnings',
          account_type: 'equity',
          sub_type: 'retained_earnings',
          currency: 'INR',
          amount_minor: 250_000,
        },
      ],
      'INR',
    )

    expect(pnl.grossIncomeMinor).toBe(500_000)
    expect(pnl.totalRefundsMinor).toBe(100_000)
    expect(pnl.netRevenueMinor).toBe(400_000)
    expect(pnl.totalExpensesMinor).toBe(150_000)
    expect(pnl.netProfitMinor).toBe(250_000)

    expect(balanceSheet.totalAssetsMinor).toBe(1_300_000)
    expect(balanceSheet.totalLiabilitiesMinor).toBe(50_000)
    expect(balanceSheet.totalEquityMinor).toBe(1_250_000)
    expect(balanceSheet.liabilitiesPlusEquityMinor).toBe(1_300_000)
    expect(balanceSheet.isBalanced).toBe(true)
  })

  it('summarizes Trial Balance totals and flags balance match', () => {
    const tb = summarizeTrialBalance(
      [
        {
          account_id: '1',
          code: '1020',
          name: 'Company Bank',
          account_type: 'asset',
          sub_type: 'bank',
          normal_balance: 'debit',
          currency: 'OMR',
          period_debit_minor: 500_000,
          period_credit_minor: 120_000,
          closing_debit_minor: 380_000,
          closing_credit_minor: 0,
        },
        {
          account_id: '2',
          code: '3010',
          name: 'Capital',
          account_type: 'equity',
          sub_type: 'capital',
          normal_balance: 'credit',
          currency: 'OMR',
          period_debit_minor: 0,
          period_credit_minor: 500_000,
          closing_debit_minor: 0,
          closing_credit_minor: 500_000,
        },
        {
          account_id: '3',
          code: '5010',
          name: 'Hosting',
          account_type: 'expense',
          sub_type: 'operating_expense',
          normal_balance: 'debit',
          currency: 'OMR',
          period_debit_minor: 120_000,
          period_credit_minor: 0,
          closing_debit_minor: 120_000,
          closing_credit_minor: 0,
        },
      ],
      'OMR',
    )

    expect(tb.periodDebitMinor).toBe(620_000)
    expect(tb.periodCreditMinor).toBe(620_000)
    expect(tb.closingDebitMinor).toBe(500_000)
    expect(tb.closingCreditMinor).toBe(500_000)
    expect(tb.isBalanced).toBe(true)
  })
})
