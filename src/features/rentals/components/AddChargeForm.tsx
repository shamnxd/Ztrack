import { Plus } from 'lucide-react'
import { useState } from 'react'

import { Button, Field, Input, Select } from '@/components/ui'
import { useAppTranslation } from '@/lib/i18n/i18n'
import {
  formatCurrencyZeroPlaceholder,
  getCurrencySymbol,
  parseMoneyToMinor,
} from '@/lib/money/money'
import type { RentalChargeKind } from '@/types/database'

import { ADDABLE_CHARGE_KINDS, CHARGE_KIND_LABELS, type QuoteLine } from '../pricing'

export interface AddChargeFormProps {
  currency: string
  locale?: string
  maxDiscountMinor?: number
  onAdd: (line: QuoteLine) => void
  isPending?: boolean
}

export function AddChargeForm({
  currency,
  locale,
  maxDiscountMinor,
  onAdd,
  isPending = false,
}: AddChargeFormProps) {
  const { t } = useAppTranslation()
  const [kind, setKind] = useState<RentalChargeKind | 'discount'>('other')
  const [description, setDescription] = useState('')
  const [amount, setAmount] = useState('')
  const [isTaxable, setIsTaxable] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const submit = () => {
    const trimmed = description.trim()
    if (trimmed === '') {
      setError(t('workspace.extra.rentalOps.sayWhatChargeForError'))
      return
    }

    const minor = parseMoneyToMinor(amount, currency)
    if (minor === null || minor <= 0) {
      setError(t('workspace.extra.rentalOps.amountAboveZeroError'))
      return
    }
    if (kind === 'discount' && maxDiscountMinor !== undefined && minor > maxDiscountMinor) {
      setError(t('workspace.extra.rentalOps.discountExceedsError'))
      return
    }

    setError(null)
    onAdd({
      kind,
      description: trimmed,
      quantity: 1,
      unitAmountMinor: minor,
      amountMinor: kind === 'discount' ? -minor : minor,
      isTaxable,
    })

    setDescription('')
    setAmount('')
  }

  return (
    <div className="border-line bg-surface-muted space-y-3 rounded-md border p-3">
      <div className="grid gap-3 sm:grid-cols-[10rem_1fr_8rem]">
        <Field label={t('workspace.extra.rentalOps.chargeType')}>
          <Select
            value={kind}
            onChange={(event) => setKind(event.target.value as RentalChargeKind)}
            options={[
              ...ADDABLE_CHARGE_KINDS.map((value) => ({
                value,
                label: CHARGE_KIND_LABELS[value],
              })),
              { value: 'discount', label: CHARGE_KIND_LABELS.discount },
            ]}
          />
        </Field>

        <Field label={t('workspace.extra.rentalOps.descriptionLabel')}>
          <Input
            value={description}
            onChange={(event) => {
              if (error) setError(null)
              setDescription(event.target.value)
            }}
            placeholder={
              kind === 'discount'
                ? t('workspace.extra.rentalOps.returningCustomerPlaceholder')
                : t('workspace.extra.rentalOps.childSeatPlaceholder')
            }
            maxLength={200}
          />
        </Field>

        <Field label={t('workspace.extra.rentalOps.amountLabel')}>
          <Input
            value={amount}
            onChange={(event) => {
              if (error) setError(null)
              setAmount(event.target.value)
            }}
            inputMode="decimal"
            prefix={getCurrencySymbol(currency, locale ?? 'en')}
            placeholder={formatCurrencyZeroPlaceholder(currency)}
          />
        </Field>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <label className="text-ink flex items-center gap-2 text-[0.8125rem]">
          <input
            type="checkbox"
            checked={isTaxable}
            onChange={(event) => setIsTaxable(event.target.checked)}
            className="accent-brand-600 size-4 rounded"
          />
          {t('workspace.extra.rentalOps.includeInTaxBase')}
        </label>

        <Button
          variant="secondary"
          size="sm"
          leadingIcon={<Plus />}
          onClick={submit}
          isLoading={isPending}
        >
          {t('workspace.extra.rentalOps.addBtn')}
        </Button>
      </div>

      {error ? <p className="text-critical-600 text-[0.75rem]">{error}</p> : null}
    </div>
  )
}
