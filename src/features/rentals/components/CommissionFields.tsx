import { useExpenseVendors } from '@/features/expenses/queries'
import { useDrivers } from '@/features/drivers/queries'
import { Field, Input, Select } from '@/components/ui'
import { formatCurrencyZeroPlaceholder, formatMoney } from '@/lib/money/money'
import type { CommissionMode } from '@/types/database'

import { type CommissionDraftState, computeCommissionBreakdown } from '../commission'

export interface CommissionFieldsProps {
  value: CommissionDraftState
  onChange: (next: CommissionDraftState) => void
  days: number
  currency: string
  locale: string
  customerTotalMinor: number
  disabled?: boolean
}

export function CommissionFields({
  value,
  onChange,
  days,
  currency,
  locale,
  customerTotalMinor,
  disabled = false,
}: CommissionFieldsProps) {
  const vendorsQuery = useExpenseVendors()
  const driversQuery = useDrivers()
  const vendors = vendorsQuery.data ?? []
  const drivers = driversQuery.data ?? []

  const breakdown = computeCommissionBreakdown(value, days, currency, customerTotalMinor)

  const handlePayeeSourceChange = (nextSource: string) => {
    if (nextSource.startsWith('vendor:')) {
      const id = nextSource.slice('vendor:'.length)
      const vendor = vendors.find((v) => v.id === id)
      onChange({
        ...value,
        payeeMode: 'vendor',
        vendorId: id,
        driverId: '',
        payeeName: vendor?.name ?? value.payeeName,
      })
      return
    }
    if (nextSource.startsWith('driver:')) {
      const id = nextSource.slice('driver:'.length)
      const driver = drivers.find((d) => d.id === id)
      onChange({
        ...value,
        payeeMode: 'driver',
        driverId: id,
        vendorId: '',
        payeeName: driver?.full_name ?? value.payeeName,
      })
      return
    }
    onChange({
      ...value,
      payeeMode: 'custom',
      vendorId: '',
      driverId: '',
    })
  }

  const selectedSourceValue =
    value.payeeMode === 'vendor' && value.vendorId
      ? `vendor:${value.vendorId}`
      : value.payeeMode === 'driver' && value.driverId
        ? `driver:${value.driverId}`
        : 'custom'

  const recipientOptions = [
    { value: 'custom', label: 'Custom / open name (agent, hotel, broker)' },
    ...vendors.map((v) => ({ value: `vendor:${v.id}`, label: `Supplier / Agent · ${v.name}` })),
    ...drivers.map((d) => ({ value: `driver:${d.id}`, label: `Driver / Staff · ${d.full_name}` })),
  ]

  return (
    <div className="border-line bg-surface-muted/60 space-y-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-ink flex items-center gap-2 text-[0.875rem] font-semibold">
            <span>Agent commission (internal)</span>
            <span className="border-line bg-surface text-ink-muted rounded-full border px-2 py-0.5 text-xs font-medium">
              Hidden from customer
            </span>
          </p>
          <p className="text-ink-subtle text-[0.75rem]">
            Specify an open per-day or flat commission for agents, brokers, hotels, or staff. It is
            synced to Accounts Payable and never shown on the customer quote or contract.
          </p>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Commission type">
          <Select
            disabled={disabled}
            value={value.mode}
            onChange={(e) => onChange({ ...value, mode: e.target.value as CommissionMode })}
            options={[
              { value: 'per_day', label: `Per day (${currency}/day)` },
              { value: 'flat', label: `Flat total (${currency})` },
            ]}
          />
        </Field>

        <Field
          label={
            value.mode === 'per_day'
              ? `Commission / day (${currency})`
              : `Commission total (${currency})`
          }
          error={!breakdown.isValid ? 'Enter a valid non-negative amount.' : undefined}
        >
          <Input
            disabled={disabled}
            inputMode="decimal"
            value={value.amountInput}
            placeholder={formatCurrencyZeroPlaceholder(currency)}
            onChange={(e) => onChange({ ...value, amountInput: e.target.value })}
          />
        </Field>

        <Field label="Recipient list (optional)">
          <Select
            disabled={disabled}
            value={selectedSourceValue}
            onChange={(e) => handlePayeeSourceChange(e.target.value)}
            options={recipientOptions}
          />
        </Field>

        <Field label="Payee / agent name" hint="Open text or auto-filled from list.">
          <Input
            disabled={disabled}
            maxLength={160}
            value={value.payeeName}
            placeholder="e.g. Grand Hotel Desk or Broker"
            onChange={(e) =>
              onChange({
                ...value,
                payeeName: e.target.value,
              })
            }
          />
        </Field>
      </div>

      {breakdown.totalCommissionMinor > 0 ? (
        <div className="border-line bg-surface grid gap-3 rounded-md border px-3.5 py-2.5 text-xs sm:grid-cols-3">
          <div>
            <p className="text-ink-subtle">Customer sees (total)</p>
            <p className="text-ink numeric font-semibold">
              {formatMoney(customerTotalMinor, currency, { locale })}
            </p>
          </div>
          <div>
            <p className="text-ink-subtle">Agency net after commission</p>
            <p className="text-ink numeric font-semibold">
              {formatMoney(breakdown.netAgencyMinor, currency, { locale })}
            </p>
          </div>
          <div>
            <p className="text-ink-subtle">
              Agent commission payable
              {value.mode === 'per_day' && days > 0
                ? ` (${days} × ${formatMoney(breakdown.rateMinor, currency, { locale })})`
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
