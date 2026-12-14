import { Wallet } from 'lucide-react'

import { Alert, Card, CardBody, CardHeader, EmptyState } from '@/components/ui'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatMoney } from '@/lib/money/money'
import type { ReportBusinessSummaryRow, ReportPositionSummaryRow } from '@/types/database'

import { COST_INCOMPLETE_NOTE, formatCount } from '../domain'
import { type Change, type ReportGranularity, compareValues } from '../period'
import { useFinancialSeries, useReportTaxSummary } from '../queries'

import { PerformanceChart } from './PerformanceChart'
import { ReportMetric } from './ReportMetric'

/**
 * The business position, in one screen.
 *
 * Two things are deliberately kept apart and labelled as such.
 *
 * PERIOD FLOWS — revenue, cost, the operating result, financing cash — are what
 * moved during the selected window.
 *
 * POSITIONS — receivables, deposits held, remaining principal — are balances as
 * at now. They are NOT filtered by the date picker, because "money customers owe
 * us" is not a monthly quantity, and a date-filtered receivable is a figure that
 * cannot be reconciled to anything.
 *
 * Nothing here is called profit. The operating result is rental revenue less
 * recorded operating cost, before financing and before depreciation — which this
 * product does not model at all.
 */

export interface BusinessSectionProps {
  summary: ReportBusinessSummaryRow | null
  previous: ReportBusinessSummaryRow | null
  positions: ReportPositionSummaryRow | null
  currency: string | null
  currencyCount: number
  locale: string
  timeZone: string
  window: { from: string; to: string }
  granularity: ReportGranularity
  compare: boolean
  isLoading: boolean
}

export function BusinessSection({
  summary,
  previous,
  positions,
  currency,
  currencyCount,
  locale,
  timeZone,
  window,
  granularity,
  compare,
  isLoading,
}: BusinessSectionProps) {
  const { t } = useAppTranslation()
  const series = useFinancialSeries(window, granularity, currency)
  const taxSummaryQuery = useReportTaxSummary(window, currency !== null)
  const taxRow = taxSummaryQuery.data?.find((row) => row.currency === currency) ?? null

  if (!isLoading && currency === null) {
    return (
      <Card className="min-w-0 overflow-hidden">
        <CardBody>
          <EmptyState
            icon={Wallet}
            title={t('workspace.extra.reportsDeep.nothingRecordedPeriodTitle')}
            description={t('workspace.extra.reportsDeep.nothingRecordedBusinessDesc')}
          />
        </CardBody>
      </Card>
    )
  }

  /*
   * A period flow that the database looked for and did not find is ZERO, not
   * unknown. The em dash is this product's glyph for "nobody knows", and using
   * it here told an agency on the first of the month that its revenue was
   * unknowable when the true answer was nothing yet.
   *
   * The distinction is real: `summary` is null when the period contains no
   * payments, costs or financing at all, while `currency` is still resolved
   * because the agency has a currency. Once loading has finished and a currency
   * exists, every column of that row is a non-null figure — so zero is right.
   */
  const settled = !isLoading && currency !== null
  const money = (minor: number | null | undefined) => {
    if (!currency) return '—'
    if (minor === null || minor === undefined) {
      return settled ? formatMoney(0, currency, { locale }) : '—'
    }
    return formatMoney(minor, currency, { locale })
  }

  const change = (read: (row: ReportBusinessSummaryRow) => number): Change | null => {
    if (!compare || !summary || !previous) return null
    return compareValues(read(summary), read(previous))
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <ReportMetric
          label={t('workspace.extra.peopleAndSettingsUi.rentalRevenue')}
          value={money(summary?.rental_revenue_minor)}
          caption={t('workspace.extra.reportsDeep.rentalRevenueCaption')}
          change={change((row) => row.rental_revenue_minor)}
          isLoading={isLoading}
          emphasis="strong"
        />
        <ReportMetric
          label={t('workspace.extra.peopleAndSettingsUi.operatingCost')}
          value={money(summary?.operating_expense_minor)}
          caption={t('workspace.extra.reportsDeep.operatingCostCaption')}
          change={change((row) => row.operating_expense_minor)}
          invertChange
          isLoading={isLoading}
        />
        <ReportMetric
          label={t('workspace.extra.peopleAndSettingsUi.operatingResult')}
          value={money(summary?.operating_result_minor)}
          caption={t('workspace.extra.reportsDeep.operatingResultCaption')}
          change={change((row) => row.operating_result_minor)}
          isLoading={isLoading}
          emphasis="strong"
        />
        <ReportMetric
          label={t('workspace.extra.reportsDeep.financingCashPaidLabel')}
          value={money(summary?.financing_cash_paid_minor)}
          caption={
            summary && !summary.financing_cost_complete
              ? t('workspace.extra.reportsDeep.financingCashSplitMissingCaption')
              : t('workspace.extra.reportsDeep.financingCashPaidCaption')
          }
          change={change((row) => row.financing_cash_paid_minor)}
          invertChange
          isLoading={isLoading}
        />
      </div>

      {summary && !summary.financing_cost_complete ? (
        <Alert
          tone="caution"
          title={t('workspace.extra.reportsDeep.financingBreakdownIncompleteTitle')}
        >
          {COST_INCOMPLETE_NOTE}
          {t('workspace.extra.reportsDeep.financingInterestKnownPrefix', {
            known: money(summary.financing_cost_minor),
            paid: money(summary.financing_cash_paid_minor),
          })}
        </Alert>
      ) : null}

      <Card className="min-w-0 overflow-hidden">
        <CardHeader
          title={t('workspace.extra.reportsDeep.revenueAndCostTitle')}
          description={
            currencyCount > 1
              ? t('workspace.extra.reportsDeep.revenueAndCostMultiCurrencyDesc', { currency })
              : t('workspace.extra.reportsDeep.revenueAndCostDesc')
          }
        />
        <CardBody className="p-0">
          {currency ? (
            <PerformanceChart
              series={series.data ?? []}
              currency={currency}
              locale={locale}
              timeZone={timeZone}
              granularity={granularity}
              isLoading={series.isPending}
            />
          ) : null}
        </CardBody>
      </Card>

      <div className="grid min-w-0 gap-5 xl:grid-cols-2">
        <Card className="min-w-0 overflow-hidden">
          <CardHeader
            title={t('workspace.extra.reportsDeep.moneyInAndOutTitle')}
            description={t('workspace.extra.reportsDeep.moneyInAndOutDesc')}
          />
          <CardBody>
            <dl className="divide-line divide-y">
              <Line
                label={t('workspace.extra.reportsDeep.chargesReceivedLabel')}
                value={money(summary?.rental_charges_in_minor)}
                hint={t('workspace.extra.reportsDeep.chargesReceivedHint')}
              />
              <Line
                label={t('workspace.extra.reportsDeep.refundsPaidLabel')}
                value={money(summary?.rental_refunds_out_minor)}
                hint={t('workspace.extra.reportsDeep.refundsPaidHint')}
              />
              <Line
                label={t('workspace.extra.reportsDeep.depositsTakenLabel')}
                value={money(summary?.deposit_in_minor)}
                hint={t('workspace.extra.reportsDeep.depositsTakenHint')}
              />
              <Line
                label={t('workspace.extra.reportsDeep.depositsReturnedLabel')}
                value={money(summary?.deposit_out_minor)}
                hint={t('workspace.extra.reportsDeep.depositsReturnedHint')}
              />
              <Line
                label={t('workspace.extra.reportsDeep.financingInterestFeesLabel')}
                value={
                  summary && !summary.financing_cost_complete
                    ? t('workspace.extra.reportsDeep.atLeastPrefix', {
                        amount: money(summary.financing_cost_minor),
                      })
                    : money(summary?.financing_cost_minor)
                }
                hint={t('workspace.extra.reportsDeep.borrowingCostHint')}
              />
              <Line
                label={t('workspace.extra.reportsDeep.financingPrincipalRepaidLabel')}
                value={money(summary?.financing_principal_minor)}
                hint={t('workspace.extra.reportsDeep.financingPrincipalRepaidHint')}
              />
            </dl>
          </CardBody>
        </Card>

        <Card className="min-w-0 overflow-hidden">
          <CardHeader
            title={t('workspace.extra.reportsDeep.whereThingsStandTitle')}
            description={t('workspace.extra.reportsDeep.whereThingsStandDesc')}
          />
          <CardBody>
            <dl className="divide-line divide-y">
              <Line
                label={t('workspace.extra.reportsDeep.owedByCustomersLabel')}
                value={
                  positions && currency
                    ? formatMoney(positions.outstanding_minor, currency, { locale })
                    : '—'
                }
                hint={
                  positions
                    ? t('workspace.extra.reportsDeep.contractsWithBalanceHint', {
                        count: formatCount(positions.outstanding_rental_count, locale),
                        unit:
                          positions.outstanding_rental_count === 1
                            ? t('workspace.extra.reportsDeep.contractWordSingle')
                            : t('workspace.extra.reportsDeep.contractWordPlural'),
                      })
                    : undefined
                }
              />
              <Line
                label={t('workspace.extra.reportsDeep.depositsHeldLabel')}
                value={
                  positions && currency
                    ? formatMoney(positions.deposits_held_minor, currency, { locale })
                    : '—'
                }
                hint={t('workspace.extra.reportsDeep.depositsHeldHint')}
              />
              <Line
                label={t('workspace.extra.reportsDeep.remainingPrincipalLabel')}
                value={
                  positions === null
                    ? '—'
                    : positions.remaining_principal_minor === null
                      ? t('workspace.extra.reportsDeep.notDerivableValue')
                      : currency
                        ? formatMoney(positions.remaining_principal_minor, currency, { locale })
                        : '—'
                }
                hint={
                  positions && positions.principal_unknown_count > 0
                    ? t('workspace.extra.reportsDeep.agreementsExcludedHint', {
                        count: formatCount(positions.principal_unknown_count, locale),
                      })
                    : t('workspace.extra.reportsDeep.agreementsSupportedHint')
                }
              />
              <Line
                label={t('workspace.extra.reportsDeep.overdueToLendersLabel')}
                value={
                  positions && currency
                    ? formatMoney(positions.financing_overdue_minor, currency, { locale })
                    : '—'
                }
                hint={
                  positions
                    ? t('workspace.extra.reportsDeep.instalmentsOverdueHint', {
                        count: formatCount(positions.financing_overdue_count, locale),
                      })
                    : undefined
                }
              />
              <Line
                label={t('workspace.extra.reportsDeep.openPayablesLabel')}
                value={
                  positions && currency
                    ? formatMoney(positions.open_payables_minor, currency, { locale })
                    : '—'
                }
                hint={
                  positions
                    ? t('workspace.extra.reportsDeep.unpaidBillsHint', {
                        count: formatCount(positions.open_payables_count, locale),
                      })
                    : undefined
                }
              />
              <Line
                label={t('workspace.extra.reportsDeep.unbilledTollsLabel')}
                value={
                  positions && currency
                    ? formatMoney(positions.unbilled_tolls_minor, currency, { locale })
                    : '—'
                }
                hint={
                  positions
                    ? t('workspace.extra.reportsDeep.chargesPendingHint', {
                        count: formatCount(positions.unbilled_tolls_count, locale),
                      })
                    : undefined
                }
              />
              {positions && currency && positions.overpaid_minor > 0 ? (
                <Line
                  label={t('workspace.extra.reportsDeep.customerOverpaymentsLabel')}
                  value={formatMoney(positions.overpaid_minor, currency, { locale })}
                  hint={t('workspace.extra.reportsDeep.creditContractsHint', {
                    count: formatCount(positions.overpaid_rental_count, locale),
                  })}
                />
              ) : null}
            </dl>
          </CardBody>
        </Card>
      </div>

      {taxRow &&
      (taxRow.output_tax_minor > 0 ||
        taxRow.input_tax_minor > 0 ||
        taxRow.gross_collected_minor > 0) ? (
        <Card className="min-w-0">
          <CardHeader
            title={t('workspace.extra.reportsDeep.gstTaxSummaryTitle')}
            description={t('workspace.extra.reportsDeep.gstTaxSummaryDesc')}
          />
          <CardBody>
            <dl className="divide-line divide-y">
              <Line
                label={t('workspace.extra.reportsDeep.grossCollectedLabel')}
                value={money(taxRow.gross_collected_minor)}
                hint={t('workspace.extra.reportsDeep.grossCollectedHint')}
              />
              <Line
                label={t('workspace.extra.reportsDeep.netRevenueLabel')}
                value={money(taxRow.net_revenue_minor)}
                hint={t('workspace.extra.reportsDeep.netRevenueHint')}
              />
              <Line
                label={t('workspace.extra.reportsDeep.outputTaxCollectedLabel')}
                value={money(taxRow.output_tax_minor)}
                hint={t('workspace.extra.reportsDeep.outputTaxCollectedHint')}
              />
              <Line
                label={t('workspace.extra.reportsDeep.inputTaxCreditLabel')}
                value={money(taxRow.input_tax_minor)}
                hint={t('workspace.extra.reportsDeep.inputTaxCreditHint')}
              />
              <Line
                label={t('workspace.extra.reportsDeep.netTaxPositionLabel')}
                value={money(taxRow.net_tax_payable_minor)}
                hint={t('workspace.extra.reportsDeep.netTaxPositionHint')}
              />
            </dl>
          </CardBody>
        </Card>
      ) : null}
    </div>
  )
}

function Line({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2.5 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <dt className="text-[0.8125rem]">{label}</dt>
        {hint ? <p className="text-ink-subtle text-[0.75rem] leading-4">{hint}</p> : null}
      </div>
      <dd data-numeric="" className="shrink-0 text-[0.8125rem] font-medium tabular-nums">
        {value}
      </dd>
    </div>
  )
}
