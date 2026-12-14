import { Landmark, MapPinned, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router-dom'

import { financingDetailPath, vehicleDetailPath } from '@/app/routes/paths'
import { Alert, Badge, Card, CardBody, CardHeader, EmptyState } from '@/components/ui'
import { formatDate } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatMoney } from '@/lib/money/money'
import { cn } from '@/lib/utils/cn'
import type {
  ReportComplianceRow,
  ReportFinancingRow,
  ReportGpsCoverageRow,
} from '@/types/database'

import {
  COMPLIANCE_LABELS,
  COST_INCOMPLETE_NOTE,
  GPS_SNAPSHOT_NOTE,
  complianceNeedingAttention,
  formatBps,
  formatCount,
  trackedShare,
} from '../domain'

import { ReportMetric } from './ReportMetric'

// =============================================================================
// Financing
// =============================================================================

/**
 * What the agency owes, and what it has paid.
 *
 * One row per ACTIVE agreement rather than one per vehicle: a car that has been
 * refinanced carries a closed agreement with a balance too, and summing per
 * vehicle would count that debt twice.
 *
 * Three figures are kept apart because merging any two of them produces a
 * number nobody can act on. CASH is everything paid to a lender. COST is
 * interest and fees — never principal, which converts one balance into another
 * and is not the price of anything. PRINCIPAL REMAINING is shown only where the
 * arithmetic supports it; where a payment's composition was never stated, the
 * balance is genuinely unknown and says so rather than reading zero.
 */
export function FinancingSection({
  rows,
  currency,
  locale,
  timeZone,
  isLoading,
}: {
  rows: readonly ReportFinancingRow[]
  currency: string | null
  locale: string
  timeZone: string
  isLoading: boolean
}) {
  const { t } = useAppTranslation()
  const scoped = currency ? rows.filter((row) => row.currency === currency) : rows

  const totals = scoped.reduce(
    (sum, row) => ({
      cash: sum.cash + Number(row.cash_paid_minor),
      cost: sum.cost + Number(row.financing_cost_minor),
      principal:
        row.principal_known && row.remaining_principal_minor !== null
          ? sum.principal + Number(row.remaining_principal_minor)
          : sum.principal,
      unknown: sum.unknown + (row.principal_known ? 0 : 1),
      overdue: sum.overdue + Number(row.overdue_minor),
      incomplete: sum.incomplete + (row.cost_complete ? 0 : 1),
    }),
    { cash: 0, cost: 0, principal: 0, unknown: 0, overdue: 0, incomplete: 0 },
  )

  if (!isLoading && rows.length === 0) {
    return (
      <Card>
        <CardBody>
          <EmptyState
            icon={Landmark}
            title={t('workspace.extra.reportsDeep.noActiveFinancingTitle')}
            description={t('workspace.extra.reportsDeep.noActiveFinancingDesc')}
          />
        </CardBody>
      </Card>
    )
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <ReportMetric
          label={t('workspace.extra.reportsDeep.activeAgreementsLabel')}
          value={formatCount(scoped.length, locale)}
          caption={t('workspace.extra.reportsDeep.activeAgreementsCaption')}
          isLoading={isLoading}
        />
        <ReportMetric
          label={t('workspace.extra.reportsDeep.paidToLendersLabel')}
          value={currency ? formatMoney(totals.cash, currency, { locale }) : '—'}
          caption={t('workspace.extra.reportsDeep.paidToLendersCaption')}
          isLoading={isLoading}
        />
        <ReportMetric
          label={t('workspace.extra.reportsDeep.costOfBorrowingLabel')}
          value={
            currency
              ? totals.incomplete > 0
                ? t('workspace.extra.reportsDeep.atLeastPrefix', {
                    amount: formatMoney(totals.cost, currency, { locale }),
                  })
                : formatMoney(totals.cost, currency, { locale })
              : '—'
          }
          caption={t('workspace.extra.reportsDeep.costOfBorrowingCaption')}
          isLoading={isLoading}
        />
        <ReportMetric
          label={t('workspace.extra.reportsDeep.remainingPrincipalLabel')}
          value={
            totals.unknown === scoped.length && scoped.length > 0
              ? t('workspace.extra.reportsDeep.notDerivableValue')
              : currency
                ? formatMoney(totals.principal, currency, { locale })
                : '—'
          }
          caption={
            totals.unknown > 0
              ? t('workspace.extra.reportsDeep.agreementsExcludedBalanceCaption', {
                  count: totals.unknown,
                  unit:
                    totals.unknown === 1
                      ? t('workspace.extra.reportsDeep.agreementWordSingle')
                      : t('workspace.extra.reportsDeep.agreementWordPlural'),
                })
              : t('workspace.extra.reportsDeep.agreementsBalanceSupportedCaption')
          }
          isLoading={isLoading}
        />
      </div>

      {totals.incomplete > 0 ? (
        <Alert tone="caution" title={t('workspace.extra.reportsDeep.costBreakdownIncompleteTitle')}>
          {COST_INCOMPLETE_NOTE}
          {t('workspace.extra.reportsDeep.costBreakdownIncompleteAffects', {
            count: totals.incomplete,
            unit:
              totals.incomplete === 1
                ? t('workspace.extra.reportsDeep.agreementWordSingle')
                : t('workspace.extra.reportsDeep.agreementWordPlural'),
          })}
        </Alert>
      ) : null}

      <Card className="min-w-0 overflow-hidden">
        <CardHeader
          title={t('workspace.extra.reportsDeep.byAgreementTitle')}
          description={t('workspace.extra.reportsDeep.byAgreementDesc')}
        />
        <CardBody className="p-0">
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[52rem] text-[0.8125rem]">
              <thead>
                <tr className="border-line text-ink-subtle text-2xs border-b tracking-wide uppercase">
                  <th scope="col" className="w-10 py-2 ps-4 pe-2 text-start font-medium">
                    #
                  </th>
                  <th scope="col" className="px-4 py-2 text-start font-medium">
                    {t('workspace.extra.reportsDeep.colVehicle')}
                  </th>
                  <th scope="col" className="px-4 py-2 text-start font-medium">
                    {t('workspace.extra.reportsDeep.colLender')}
                  </th>
                  <th scope="col" className="px-4 py-2 text-end font-medium">
                    {t('workspace.extra.reportsDeep.colPaid')}
                  </th>
                  <th scope="col" className="px-4 py-2 text-end font-medium">
                    {t('workspace.extra.reportsDeep.colCost')}
                  </th>
                  <th scope="col" className="px-4 py-2 text-end font-medium">
                    {t('workspace.extra.reportsDeep.colRemaining')}
                  </th>
                  <th scope="col" className="px-4 py-2 text-end font-medium">
                    {t('workspace.extra.reportsDeep.colOverdue')}
                  </th>
                  <th scope="col" className="px-4 py-2 text-end font-medium">
                    {t('workspace.extra.reportsDeep.colNextDue')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-line divide-y">
                {scoped.map((row, index) => (
                  <tr key={row.agreement_id} className="hover:bg-surface-muted">
                    <td
                      data-numeric=""
                      className="text-ink-subtle py-2.5 ps-4 pe-2 text-[0.8125rem] tabular-nums"
                    >
                      {index + 1}
                    </td>
                    <td className="px-4 py-2.5">
                      <Link
                        to={vehicleDetailPath(row.vehicle_id)}
                        className="text-brand-700 identifier font-medium hover:underline"
                      >
                        {row.registration_plate}
                      </Link>
                      {row.vehicle_archived ? (
                        <Badge tone="neutral" className="ms-1.5">
                          {t('workspace.extra.reportsDeep.archivedBadge')}
                        </Badge>
                      ) : null}
                    </td>
                    <td className="px-4 py-2.5">
                      <Link
                        to={financingDetailPath(row.agreement_id)}
                        className="hover:text-brand-700 hover:underline"
                      >
                        {row.lender_name}
                      </Link>
                      <p className="text-ink-subtle text-[0.75rem] capitalize">
                        {row.agreement_type.replace(/_/g, ' ')}
                      </p>
                    </td>
                    <td className="px-4 py-2.5 text-end tabular-nums">
                      {formatMoney(row.cash_paid_minor, row.currency, { locale })}
                    </td>
                    <td className="px-4 py-2.5 text-end tabular-nums">
                      {row.cost_complete
                        ? formatMoney(row.financing_cost_minor, row.currency, { locale })
                        : t('workspace.extra.reportsDeep.atLeastPrefix', {
                            amount: formatMoney(row.financing_cost_minor, row.currency, {
                              locale,
                            }),
                          })}
                    </td>
                    <td className="px-4 py-2.5 text-end tabular-nums">
                      {row.principal_known && row.remaining_principal_minor !== null ? (
                        formatMoney(row.remaining_principal_minor, row.currency, { locale })
                      ) : (
                        <span
                          className="text-ink-subtle"
                          title={t('workspace.extra.reportsDeep.noPaymentCompositionTitle')}
                        >
                          {t('workspace.extra.reportsDeep.notDerivableValue')}
                        </span>
                      )}
                    </td>
                    <td
                      className={cn(
                        'px-4 py-2.5 text-end tabular-nums',
                        row.overdue_minor > 0 && 'text-critical-700 font-medium',
                      )}
                    >
                      {row.overdue_minor > 0
                        ? formatMoney(row.overdue_minor, row.currency, { locale })
                        : '—'}
                    </td>
                    <td className="px-4 py-2.5 text-end">
                      {row.next_due_on ? (
                        <>
                          <span className="tabular-nums">
                            {formatDate(new Date(`${row.next_due_on}T12:00:00Z`), {
                              locale,
                              timeZone,
                            })}
                          </span>
                          {row.next_due_minor ? (
                            <p className="text-ink-subtle text-[0.75rem] tabular-nums">
                              {formatMoney(row.next_due_minor, row.currency, { locale })}
                            </p>
                          ) : null}
                        </>
                      ) : (
                        <span className="text-ink-subtle">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="divide-line divide-y md:hidden">
            {scoped.map((row) => (
              <li key={row.agreement_id} className="space-y-2 px-4 py-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Link
                        to={vehicleDetailPath(row.vehicle_id)}
                        className="text-brand-700 identifier font-medium hover:underline"
                      >
                        {row.registration_plate}
                      </Link>
                      {row.vehicle_archived ? (
                        <Badge tone="neutral">
                          {t('workspace.extra.reportsDeep.archivedBadge')}
                        </Badge>
                      ) : null}
                    </div>
                    <Link
                      to={financingDetailPath(row.agreement_id)}
                      className="text-ink mt-0.5 block truncate text-[0.8125rem] font-medium hover:underline"
                    >
                      {row.lender_name}
                    </Link>
                    <p className="text-ink-subtle text-xs capitalize">
                      {row.agreement_type.replace(/_/g, ' ')}
                    </p>
                  </div>
                  {row.overdue_minor > 0 ? (
                    <Badge tone="critical" className="shrink-0">
                      {t('workspace.extra.reportsDeep.overduePrefix', {
                        amount: formatMoney(row.overdue_minor, row.currency, { locale }),
                      })}
                    </Badge>
                  ) : null}
                </div>

                <dl className="text-ink-muted grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                  <div className="flex justify-between gap-2">
                    <dt>{t('workspace.extra.reportsDeep.colPaid')}</dt>
                    <dd data-numeric="">
                      {formatMoney(row.cash_paid_minor, row.currency, { locale })}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt>{t('workspace.extra.reportsDeep.colRemaining')}</dt>
                    <dd data-numeric="">
                      {row.principal_known && row.remaining_principal_minor !== null
                        ? formatMoney(row.remaining_principal_minor, row.currency, { locale })
                        : t('workspace.extra.reportsDeep.notDerivableValue')}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt>{t('workspace.extra.reportsDeep.colCost')}</dt>
                    <dd data-numeric="">
                      {row.cost_complete ? '' : '≥ '}
                      {formatMoney(row.financing_cost_minor, row.currency, { locale })}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt>{t('workspace.extra.reportsDeep.colNextDue')}</dt>
                    <dd data-numeric="">
                      {row.next_due_on
                        ? formatDate(new Date(`${row.next_due_on}T12:00:00Z`), { locale, timeZone })
                        : '—'}
                    </dd>
                  </div>
                </dl>
              </li>
            ))}
          </ul>
        </CardBody>
      </Card>
    </div>
  )
}

// =============================================================================
// Tracking
// =============================================================================

/**
 * Tracking coverage — a snapshot, and it says so.
 *
 * There is no scheduler on this deployment: positions refresh while somebody has
 * the tracking workspace open, and nothing is collected overnight. So there is
 * no uptime here, no average position age for a month, and no count of vehicles
 * that went offline last night, because none of that was ever recorded. Every
 * figure is stamped with the moment it was read.
 *
 * Connectivity has three buckets. A provider that reports nothing has not said
 * the tracker is offline, and folding "unknown" into "offline" would send
 * somebody out to look for a van parked exactly where it should be.
 */
export function TrackingSection({
  coverage,
  locale,
  timeZone,
  isLoading,
}: {
  coverage: ReportGpsCoverageRow | null
  locale: string
  timeZone: string
  isLoading: boolean
}) {
  const { t } = useAppTranslation()

  if (!isLoading && (!coverage || Number(coverage.devices_total) === 0)) {
    return (
      <Card>
        <CardBody>
          <EmptyState
            icon={MapPinned}
            title={t('workspace.extra.reportsDeep.noTrackingDevicesTitle')}
            description={t('workspace.extra.reportsDeep.noTrackingDevicesDesc')}
          />
        </CardBody>
      </Card>
    )
  }

  const share = trackedShare(coverage)

  return (
    <div className="space-y-5">
      <Alert tone="info">{GPS_SNAPSHOT_NOTE}</Alert>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <ReportMetric
          label={t('workspace.extra.reportsDeep.fleetWithTrackerLabel')}
          value={share === null ? '—' : formatBps(Math.round(share * 10_000), locale)}
          caption={
            coverage
              ? t('workspace.extra.reportsDeep.fleetTrackedCaption', {
                  tracked: formatCount(coverage.vehicles_tracked, locale),
                  total: formatCount(coverage.vehicles_total, locale),
                })
              : undefined
          }
          isLoading={isLoading}
          emphasis="strong"
        />
        <ReportMetric
          label={t('workspace.extra.reportsDeep.withoutTrackerLabel')}
          value={formatCount(coverage?.vehicles_untracked, locale)}
          caption={t('workspace.extra.reportsDeep.withoutTrackerCaption')}
          isLoading={isLoading}
        />
        <ReportMetric
          label={t('workspace.extra.reportsDeep.currentPositionsLabel')}
          value={formatCount(coverage?.positions_fresh, locale)}
          caption={
            coverage
              ? t('workspace.extra.reportsDeep.currentPositionsCaption', {
                  minutes: coverage.fresh_minutes,
                })
              : undefined
          }
          isLoading={isLoading}
        />
        <ReportMetric
          label={t('workspace.extra.reportsDeep.spareDevicesLabel')}
          value={formatCount(coverage?.devices_spare, locale)}
          caption={t('workspace.extra.reportsDeep.spareDevicesCaption')}
          isLoading={isLoading}
        />
      </div>

      <div className="grid min-w-0 gap-5 xl:grid-cols-2">
        <Card className="min-w-0 overflow-hidden">
          <CardHeader
            title={t('workspace.extra.reportsDeep.positionFreshnessTitle')}
            description={t('workspace.extra.reportsDeep.positionFreshnessDesc')}
          />
          <CardBody>
            <dl className="divide-line divide-y">
              <Line
                label={t('workspace.extra.reportsDeep.gpsCurrentLabel')}
                value={formatCount(coverage?.positions_fresh, locale)}
              />
              <Line
                label={t('workspace.extra.reportsDeep.gpsDelayedLabel')}
                value={formatCount(coverage?.positions_stale, locale)}
              />
              <Line
                label={t('workspace.extra.reportsDeep.gpsLastKnownOnlyLabel')}
                value={formatCount(coverage?.positions_very_stale, locale)}
                hint={
                  coverage
                    ? t('workspace.extra.reportsDeep.gpsOlderThanMinutesHint', {
                        minutes: coverage.stale_minutes,
                      })
                    : undefined
                }
              />
              <Line
                label={t('workspace.extra.reportsDeep.gpsClockAheadLabel')}
                value={formatCount(coverage?.positions_future, locale)}
                hint={t('workspace.extra.reportsDeep.gpsClockAheadHint')}
              />
              <Line
                label={t('workspace.extra.reportsDeep.gpsNeverReportedLabel')}
                value={formatCount(coverage?.positions_unknown, locale)}
                hint={t('workspace.extra.reportsDeep.gpsNeverReportedHint')}
              />
            </dl>
          </CardBody>
        </Card>

        <Card className="min-w-0 overflow-hidden">
          <CardHeader
            title={t('workspace.extra.reportsDeep.devicesProvidersTitle')}
            description={t('workspace.extra.reportsDeep.devicesProvidersDesc')}
          />
          <CardBody>
            <dl className="divide-line divide-y">
              <Line
                label={t('workspace.extra.reportsDeep.linkOnlineLabel')}
                value={formatCount(coverage?.link_online, locale)}
              />
              <Line
                label={t('workspace.extra.reportsDeep.linkOfflineLabel')}
                value={formatCount(coverage?.link_offline, locale)}
              />
              <Line
                label={t('workspace.extra.reportsDeep.linkUnreportedLabel')}
                value={formatCount(coverage?.link_unreported, locale)}
                hint={t('workspace.extra.reportsDeep.linkUnreportedHint')}
              />
              <Line
                label={t('workspace.extra.reportsDeep.devicesMissingLabel')}
                value={formatCount(coverage?.devices_missing, locale)}
              />
              <Line
                label={t('workspace.extra.reportsDeep.connectionsHealthyLabel')}
                value={
                  coverage
                    ? t('workspace.extra.reportsDeep.connectionsOfTotalValue', {
                        healthy: formatCount(coverage.connections_healthy, locale),
                        total: formatCount(coverage.connections_total, locale),
                      })
                    : '—'
                }
              />
              <Line
                label={t('workspace.extra.reportsDeep.lastSyncLabel')}
                value={
                  coverage?.last_sync_success_at
                    ? formatDate(new Date(coverage.last_sync_success_at), { locale, timeZone })
                    : t('workspace.extra.reportsDeep.neverWord')
                }
              />
            </dl>
          </CardBody>
        </Card>
      </div>

      {coverage ? (
        <p className="text-ink-subtle text-[0.75rem]">
          {t('workspace.extra.reportsDeep.snapshotTakenAt', {
            date: formatDate(new Date(coverage.computed_at), { locale, timeZone }),
          })}
        </p>
      ) : null}
    </div>
  )
}

// =============================================================================
// Compliance — shown inside the Fleet section
// =============================================================================

/**
 * Fleet documents against the agency's own reminder threshold.
 *
 * An unrecorded date is counted apart from an expired one. A vehicle whose
 * insurance expiry nobody has typed in is not a vehicle driving uninsured, and
 * merging the two would turn a filing habit into an alarm.
 */
export function ComplianceCard({
  rows,
  locale,
  isLoading,
}: {
  rows: readonly ReportComplianceRow[]
  locale: string
  isLoading: boolean
}) {
  const { t } = useAppTranslation()
  const attention = complianceNeedingAttention(rows)
  const leadDays = rows[0]?.lead_days ?? 30

  return (
    <Card className="min-w-0 overflow-hidden">
      <CardHeader
        title={t('workspace.extra.reportsDeep.fleetComplianceTitle')}
        description={t('workspace.extra.reportsDeep.complianceThresholdDesc', { days: leadDays })}
        actions={
          attention > 0 ? (
            <Badge tone="caution">
              {t('workspace.extra.reportsDeep.needsAttentionBadge', {
                count: attention,
                verb:
                  attention === 1
                    ? t('workspace.extra.reportsDeep.attentionNeedsVerb')
                    : t('workspace.extra.reportsDeep.attentionNeedVerb'),
              })}
            </Badge>
          ) : (
            <Badge tone="positive">
              <ShieldCheck className="size-3" aria-hidden="true" />
              {t('workspace.extra.reportsDeep.allCurrentBadge')}
            </Badge>
          )
        }
      />
      <CardBody className="p-0">
        {isLoading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 3 }).map((_, index) => (
              <div key={index} className="bg-surface-inset h-8 animate-pulse rounded-md" />
            ))}
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full min-w-[28rem] text-[0.8125rem]">
                <thead>
                  <tr className="border-line text-ink-subtle text-2xs border-b tracking-wide uppercase">
                    <th scope="col" className="w-10 py-2 ps-4 pe-2 text-start font-medium">
                      #
                    </th>
                    <th scope="col" className="px-4 py-2 text-start font-medium">
                      {t('workspace.extra.reportsDeep.colDocument')}
                    </th>
                    <th scope="col" className="px-4 py-2 text-end font-medium">
                      {t('workspace.extra.reportsDeep.colExpired')}
                    </th>
                    <th scope="col" className="px-4 py-2 text-end font-medium">
                      {t('workspace.extra.reportsDeep.colDueSoon')}
                    </th>
                    <th scope="col" className="px-4 py-2 text-end font-medium">
                      {t('workspace.extra.reportsDeep.colValid')}
                    </th>
                    <th scope="col" className="px-4 py-2 text-end font-medium">
                      {t('workspace.extra.reportsDeep.colNotRecorded')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-line divide-y">
                  {rows.map((row, index) => (
                    <tr key={row.document_kind}>
                      <td
                        data-numeric=""
                        className="text-ink-subtle py-2.5 ps-4 pe-2 text-[0.8125rem] tabular-nums"
                      >
                        {index + 1}
                      </td>
                      <th scope="row" className="px-4 py-2.5 text-start font-medium">
                        {COMPLIANCE_LABELS[row.document_kind]}
                      </th>
                      <td
                        className={cn(
                          'px-4 py-2.5 text-end tabular-nums',
                          Number(row.expired) > 0 && 'text-critical-700 font-medium',
                        )}
                      >
                        {formatCount(row.expired, locale)}
                      </td>
                      <td
                        className={cn(
                          'px-4 py-2.5 text-end tabular-nums',
                          Number(row.due_soon) > 0 && 'text-caution-700 font-medium',
                        )}
                      >
                        {formatCount(row.due_soon, locale)}
                      </td>
                      <td className="px-4 py-2.5 text-end tabular-nums">
                        {formatCount(row.valid, locale)}
                      </td>
                      <td className="text-ink-subtle px-4 py-2.5 text-end tabular-nums">
                        {formatCount(row.unrecorded, locale)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="divide-line divide-y sm:hidden">
              {rows.map((row) => (
                <li key={row.document_kind} className="space-y-2 px-4 py-3">
                  <p className="text-ink text-[0.875rem] font-medium">
                    {COMPLIANCE_LABELS[row.document_kind]}
                  </p>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                    <div className="flex justify-between gap-2">
                      <dt className="text-ink-muted">
                        {t('workspace.extra.reportsDeep.colExpired')}
                      </dt>
                      <dd
                        data-numeric=""
                        className={cn(Number(row.expired) > 0 && 'text-critical-700 font-semibold')}
                      >
                        {formatCount(row.expired, locale)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-ink-muted">
                        {t('workspace.extra.reportsDeep.colDueSoon')}
                      </dt>
                      <dd
                        data-numeric=""
                        className={cn(Number(row.due_soon) > 0 && 'text-caution-700 font-semibold')}
                      >
                        {formatCount(row.due_soon, locale)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-ink-muted">
                        {t('workspace.extra.reportsDeep.colValid')}
                      </dt>
                      <dd data-numeric="">{formatCount(row.valid, locale)}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-ink-subtle">
                        {t('workspace.extra.reportsDeep.colNotRecorded')}
                      </dt>
                      <dd data-numeric="" className="text-ink-subtle">
                        {formatCount(row.unrecorded, locale)}
                      </dd>
                    </div>
                  </dl>
                </li>
              ))}
            </ul>
          </>
        )}
      </CardBody>
    </Card>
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
