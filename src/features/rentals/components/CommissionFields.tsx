import { Field, Input, Select } from '@/components/ui'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatCurrencyZeroPlaceholder, formatMoney, getCurrencySymbol } from '@/lib/money/money'
import type { CommissionMode } from '@/types/database'

import { type CommissionDraftState, computeCommissionBreakdown } from '../commission'
import { DEFAULT_MILEAGE_ALLOWANCE } from '../pricing'

export interface CommissionFieldsProps {
  value: CommissionDraftState
  onChange: (next: CommissionDraftState) => void
  days: number
  currency: string
  locale: string
  customerTotalMinor: number
  monthlyDays?: number
  disabled?: boolean
}

export function CommissionFields({
  value,
  onChange,
  days,
  currency,
  locale,
  customerTotalMinor,
  monthlyDays = DEFAULT_MILEAGE_ALLOWANCE.monthlyDays,
  disabled = false,
}: CommissionFieldsProps) {
  const { t } = useAppTranslation()
  const breakdown = computeCommissionBreakdown(
    value,
    days,
    currency,
    customerTotalMinor,
    monthlyDays,
  )

  return (
    <div className="border-line bg-surface-muted/60 space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-ink flex items-center gap-2 text-[0.875rem] font-semibold">
            <span>{t('workspace.extra.rentalOps.agentCommissionInternal')}</span>
            <span className="border-line bg-surface text-ink-muted rounded-full border px-2 py-0.5 text-xs font-medium">
              {t('workspace.extra.rentalOps.hiddenFromCustomer')}
            </span>
          </p>
          <p className="text-ink-subtle text-[0.75rem]">
            {t('workspace.extra.rentalOps.commissionDesc')}
          </p>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t('workspace.extra.rentalOps.commissionType')}>
          <Select
            disabled={disabled}
            value={value.mode}
            onChange={(e) => onChange({ ...value, mode: e.target.value as CommissionMode })}
            options={[
              {
                value: 'per_day',
                label: t('workspace.extra.rentalOps.perDayOption', { currency }),
              },
              {
                value: 'per_month',
                label: t('workspace.extra.rentalOps.perMonthOption', { currency }),
              },
              {
                value: 'flat',
                label: t('workspace.extra.rentalOps.flatTotalOption', { currency }),
              },
            ]}
          />
        </Field>

        <Field
          label={
            value.mode === 'per_day'
              ? t('workspace.extra.rentalOps.commissionPerDayLabel', { currency })
              : value.mode === 'per_month'
                ? t('workspace.extra.rentalOps.commissionPerMonthLabel', { currency })
                : t('workspace.extra.rentalOps.commissionTotalLabel', { currency })
          }
          error={!breakdown.isValid ? t('workspace.extra.rentalOps.invalidNonNegError') : undefined}
        >
          <Input
            disabled={disabled}
            inputMode="decimal"
            prefix={getCurrencySymbol(currency, locale)}
            value={value.amountInput}
            placeholder={formatCurrencyZeroPlaceholder(currency)}
            onChange={(e) => onChange({ ...value, amountInput: e.target.value })}
          />
        </Field>

        <Field label={t('workspace.extra.rentalOps.payeeAgentName')}>
          <Input
            disabled={disabled}
            maxLength={160}
            value={value.payeeName}
            placeholder={t('workspace.extra.rentalOps.payeePlaceholder')}
            onChange={(e) =>
              onChange({
                ...value,
                payeeMode: 'custom',
                vendorId: '',
                driverId: '',
                payeeName: e.target.value,
              })
            }
          />
        </Field>
      </div>

      {breakdown.totalCommissionMinor > 0 ? (
        <div className="border-line bg-surface grid gap-3 rounded-md border px-3.5 py-2.5 text-xs sm:grid-cols-3">
          <div>
            <p className="text-ink-subtle">{t('workspace.extra.rentalOps.customerSeesTotal')}</p>
            <p className="text-ink numeric font-semibold">
              {formatMoney(customerTotalMinor, currency, { locale })}
            </p>
          </div>
          <div>
            <p className="text-ink-subtle">
              {t('workspace.extra.rentalOps.agencyNetAfterCommission')}
            </p>
            <p className="text-ink numeric font-semibold">
              {formatMoney(breakdown.netAgencyMinor, currency, { locale })}
            </p>
          </div>
          <div>
            <p className="text-ink-subtle">
              {t('workspace.extra.rentalOps.agentCommissionPayable')}
              {value.mode === 'per_day' && days > 0
                ? ` (${days} × ${formatMoney(breakdown.rateMinor, currency, { locale })})`
                : value.mode === 'per_month' && days > 0
                  ? ` (${formatMoney(breakdown.rateMinor, currency, { locale })}/${t('workspace.extra.rentalOps.monthUnitShort')})`
                  : ''}
            </p>
            <p className="text-brand-700 numeric font-semibold">
              {formatMoney(breakdown.totalCommissionMinor, currency, { locale })}
            </p>
          </div>
        </div>
      ) : null}
    </div>
  )
}
