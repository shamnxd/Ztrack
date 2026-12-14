import { CalendarRange, Download, GitCompareArrows } from 'lucide-react'
import { useId } from 'react'

import { Button, Input, Select } from '@/components/ui'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { cn } from '@/lib/utils/cn'

import { REPORT_PERIODS, type ReportPeriod, type ReportPeriodKey } from '../period'

/**
 * One control bar for the whole workspace.
 *
 * Period, currency and comparison are set once and every section obeys them.
 * The alternative — each report with its own date picker — produces a screen
 * where two figures on the same page describe different months, and nobody
 * notices until a decision has been made on them.
 *
 * The currency control is a FILTER, never a conversion. Selecting EUR does not
 * restate MAD records in euros; it shows the euro records. The label says so,
 * because a currency dropdown on a financial screen invites exactly the wrong
 * assumption.
 */

export interface ReportToolbarProps {
  period: ReportPeriod
  periodKey: ReportPeriodKey
  onPeriodChange: (key: ReportPeriodKey) => void

  customFrom: string
  customTo: string
  onCustomChange: (patch: { from?: string; to?: string }) => void

  currency: string | null
  currencies: readonly string[]
  onCurrencyChange: (currency: string) => void

  compare: boolean
  onCompareChange: (compare: boolean) => void
  comparisonLabel: string

  onExport?: () => void
  exportLabel?: string
  exportDisabled?: boolean

  className?: string
}

export function ReportToolbar({
  period,
  periodKey,
  onPeriodChange,
  customFrom,
  customTo,
  onCustomChange,
  currency,
  currencies,
  onCurrencyChange,
  compare,
  onCompareChange,
  comparisonLabel,
  onExport,
  exportLabel,
  exportDisabled = false,
  className,
}: ReportToolbarProps) {
  const { t } = useAppTranslation()
  const resolvedExportLabel = exportLabel ?? t('workspace.extra.reportsDeep.exportCsvBtn')
  const fromId = useId()
  const toId = useId()

  return (
    <div className={cn('border-line bg-surface rounded-lg border', className)}>
      <div className="flex flex-col gap-3 p-3 sm:flex-row sm:flex-wrap sm:items-end sm:gap-2">
        <div className="w-full sm:w-auto sm:min-w-[10rem]">
          <label
            className="text-ink-muted mb-1 block text-[0.75rem] font-medium"
            htmlFor="report-period"
          >
            {t('workspace.extra.reportsDeep.periodLabel')}
          </label>
          <Select
            id="report-period"
            value={periodKey}
            onChange={(event) => onPeriodChange(event.target.value as ReportPeriodKey)}
            options={REPORT_PERIODS.map((option) => ({ ...option }))}
          />
        </div>

        {periodKey === 'custom' ? (
          <div className="grid w-full grid-cols-1 gap-2 sm:flex sm:w-auto sm:gap-2">
            <div className="min-w-0 sm:min-w-[9rem]">
              <label
                className="text-ink-muted mb-1 block text-[0.75rem] font-medium"
                htmlFor={fromId}
              >
                {t('workspace.extra.reportsDeep.fromLabel')}
              </label>
              <Input
                id={fromId}
                type="date"
                value={customFrom}
                max={customTo}
                onChange={(event) => onCustomChange({ from: event.target.value })}
              />
            </div>
            <div className="min-w-0 sm:min-w-[9rem]">
              <label
                className="text-ink-muted mb-1 block text-[0.75rem] font-medium"
                htmlFor={toId}
              >
                {t('workspace.extra.reportsDeep.toLabel')}
              </label>
              <Input
                id={toId}
                type="date"
                value={customTo}
                min={customFrom}
                onChange={(event) => onCustomChange({ to: event.target.value })}
              />
            </div>
          </div>
        ) : null}

        {currencies.length > 1 ? (
          <div className="w-full sm:w-auto sm:min-w-[9rem]">
            <label
              className="text-ink-muted mb-1 block text-[0.75rem] font-medium"
              htmlFor="report-currency"
            >
              {t('workspace.extra.reportsDeep.currencyLabel')}
            </label>
            <Select
              id="report-currency"
              value={currency ?? ''}
              onChange={(event) => onCurrencyChange(event.target.value)}
              options={currencies.map((code) => ({ value: code, label: code }))}
            />
          </div>
        ) : null}

        <div
          className={cn(
            'grid w-full gap-2 sm:ms-auto sm:flex sm:w-auto sm:flex-wrap sm:items-center',
            onExport ? 'grid-cols-2' : 'grid-cols-1',
          )}
        >
          <Button
            variant={compare ? 'secondary' : 'ghost'}
            leadingIcon={<GitCompareArrows />}
            onClick={() => onCompareChange(!compare)}
            aria-pressed={compare}
            className="w-full justify-center sm:w-auto"
            title={t('workspace.extra.reportsDeep.compareWithTooltip', {
              label: comparisonLabel.toLowerCase(),
            })}
          >
            {t('workspace.extra.reportsDeep.compareBtn')}
          </Button>

          {onExport ? (
            <Button
              variant="secondary"
              leadingIcon={<Download />}
              onClick={onExport}
              disabled={exportDisabled}
              className="w-full justify-center sm:w-auto"
            >
              {resolvedExportLabel}
            </Button>
          ) : null}
        </div>
      </div>

      <div className="border-line text-ink-muted flex flex-wrap items-center gap-x-3 gap-y-1 border-t px-3 py-2 text-[0.75rem]">
        <span className="inline-flex items-center gap-1.5">
          <CalendarRange className="size-3.5" aria-hidden="true" />
          {period.label} · {period.days}{' '}
          {period.days === 1
            ? t('workspace.extra.reportsDeep.periodDaySingle')
            : t('workspace.extra.reportsDeep.periodDayPlural')}
        </span>
        {currencies.length > 1 ? (
          <span>
            {t('workspace.extra.reportsDeep.currencyFilterBanner', { count: currencies.length })}
          </span>
        ) : null}
        {compare ? (
          <span>
            {t('workspace.extra.reportsDeep.comparedWithBanner', {
              label: comparisonLabel.toLowerCase(),
            })}
          </span>
        ) : null}
      </div>
    </div>
  )
}
