import { Ban, CarFront, CheckCircle2, Clock, Navigation, Wrench } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

import { type KpiTone, SegmentedKpiStrip } from '@/components/ui'
import { useAppTranslation } from '@/lib/i18n/i18n'
import type { FleetStatusCountsRow, VehicleStatus } from '@/types/database'

interface SummaryEntry {
  readonly key: VehicleStatus | 'total'
  readonly label: string
  readonly value: number
  readonly icon: LucideIcon
  readonly tone: KpiTone
}

export interface FleetSummaryProps {
  counts: FleetStatusCountsRow | undefined
  isLoading: boolean
  activeStatuses: readonly VehicleStatus[]
  onToggleStatus: (status: VehicleStatus) => void
  onClear: () => void
}

/**
 * Fleet composition as one strip of figures, matching the shared operational KPI bar.
 *
 * Each status segment is also the filter for its own state (`Vehicles` stays a
 * non-interactive total).
 */
export function FleetSummary({
  counts,
  isLoading,
  activeStatuses,
  onToggleStatus,
  onClear,
}: FleetSummaryProps) {
  const { t } = useAppTranslation()
  const entries: SummaryEntry[] = [
    {
      key: 'total',
      label: t('workspace.extra.fleetPeopleDeep.fleetKpiVehicles'),
      value: counts?.total ?? 0,
      icon: CarFront,
      tone: 'brand',
    },
    {
      key: 'available',
      label: t('workspace.extra.fleetPeopleDeep.fleetKpiAvailable'),
      value: counts?.available ?? 0,
      icon: CheckCircle2,
      tone: 'positive',
    },
    {
      key: 'rented',
      label: t('workspace.extra.fleetPeopleDeep.fleetKpiRented'),
      value: counts?.rented ?? 0,
      icon: Navigation,
      tone: 'info',
    },
    {
      key: 'reserved',
      label: t('workspace.extra.fleetPeopleDeep.fleetKpiReserved'),
      value: counts?.reserved ?? 0,
      icon: Clock,
      tone: 'caution',
    },
    {
      key: 'maintenance',
      label: t('workspace.extra.fleetPeopleDeep.fleetKpiMaintenance'),
      value: counts?.maintenance ?? 0,
      icon: Wrench,
      tone: (counts?.maintenance ?? 0) > 0 ? 'critical' : 'default',
    },
    {
      key: 'unavailable',
      label: t('workspace.extra.fleetPeopleDeep.fleetKpiOffRoad'),
      value: counts?.unavailable ?? 0,
      icon: Ban,
      tone: 'default',
    },
  ]

  return (
    <SegmentedKpiStrip
      isLoading={isLoading}
      items={entries.map((entry) => {
        const status: VehicleStatus | null = entry.key === 'total' ? null : entry.key
        const isActive = status !== null && activeStatuses.includes(status)

        return {
          key: entry.key,
          label: entry.label,
          value: entry.value,
          icon: entry.icon,
          tone: entry.tone,
          ...(status !== null
            ? {
                active: isActive,
                onClick: () => (isActive ? onClear() : onToggleStatus(status)),
              }
            : {}),
        }
      })}
    />
  )
}
