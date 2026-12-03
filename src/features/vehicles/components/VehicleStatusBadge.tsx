import { Badge } from '@/components/ui'
import type { ComplianceState } from '@/lib/compliance/expiry'
import { COMPLIANCE_LABELS } from '@/lib/compliance/expiry'
import type { VehicleStatus } from '@/types/database'

import { COMPLIANCE_TONE, VEHICLE_STATUS } from './vehicle-status'

export function VehicleStatusBadge({
  status,
  className,
}: {
  status: VehicleStatus
  className?: string
}) {
  const { label, tone } = VEHICLE_STATUS[status]
  return (
    <Badge tone={tone} withDot className={className}>
      {label}
    </Badge>
  )
}

export function ComplianceBadge({
  state,
  label,
  className,
}: {
  state: ComplianceState
  label?: string
  className?: string
}) {
  return (
    <Badge tone={COMPLIANCE_TONE[state]} className={className}>
      {label ?? COMPLIANCE_LABELS[state]}
    </Badge>
  )
}
