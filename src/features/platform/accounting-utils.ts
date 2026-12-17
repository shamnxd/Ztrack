import { buildReportCsv, csvDate, csvMoney, csvText, downloadCsv } from '@/features/reports/csv'
import type {
  PlatformAccountLedgerRow,
  PlatformAccountSubType,
  PlatformAccountType,
  PlatformCashFlowRow,
  PlatformFinanceAccountRow,
  PlatformFinanceJournalRow,
  PlatformStatementRow,
  PlatformTrialBalanceRow,
  PlatformVoucherType,
} from '@/types/database'

export const TREASURY_SUB_TYPES: ReadonlySet<PlatformAccountSubType> = new Set([
  'cash',
  'bank',
  'gateway',
  'partner_wallet',
])

export function isTreasuryAccount(account: Pick<PlatformFinanceAccountRow, 'sub_type'>): boolean {
  return TREASURY_SUB_TYPES.has(account.sub_type)
}

export const ACCOUNT_TYPE_LABELS: Readonly<Record<PlatformAccountType, string>> = {
  asset: 'Asset',
  liability: 'Liability',
  equity: 'Equity',
  income: 'Income',
  expense: 'Expense',
}

export const ACCOUNT_SUB_TYPE_LABELS: Readonly<Record<PlatformAccountSubType, string>> = {
  cash: 'Cash in Hand',
  bank: 'Bank Account',
  gateway: 'Payment Gateway',
  partner_wallet: 'Partner Wallet',
  receivable: 'Accounts Receivable',
  tax_input: 'Tax Input Credit',
  fixed_asset: 'Fixed Asset',
  accumulated_depreciation: 'Accum. Depreciation',
  other_asset: 'Other Asset',
  tax_payable: 'Tax Output Payable',
  payable: 'Accounts Payable',
  other_liability: 'Other Liability',
  capital: 'Partner Capital',
  drawings: 'Partner Drawings',
  subscription_revenue: 'Subscription Revenue',
  other_income: 'Other Income',
  sales_refund: 'Subscription Refunds',
  operating_expense: 'Operating Expense',
  other: 'Other Ledger',
}

export const VOUCHER_TYPE_BADGE: Readonly<
  Record<
    PlatformVoucherType,
    {
      readonly label: string
      readonly tone: 'critical' | 'positive' | 'info' | 'caution' | 'neutral'
    }
  >
> = {
  expense: { label: 'Expense', tone: 'critical' },
  asset_purchase: { label: 'Fixed asset', tone: 'info' },
  income: { label: 'Other income', tone: 'positive' },
  transfer: { label: 'Transfer', tone: 'info' },
  capital: { label: 'Capital in', tone: 'positive' },
  drawing: { label: 'Partner draw', tone: 'caution' },
  subscription_payment: { label: 'Subscription', tone: 'positive' },
  subscription_refund: { label: 'Sub refund', tone: 'critical' },
  vendor_bill: { label: 'Vendor bill', tone: 'caution' },
  vendor_payment: { label: 'Bill paid', tone: 'info' },
  receivable_invoice: { label: 'AR invoice', tone: 'positive' },
  receivable_payment: { label: 'AR collected', tone: 'positive' },
  journal: { label: 'Journal (JV)', tone: 'neutral' },
}

export function formatAccountLabel(
  account: Pick<PlatformFinanceAccountRow, 'code' | 'name' | 'sub_type'>,
): string {
  return `${account.code} · ${account.name}`
}

export function resolveAccountBalance(
  account: Pick<PlatformFinanceAccountRow, 'balances'>,
  currency: string,
): number {
  return account.balances.find((b) => b.currency === currency)?.balance_minor ?? 0
}

export interface PnlSummary {
  readonly incomeRows: readonly PlatformStatementRow[]
  readonly refundRows: readonly PlatformStatementRow[]
  readonly expenseRows: readonly PlatformStatementRow[]
  readonly grossIncomeMinor: number
  readonly totalRefundsMinor: number
  readonly netRevenueMinor: number
  readonly totalExpensesMinor: number
  readonly netProfitMinor: number
}

export interface BalanceSheetSummary {
  readonly assetRows: readonly PlatformStatementRow[]
  readonly liabilityRows: readonly PlatformStatementRow[]
  readonly equityRows: readonly PlatformStatementRow[]
  readonly totalAssetsMinor: number
  readonly totalLiabilitiesMinor: number
  readonly totalEquityMinor: number
  readonly liabilitiesPlusEquityMinor: number
  readonly isBalanced: boolean
}

export interface TrialBalanceTotals {
  readonly rows: readonly PlatformTrialBalanceRow[]
  readonly periodDebitMinor: number
  readonly periodCreditMinor: number
  readonly closingDebitMinor: number
  readonly closingCreditMinor: number
  readonly isBalanced: boolean
}

/**
 * Splits `platform_finance_statements` rows for a chosen currency into
 * structured P&L and Balance Sheet summaries with equation checks.
 */
export function summarizeFinancialStatements(
  rows: readonly PlatformStatementRow[],
  currency: string,
): { readonly pnl: PnlSummary; readonly balanceSheet: BalanceSheetSummary } {
  const scoped = rows.filter((row) => row.currency === currency)
  const pnlRows = scoped.filter((row) => row.section === 'pnl')
  const bsRows = scoped.filter((row) => row.section === 'balance_sheet')

  const incomeRows = pnlRows.filter(
    (row) => row.account_type === 'income' && row.sub_type !== 'sales_refund',
  )
  const refundRows = pnlRows.filter(
    (row) => row.account_type === 'income' && row.sub_type === 'sales_refund',
  )
  const expenseRows = pnlRows.filter((row) => row.account_type === 'expense')

  const grossIncomeMinor = incomeRows.reduce((acc, row) => acc + row.amount_minor, 0)
  // Sales refund carries a debit normal balance so its credit-minus-debit amount is negative.
  const totalRefundsMinor = refundRows.reduce((acc, row) => acc + Math.abs(row.amount_minor), 0)
  const netRevenueMinor = grossIncomeMinor - totalRefundsMinor
  const totalExpensesMinor = expenseRows.reduce((acc, row) => acc + row.amount_minor, 0)
  const netProfitMinor = netRevenueMinor - totalExpensesMinor

  const assetRows = bsRows.filter((row) => row.account_type === 'asset')
  const liabilityRows = bsRows.filter((row) => row.account_type === 'liability')
  const equityRows = bsRows.filter((row) => row.account_type === 'equity')

  const totalAssetsMinor = assetRows.reduce((acc, row) => acc + row.amount_minor, 0)
  const totalLiabilitiesMinor = liabilityRows.reduce((acc, row) => acc + row.amount_minor, 0)
  const totalEquityMinor = equityRows.reduce((acc, row) => acc + row.amount_minor, 0)
  const liabilitiesPlusEquityMinor = totalLiabilitiesMinor + totalEquityMinor

  return {
    pnl: {
      incomeRows,
      refundRows,
      expenseRows,
      grossIncomeMinor,
      totalRefundsMinor,
      netRevenueMinor,
      totalExpensesMinor,
      netProfitMinor,
    },
    balanceSheet: {
      assetRows,
      liabilityRows,
      equityRows,
      totalAssetsMinor,
      totalLiabilitiesMinor,
      totalEquityMinor,
      liabilitiesPlusEquityMinor,
      isBalanced: totalAssetsMinor === liabilitiesPlusEquityMinor,
    },
  }
}

export function summarizeTrialBalance(
  rows: readonly PlatformTrialBalanceRow[],
  currency: string,
): TrialBalanceTotals {
  const scoped = rows.filter((row) => row.currency === currency)
  const periodDebitMinor = scoped.reduce((acc, row) => acc + row.period_debit_minor, 0)
  const periodCreditMinor = scoped.reduce((acc, row) => acc + row.period_credit_minor, 0)
  const closingDebitMinor = scoped.reduce((acc, row) => acc + row.closing_debit_minor, 0)
  const closingCreditMinor = scoped.reduce((acc, row) => acc + row.closing_credit_minor, 0)
  return {
    rows: scoped,
    periodDebitMinor,
    periodCreditMinor,
    closingDebitMinor,
    closingCreditMinor,
    isBalanced: periodDebitMinor === periodCreditMinor && closingDebitMinor === closingCreditMinor,
  }
}

function buildAdminCsvContext(reportName: string, from: string, to: string, currency: string) {
  return {
    agencyName: 'Platform Admin Accounting',
    reportName,
    periodLabel: from && to ? `${from} to ${to}` : to ? `As of ${to}` : 'All dates',
    from: from || '2000-01-01',
    to: to || new Date().toISOString().slice(0, 10),
    currency,
    generatedAt: new Date().toISOString(),
  }
}

export function exportJournalsCsv(
  journals: readonly PlatformFinanceJournalRow[],
  currency: string,
  from: string,
  to: string,
): void {
  const rows: string[][] = []
  for (const j of journals) {
    for (const line of j.lines) {
      rows.push([
        csvDate(j.entry_date),
        csvText(j.voucher_no),
        csvText(j.voucher_type),
        csvText(line.account_code),
        csvText(line.account_name),
        csvText(line.partner_name ?? j.partner_name ?? ''),
        csvText(j.reference ?? ''),
        csvText(line.line_memo || j.narration),
        csvText(j.currency),
        line.debit_minor > 0 ? csvMoney(line.debit_minor, j.currency) : '0',
        line.credit_minor > 0 ? csvMoney(line.credit_minor, j.currency) : '0',
      ])
    }
  }
  const csv = buildReportCsv(
    buildAdminCsvContext('Journal Register (Daybook)', from, to, currency),
    [
      'Date',
      'Voucher #',
      'Type',
      'Account Code',
      'Account Name',
      'Partner',
      'Reference',
      'Narration / Memo',
      'Currency',
      'Debit',
      'Credit',
    ],
    rows,
  )
  downloadCsv(`platform-daybook-${currency.toLowerCase()}.csv`, csv)
}

export function exportAccountLedgerCsv(
  account: Pick<PlatformFinanceAccountRow, 'code' | 'name'>,
  ledger: readonly PlatformAccountLedgerRow[],
  currency: string,
  from: string,
  to: string,
): void {
  const rows = ledger.map((row) => [
    csvDate(row.entry_date),
    csvText(row.voucher_no),
    csvText(row.voucher_type),
    csvText(row.counterparty_accounts ?? ''),
    csvText(row.partner_name ?? ''),
    csvText(row.reference ?? ''),
    csvText(row.narration),
    csvText(row.currency),
    row.debit_minor > 0 ? csvMoney(row.debit_minor, row.currency) : '0',
    row.credit_minor > 0 ? csvMoney(row.credit_minor, row.currency) : '0',
    csvMoney(row.running_balance_minor, row.currency),
  ])
  const csv = buildReportCsv(
    buildAdminCsvContext(`Account Ledger (${account.code} - ${account.name})`, from, to, currency),
    [
      'Date',
      'Voucher #',
      'Type',
      'Counterparty Account',
      'Partner',
      'Reference',
      'Narration',
      'Currency',
      'Debit',
      'Credit',
      'Running Balance',
    ],
    rows,
  )
  downloadCsv(`platform-ledger-${account.code.toLowerCase()}-${currency.toLowerCase()}.csv`, csv)
}

export function exportTrialBalanceCsv(
  totals: TrialBalanceTotals,
  currency: string,
  from: string,
  asOf: string,
): void {
  const rows = totals.rows.map((row) => [
    csvText(row.code),
    csvText(row.name),
    csvText(ACCOUNT_TYPE_LABELS[row.account_type]),
    csvText(currency),
    csvMoney(row.period_debit_minor, currency),
    csvMoney(row.period_credit_minor, currency),
    csvMoney(row.closing_debit_minor, currency),
    csvMoney(row.closing_credit_minor, currency),
  ])
  rows.push([
    '',
    'TOTAL',
    '',
    csvText(currency),
    csvMoney(totals.periodDebitMinor, currency),
    csvMoney(totals.periodCreditMinor, currency),
    csvMoney(totals.closingDebitMinor, currency),
    csvMoney(totals.closingCreditMinor, currency),
  ])
  const csv = buildReportCsv(
    buildAdminCsvContext('Trial Balance', from, asOf, currency),
    [
      'Code',
      'Account Name',
      'Type',
      'Currency',
      'Period Debit',
      'Period Credit',
      'Closing Debit',
      'Closing Credit',
    ],
    rows,
  )
  downloadCsv(`platform-trial-balance-${currency.toLowerCase()}.csv`, csv)
}

export function exportStatementsCsv(
  rows: readonly PlatformStatementRow[],
  currency: string,
  from: string,
  asOf: string,
): void {
  const { pnl, balanceSheet } = summarizeFinancialStatements(rows, currency)
  const tableRows: string[][] = [
    ...pnl.incomeRows.map((r) => [
      'Profit & Loss',
      'Income',
      csvText(r.code),
      csvText(r.name),
      csvText(currency),
      csvMoney(r.amount_minor, currency),
    ]),
    ...pnl.refundRows.map((r) => [
      'Profit & Loss',
      'Less: Refunds',
      csvText(r.code),
      csvText(r.name),
      csvText(currency),
      csvMoney(r.amount_minor, currency),
    ]),
    ...pnl.expenseRows.map((r) => [
      'Profit & Loss',
      'Expense',
      csvText(r.code),
      csvText(r.name),
      csvText(currency),
      csvMoney(r.amount_minor, currency),
    ]),
    [
      'Profit & Loss',
      'Summary',
      '',
      'Net Profit / (Loss)',
      csvText(currency),
      csvMoney(pnl.netProfitMinor, currency),
    ],
    ...balanceSheet.assetRows.map((r) => [
      'Balance Sheet',
      'Assets',
      csvText(r.code),
      csvText(r.name),
      csvText(currency),
      csvMoney(r.amount_minor, currency),
    ]),
    ...balanceSheet.liabilityRows.map((r) => [
      'Balance Sheet',
      'Liabilities',
      csvText(r.code),
      csvText(r.name),
      csvText(currency),
      csvMoney(r.amount_minor, currency),
    ]),
    ...balanceSheet.equityRows.map((r) => [
      'Balance Sheet',
      'Equity',
      csvText(r.code),
      csvText(r.name),
      csvText(currency),
      csvMoney(r.amount_minor, currency),
    ]),
    [
      'Balance Sheet',
      'Summary',
      '',
      'Total Assets',
      csvText(currency),
      csvMoney(balanceSheet.totalAssetsMinor, currency),
    ],
    [
      'Balance Sheet',
      'Summary',
      '',
      'Total Liabilities + Equity',
      csvText(currency),
      csvMoney(balanceSheet.liabilitiesPlusEquityMinor, currency),
    ],
  ]

  const csv = buildReportCsv(
    buildAdminCsvContext('Profit & Loss and Balance Sheet', from, asOf, currency),
    ['Statement', 'Section', 'Code', 'Account', 'Currency', 'Amount'],
    tableRows,
  )
  downloadCsv(`platform-financial-statements-${currency.toLowerCase()}.csv`, csv)
}

export function exportCashFlowCsv(row: PlatformCashFlowRow, from: string, to: string): void {
  const c = row.currency
  const csv = buildReportCsv(
    buildAdminCsvContext('Cash Flow Statement', from, to, c),
    ['Section', 'Line Item', 'Currency', 'Amount'],
    [
      ['Opening', 'Opening Cash, Bank & Wallets', c, csvMoney(row.opening_cash_minor, c)],
      [
        'Operating',
        'Cash Received (Subscriptions, Income, AR)',
        c,
        csvMoney(row.operating_inflow_minor, c),
      ],
      [
        'Operating',
        'Cash Paid (Expenses, Bills, Refunds)',
        c,
        csvMoney(-row.operating_outflow_minor, c),
      ],
      ['Operating', 'Net Cash from Operating Activities', c, csvMoney(row.operating_net_minor, c)],
      ['Investing', 'Fixed Asset Purchases / Disposals', c, csvMoney(row.investing_net_minor, c)],
      ['Financing', 'Partner Capital Introduced', c, csvMoney(row.financing_inflow_minor, c)],
      ['Financing', 'Partner Drawings / Withdrawals', c, csvMoney(-row.financing_outflow_minor, c)],
      ['Financing', 'Net Cash from Financing Activities', c, csvMoney(row.financing_net_minor, c)],
      ['Summary', 'Net Change in Cash & Bank', c, csvMoney(row.net_cash_change_minor, c)],
      ['Closing', 'Closing Cash, Bank & Wallets', c, csvMoney(row.closing_cash_minor, c)],
    ],
  )
  downloadCsv(`platform-cash-flow-${c.toLowerCase()}.csv`, csv)
}
