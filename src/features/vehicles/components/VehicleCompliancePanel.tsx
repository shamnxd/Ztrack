import { CalendarClock, ShieldCheck, Stamp, Wrench } from 'lucide-react'
import type { ComponentType } from 'react'

import { CardBody, CardHeader } from '@/components/ui'
import { useDistanceUnit } from '@/features/workspace/useOrganizationSettings'
import {
  type ComplianceOptions,
  type ComplianceStatus,
  describeCompliance,
  evaluateVehicleCompliance,
  evaluateVehicleService,
} from '@/lib/compliance/expiry'
import { formatDate, parseIsoDate } from '@/lib/datetime/format'
import { cn } from '@/lib/utils/cn'
import type { VehicleFleetEntry } from '@/types/database'

import { ComplianceBadge } from './VehicleStatusBadge'
import { complianceTone } from './vehicle-status'

export interface VehicleCompliancePanelProps {
  vehicle: VehicleFleetEntry
  compliance: ComplianceOptions
  locale: string
}

const ROW_ACCENT: Record<string, string> = {
  critical: 'border-s-critical-600',
  caution: 'border-s-caution-600',
  positive: 'border-s-positive-600',
  neutral: 'border-s-line-strong',
  brand: 'border-s-brand-500',
  info: 'border-s-info-600',
}

/**
 * The three renewal dates a vehicle carries, plus its next service.
 *
 * Every state comes from the shared compliance rule, so "Expiring soon" here
 * means precisely what it means in the fleet list, on the dashboard, and in the
 * reminders that will be sent later. Urgency is carried by a hairline accent and
 * one badge rather than by colouring whole panels.
 */
export function VehicleCompliancePanel({
  vehicle,
  compliance,
  locale,
}: VehicleCompliancePanelProps) {
  const distanceUnit = useDistanceUnit()
  const state = evaluateVehicleCompliance(vehicle, compliance)
  const service = evaluateVehicleService(
    {
      odometer: vehicle.odometer,
      nextServiceOn: vehicle.next_service_on,
      nextServiceOdometer: vehicle.next_service_odometer ?? null,
      distanceUnit,
    },
    compliance,
  )

  const formatServiceDetail = (): string => {
    const parts: string[] = []
    const date = service.dateStatus.expiresOn
      ? parseIsoDate(service.dateStatus.expiresOn, compliance.timeZone)
      : null
    if (date) {
      parts.push(
        `${formatDate(date, { locale, timeZone: compliance.timeZone })} · ${describeCompliance(service.dateStatus)}`,
      )
    }
    if (service.targetOdometer !== null && service.remainingDistance !== null) {
      const targetText = `${service.targetOdometer.toLocaleString(locale)} ${distanceUnit}`
      const distanceNote =
        service.remainingDistance <= 0
          ? service.remainingDistance === 0
            ? `At ${targetText} (due now)`
            : `${Math.abs(service.remainingDistance).toLocaleString(locale)} ${distanceUnit} past ${targetText}`
          : `At ${targetText} (${service.remainingDistance.toLocaleString(locale)} ${distanceUnit} left)`
      parts.push(distanceNote)
    }
    return parts.length > 0 ? parts.join(' · ') : 'No schedule recorded'
  }

  const rows: {
    key: string
    label: string
    icon: ComponentType<{ className?: string }>
    state: ComplianceStatus['state']
    detail: string
  }[] = [
    {
      key: 'insurance',
      label: 'Insurance',
      icon: ShieldCheck,
      state: state.insurance.state,
      detail: state.insurance.expiresOn
        ? `${formatDate(
            parseIsoDate(state.insurance.expiresOn, compliance.timeZone) ??
              new Date(state.insurance.expiresOn),
            { locale, timeZone: compliance.timeZone },
          )} · ${describeCompliance(state.insurance)}`
        : 'No date recorded',
    },
    {
      key: 'inspection',
      label: 'Technical inspection',
      icon: Stamp,
      state: state.inspection.state,
      detail: state.inspection.expiresOn
        ? `${formatDate(
            parseIsoDate(state.inspection.expiresOn, compliance.timeZone) ??
              new Date(state.inspection.expiresOn),
            { locale, timeZone: compliance.timeZone },
          )} · ${describeCompliance(state.inspection)}`
        : 'No date recorded',
    },
    {
      key: 'registration',
      label: 'Registration and road tax',
      icon: CalendarClock,
      state: state.registration.state,
      detail: state.registration.expiresOn
        ? `${formatDate(
            parseIsoDate(state.registration.expiresOn, compliance.timeZone) ??
              new Date(state.registration.expiresOn),
            { locale, timeZone: compliance.timeZone },
          )} · ${describeCompliance(state.registration)}`
        : 'No date recorded',
    },
    {
      key: 'service',
      label: 'Next service',
      icon: Wrench,
      state: service.state,
      detail: formatServiceDetail(),
    },
  ]

  return (
    <>
      <CardHeader
        title="Compliance"
        description={`Warnings begin ${compliance.leadDays} days before a renewal date.`}
      />
      <CardBody className="p-0">
        <ul className="divide-line divide-y">
          {rows.map((row) => (
            <li
              key={row.key}
              className={cn(
                'flex flex-wrap items-center gap-3 border-s-2 px-5 py-3.5',
                ROW_ACCENT[complianceTone(row.state)],
              )}
            >
              <row.icon className="text-ink-subtle size-4 shrink-0" aria-hidden="true" />

              <div className="min-w-0 flex-1">
                <p className="text-ink text-[0.8125rem] font-medium">{row.label}</p>
                <p className="text-ink-subtle mt-0.5 text-[0.75rem]">{row.detail}</p>
              </div>

              <ComplianceBadge state={row.state} />
            </li>
          ))}
        </ul>
      </CardBody>
    </>
  )
}
