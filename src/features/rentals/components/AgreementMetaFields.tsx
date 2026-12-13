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
  const { locale: uiLocale } = useAppTranslation()
  const workspace = useContext(WorkspaceContext)
  const isArabicUser =
    isRtlLocale(uiLocale) ||
    Boolean(workspace?.organization && isRtlLocale(workspace.organization.locale))

  const decisionOptions = [
    { value: 'unset', label: 'Not specified' },
    { value: 'agreed', label: isArabicUser ? 'Agreed (مقبول)' : 'Agreed' },
    { value: 'declined', label: isArabicUser ? 'Declined (اعتذار)' : 'Declined' },
  ]

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {!hideMileageFields ? (
          <>
            <Field label="Kms allowed">
              <Input
                type="number"
                min={0}
                disabled={disabled}
                value={value.kmsAllowed}
                placeholder="e.g. 200"
                onChange={(e) => onChange({ ...value, kmsAllowed: e.target.value })}
              />
            </Field>
            <Field label={`Excess km rate (${currency})`}>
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
        <Field label="CDW coverage">
          <Select
            disabled={disabled}
            value={value.cdwChoice}
            onChange={(e) =>
              onChange({ ...value, cdwChoice: e.target.value as AgreementMetaDraft['cdwChoice'] })
            }
            options={decisionOptions}
          />
        </Field>
        <Field label="PAI coverage">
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
        <Field label="Docs deposited (PP/ID/L.Card/LPO)">
          <Input
            disabled={disabled}
            maxLength={160}
            value={value.documentsDeposited}
            placeholder="e.g. Resident ID / Passport"
            onChange={(e) => onChange({ ...value, documentsDeposited: e.target.value })}
          />
        </Field>
        <Field label="Docs expiry date">
          <Input
            type="date"
            disabled={disabled}
            value={value.documentsDepositedExpiry}
            onChange={(e) => onChange({ ...value, documentsDepositedExpiry: e.target.value })}
          />
        </Field>
        <Field label="Delivered by">
          <Input
            disabled={disabled}
            maxLength={120}
            value={value.deliveredBy}
            placeholder="Staff name"
            onChange={(e) => onChange({ ...value, deliveredBy: e.target.value })}
          />
        </Field>
        <Field label="Collected by">
          <Input
            disabled={disabled}
            maxLength={120}
            value={value.collectedBy}
            placeholder="Staff name"
            onChange={(e) => onChange({ ...value, collectedBy: e.target.value })}
          />
        </Field>
      </div>
    </div>
  )
}
