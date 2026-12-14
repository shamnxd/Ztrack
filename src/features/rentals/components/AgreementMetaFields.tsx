import { useContext } from 'react'

import { Field, Input, Select } from '@/components/ui'
import { WorkspaceContext } from '@/features/workspace/workspace-context'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { isRtlLocale } from '@/lib/i18n/regions'
import { formatCurrencyZeroPlaceholder, getCurrencySymbol } from '@/lib/money/money'

import type { AgreementMetaDraft } from '../commission'

export function AgreementMetaFields({
  value,
  onChange,
  currency,
  disabled = false,
  hideMileageFields = false,
}: {
  value: AgreementMetaDraft
  onChange: (next: AgreementMetaDraft) => void
  currency: string
  disabled?: boolean
  hideMileageFields?: boolean
}) {
  const { t, locale: uiLocale } = useAppTranslation()
  const workspace = useContext(WorkspaceContext)
  const isArabicUser =
    isRtlLocale(uiLocale) ||
    Boolean(workspace?.organization && isRtlLocale(workspace.organization.locale))

  const decisionOptions = [
    { value: 'unset', label: t('workspace.extra.rentalOps.notSpecified') },
    {
      value: 'agreed',
      label: isArabicUser
        ? t('workspace.extra.rentalOps.agreedArLabel')
        : t('workspace.extra.rentalOps.agreedLabel'),
    },
    {
      value: 'declined',
      label: isArabicUser
        ? t('workspace.extra.rentalOps.declinedArLabel')
        : t('workspace.extra.rentalOps.declinedLabel'),
    },
  ]

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {!hideMileageFields ? (
          <>
            <Field label={t('workspace.extra.rentalOps.kmsAllowed')}>
              <Input
                type="number"
                min={0}
                disabled={disabled}
                value={value.kmsAllowed}
                placeholder="e.g. 200"
                onChange={(e) => onChange({ ...value, kmsAllowed: e.target.value })}
              />
            </Field>
            <Field label={t('workspace.extra.rentalOps.excessKmRateLabel', { currency })}>
              <Input
                inputMode="decimal"
                prefix={getCurrencySymbol(currency, uiLocale)}
                disabled={disabled}
                value={value.excessKmRate}
                placeholder={formatCurrencyZeroPlaceholder(currency)}
                onChange={(e) => onChange({ ...value, excessKmRate: e.target.value })}
              />
            </Field>
          </>
        ) : null}
        <Field label={t('workspace.extra.rentalOps.cdwCoverage')}>
          <Select
            disabled={disabled}
            value={value.cdwChoice}
            onChange={(e) =>
              onChange({ ...value, cdwChoice: e.target.value as AgreementMetaDraft['cdwChoice'] })
            }
            options={decisionOptions}
          />
        </Field>
        <Field label={t('workspace.extra.rentalOps.paiCoverage')}>
          <Select
            disabled={disabled}
            value={value.paiChoice}
            onChange={(e) =>
              onChange({ ...value, paiChoice: e.target.value as AgreementMetaDraft['paiChoice'] })
            }
            options={decisionOptions}
          />
        </Field>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label={t('workspace.extra.rentalOps.docsDeposited')}>
          <Input
            disabled={disabled}
            maxLength={160}
            value={value.documentsDeposited}
            placeholder={t('workspace.extra.rentalOps.docsDepositedPlaceholder')}
            onChange={(e) => onChange({ ...value, documentsDeposited: e.target.value })}
          />
        </Field>
        <Field label={t('workspace.extra.rentalOps.docsExpiryDate')}>
          <Input
            type="date"
            disabled={disabled}
            value={value.documentsDepositedExpiry}
            onChange={(e) => onChange({ ...value, documentsDepositedExpiry: e.target.value })}
          />
        </Field>
        <Field label={t('workspace.extra.rentalOps.deliveredBy')}>
          <Input
            disabled={disabled}
            maxLength={120}
            value={value.deliveredBy}
            placeholder={t('workspace.extra.rentalOps.staffNamePlaceholder')}
            onChange={(e) => onChange({ ...value, deliveredBy: e.target.value })}
          />
        </Field>
        <Field label={t('workspace.extra.rentalOps.collectedBy')}>
          <Input
            disabled={disabled}
            maxLength={120}
            value={value.collectedBy}
            placeholder={t('workspace.extra.rentalOps.staffNamePlaceholder')}
            onChange={(e) => onChange({ ...value, collectedBy: e.target.value })}
          />
        </Field>
      </div>
    </div>
  )
}
