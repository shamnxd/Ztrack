import { useState } from 'react'

import { Field, Input, Select } from '@/components/ui'
import { useAppTranslation } from '@/lib/i18n/i18n'

import { MAX_RETURN_GRACE_MINUTES, normalizeGraceMinutes } from '../pricing'

const PRESET_MINUTES = [0, 15, 30, 60, 120, 180, 240, 360, 480, 720] as const

export interface GracePeriodFieldProps {
  readonly label: string
  readonly hint?: string
  readonly value: number
  readonly onChange: (minutes: number) => void
  readonly disabled?: boolean
  readonly className?: string
}

/**
 * Shared preset + custom hours/minutes selector for return grace periods.
 * Keeps Settings, New Rental, and Rental Detail consistent without duplication.
 */
export function GracePeriodField({
  label,
  hint,
  value,
  onChange,
  disabled = false,
  className,
}: GracePeriodFieldProps) {
  const { t } = useAppTranslation()
  const safeMinutes = normalizeGraceMinutes(value)
  const isPreset = (PRESET_MINUTES as readonly number[]).includes(safeMinutes)
  const [customActive, setCustomActive] = useState(() => !isPreset)

  const selectValue = customActive || !isPreset ? 'custom' : String(safeMinutes)
  const hoursPart = Math.floor(safeMinutes / 60)
  const minutesPart = safeMinutes % 60

  const options = [
    { value: '0', label: t('workspace.extra.rentalOps.graceNoneOption') },
    { value: '15', label: t('workspace.extra.rentalOps.grace15MinOption') },
    { value: '30', label: t('workspace.extra.rentalOps.grace30MinOption') },
    { value: '60', label: t('workspace.extra.rentalOps.grace1HrOption') },
    { value: '120', label: t('workspace.extra.rentalOps.grace2HrOption') },
    { value: '180', label: t('workspace.extra.rentalOps.grace3HrOption') },
    { value: '240', label: t('workspace.extra.rentalOps.grace4HrOption') },
    { value: '360', label: t('workspace.extra.rentalOps.grace6HrOption') },
    { value: '480', label: t('workspace.extra.rentalOps.grace8HrOption') },
    { value: '720', label: t('workspace.extra.rentalOps.grace12HrOption') },
    { value: 'custom', label: t('workspace.extra.rentalOps.graceCustomOption') },
  ]

  const updateCustom = (nextHoursRaw: number, nextMinutesRaw: number) => {
    const h = Number.isFinite(nextHoursRaw)
      ? Math.max(0, Math.min(24, Math.floor(nextHoursRaw)))
      : 0
    const m = Number.isFinite(nextMinutesRaw)
      ? Math.max(0, Math.min(59, Math.floor(nextMinutesRaw)))
      : 0
    onChange(Math.min(MAX_RETURN_GRACE_MINUTES, h * 60 + m))
  }

  return (
    <Field label={label} hint={hint} className={className}>
      <div className="space-y-2">
        <Select
          aria-label={label}
          disabled={disabled}
          value={selectValue}
          options={options}
          onChange={(event) => {
            const picked = event.target.value
            if (picked === 'custom') {
              setCustomActive(true)
              if (safeMinutes === 0) onChange(90)
              return
            }
            setCustomActive(false)
            onChange(Number(picked))
          }}
        />
        {selectValue === 'custom' ? (
          <div className="grid grid-cols-2 gap-2">
            <Input
              type="number"
              min={0}
              max={24}
              disabled={disabled}
              aria-label={t('workspace.extra.rentalOps.graceHoursUnit')}
              suffix={t('workspace.extra.rentalOps.graceHoursUnit')}
              value={String(hoursPart)}
              onChange={(event) => updateCustom(Number(event.target.value), minutesPart)}
            />
            <Input
              type="number"
              min={0}
              max={59}
              disabled={disabled}
              aria-label={t('workspace.extra.rentalOps.graceMinutesUnit')}
              suffix={t('workspace.extra.rentalOps.graceMinutesUnit')}
              value={String(minutesPart)}
              onChange={(event) => updateCustom(hoursPart, Number(event.target.value))}
            />
          </div>
        ) : null}
      </div>
    </Field>
  )
}
