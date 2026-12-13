import { Check, Search, UserCheck } from 'lucide-react'
import { useMemo, useState } from 'react'

import { Badge, Input, Skeleton } from '@/components/ui'
import { ErrorState } from '@/components/feedback/ErrorState'
import {
  DRIVER_STATUS_LABELS,
  DRIVER_TYPE_LABELS,
  driverLicenseBadge,
} from '@/features/drivers/domain'
import { useDriverConflicts, useDrivers } from '@/features/drivers/queries'
import { matchesArabicSearch } from '@/lib/i18n/arabic'
import { formatMoney } from '@/lib/money/money'
import { cn } from '@/lib/utils/cn'
import type { Driver } from '@/types/database'

export interface DriverPickerProps {
  from: string | null
  to: string | null
  selectedId: string | null
  onSelect: (driver: Driver) => void
  timeZone: string
  locale: string
}

/**
 * Selects an agency driver (chauffeur / freelance) for the rental period,
 * locking out any driver already occupied by another overlapping vehicle booking.
 */
export function DriverPicker({
  from,
  to,
  selectedId,
  onSelect,
  timeZone,
  locale,
}: DriverPickerProps) {
  const [search, setSearch] = useState('')
  const driversQuery = useDrivers(false)
  const conflictsQuery = useDriverConflicts(from, to)

  const conflictByDriverId = useMemo(() => {
    const map = new Map<string, { reference: string; vehiclePlate: string | null }>()
    for (const entry of conflictsQuery.data ?? []) {
      if (!map.has(entry.driver_id)) {
        map.set(entry.driver_id, {
          reference: entry.reference,
          vehiclePlate: entry.vehicle_plate,
        })
      }
    }
    return map
  }, [conflictsQuery.data])

  const filteredDrivers = useMemo(() => {
    const term = search.trim()
    const rows = driversQuery.data ?? []
    const matched = term
      ? rows.filter((d) =>
          matchesArabicSearch(term, [d.full_name, d.name_ar, d.phone, d.license_number]),
        )
      : rows

    // Show selectable (unoccupied & active) drivers before occupied/unavailable ones.
    return [...matched].sort((a, b) => {
      const aBlocked =
        conflictByDriverId.has(a.id) || a.status === 'suspended' || a.status === 'off_duty'
      const bBlocked =
        conflictByDriverId.has(b.id) || b.status === 'suspended' || b.status === 'off_duty'
      if (aBlocked !== bBlocked) return aBlocked ? 1 : -1
      return a.full_name.localeCompare(b.full_name)
    })
  }, [driversQuery.data, search, conflictByDriverId])

  if (driversQuery.isError) {
    return (
      <ErrorState
        error={driversQuery.error}
        title="Drivers could not be loaded"
        onRetry={() => void driversQuery.refetch()}
      />
    )
  }

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search
          className="text-ink-subtle pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2"
          aria-hidden="true"
        />
        <Input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search drivers by name, phone or licence"
          aria-label="Search drivers"
          className="ps-9"
        />
      </div>

      <div className="border-line max-h-64 overflow-y-auto rounded-md border">
        {driversQuery.isPending ? (
          <ul className="divide-line divide-y">
            {Array.from({ length: 3 }).map((_, index) => (
              <li key={index} className="px-3 py-2.5">
                <Skeleton className="h-4 w-44" />
              </li>
            ))}
          </ul>
        ) : filteredDrivers.length === 0 ? (
          <p className="text-ink-subtle px-3 py-6 text-center text-[0.8125rem]">
            {search.trim()
              ? 'No drivers match that search.'
              : 'No drivers added yet. Use "Add new driver" above to create one.'}
          </p>
        ) : (
          <ul className="divide-line divide-y">
            {filteredDrivers.map((driver) => {
              const conflict = conflictByDriverId.get(driver.id)
              const isInactive = driver.status === 'suspended' || driver.status === 'off_duty'
              const isDisabled = Boolean(conflict) || isInactive
              const isSelected = selectedId === driver.id
              const license = driverLicenseBadge(driver, timeZone)

              return (
                <li key={driver.id}>
                  <button
                    type="button"
                    disabled={isDisabled}
                    onClick={() => onSelect(driver)}
                    className={cn(
                      'flex w-full items-center gap-3 px-3 py-2.5 text-start transition-colors',
                      'focus-visible:outline-brand-500 focus-visible:outline-2 focus-visible:-outline-offset-2',
                      isDisabled
                        ? 'bg-surface-muted/60 cursor-not-allowed opacity-65'
                        : 'hover:bg-surface-muted',
                      isSelected && 'bg-brand-50/50',
                    )}
                  >
                    <UserCheck className="text-ink-subtle size-4 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="text-ink truncate text-[0.8125rem] font-medium">
                          {driver.full_name}
                        </span>
                        {driver.name_ar && driver.name_ar !== driver.full_name ? (
                          <span dir="rtl" className="text-ink-subtle truncate text-[0.75rem]">
                            {driver.name_ar}
                          </span>
                        ) : null}
                        <Badge tone="neutral">{DRIVER_TYPE_LABELS[driver.driver_type]}</Badge>
                      </span>
                      <span className="text-ink-subtle mt-0.5 block truncate text-[0.75rem]">
                        {driver.daily_allowance_minor > 0
                          ? `${formatMoney(driver.daily_allowance_minor, driver.currency, { locale })} / day`
                          : 'No daily charge'}
                        {driver.phone ? ` · ${driver.phone}` : ''}
                        {driver.license_number ? ` · Lic ${driver.license_number}` : ''}
                      </span>
                    </span>

                    <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                      {conflict ? (
                        <Badge tone="critical">
                          Occupied · {conflict.reference}
                          {conflict.vehiclePlate ? ` (${conflict.vehiclePlate})` : ''}
                        </Badge>
                      ) : isInactive ? (
                        <Badge tone="caution">{DRIVER_STATUS_LABELS[driver.status]}</Badge>
                      ) : license.state === 'expired' ? (
                        <Badge tone={license.tone}>{license.label}</Badge>
                      ) : null}

                      {isSelected && !isDisabled ? (
                        <Check className="text-brand-600 size-4 shrink-0" aria-hidden="true" />
                      ) : null}
                    </div>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
