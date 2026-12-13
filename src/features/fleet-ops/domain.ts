import type { BadgeTone } from '@/components/ui'
import {
  type ComplianceState,
  DEFAULT_COMPLIANCE_LEAD_DAYS,
  evaluateCompliance,
} from '@/lib/compliance/expiry'
import type {
  Driver,
  MaintenanceServiceType,
  MaintenanceStatus,
  VehicleDocument,
  VehicleDocumentType,
} from '@/types/database'

export const MAINTENANCE_SERVICE_TYPE_OPTIONS: readonly {
  value: MaintenanceServiceType
  label: string
}[] = [
  { value: 'preventive', label: 'Preventive service' },
  { value: 'repair', label: 'Mechanical repair' },
  { value: 'tire', label: 'Tires & alignment' },
  { value: 'inspection', label: 'Safety inspection' },
  { value: 'bodywork', label: 'Bodywork & glass' },
  { value: 'other', label: 'Other' },
]

export const MAINTENANCE_SERVICE_TYPE_LABELS: Readonly<Record<MaintenanceServiceType, string>> = {
  preventive: 'Preventive service',
  repair: 'Mechanical repair',
  tire: 'Tires & alignment',
  inspection: 'Safety inspection',
  bodywork: 'Bodywork & glass',
  other: 'Other',
}

export const MAINTENANCE_STATUS_OPTIONS: readonly {
  value: MaintenanceStatus
  label: string
}[] = [
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'in_progress', label: 'In workshop' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
]

export const MAINTENANCE_STATUS_LABELS: Readonly<Record<MaintenanceStatus, string>> = {
  scheduled: 'Scheduled',
  in_progress: 'In workshop',
  completed: 'Completed',
  cancelled: 'Cancelled',
}

export const MAINTENANCE_STATUS_TONES: Readonly<Record<MaintenanceStatus, BadgeTone>> = {
  scheduled: 'info',
  in_progress: 'caution',
  completed: 'positive',
  cancelled: 'neutral',
}

export const VEHICLE_DOC_LABELS: Readonly<Record<VehicleDocumentType, string>> = {
  insurance: 'Insurance',
  registration: 'Registration / RC',
  technical_inspection: 'Technical inspection',
  road_tax: 'Road tax',
  permit: 'Commercial permit',
  purchase_invoice: 'Purchase invoice',
  lease_agreement: 'Lease agreement',
  other: 'Other document',
}

export interface ComplianceItem {
  readonly id: string
  readonly scope: 'vehicle' | 'driver'
  readonly entityId: string
  readonly entityLabel: string
  readonly subLabel: string | null
  readonly documentLabel: string
  readonly documentNumber: string | null
  readonly issuer: string | null
  readonly expiresOn: string | null
  readonly state: ComplianceState
  readonly daysRemaining: number | null
  readonly rawVehicleDocument?: VehicleDocument
}

const STATE_PRIORITY: Readonly<Record<ComplianceState, number>> = {
  expired: 0,
  'due-soon': 1,
  unrecorded: 2,
  valid: 3,
}

export function buildUnifiedComplianceItems(input: {
  vehicleDocuments: readonly VehicleDocument[]
  vehicles: readonly {
    id: string
    make: string
    model: string
    registration_plate: string
    archived_at?: string | null
    insurance_expires_on?: string | null
    inspection_expires_on?: string | null
    registration_expires_on?: string | null
  }[]
  drivers: readonly Driver[]
  timeZone: string
  leadDays?: number
  now?: Date
}): ComplianceItem[] {
  const {
    vehicleDocuments,
    vehicles,
    drivers,
    timeZone,
    leadDays = DEFAULT_COMPLIANCE_LEAD_DAYS,
    now,
  } = input

  const vehicleById = new Map(vehicles.map((v) => [v.id, v]))
  const existingDocKeys = new Set<string>()
  const items: ComplianceItem[] = []

  for (const doc of vehicleDocuments) {
    const vehicle = vehicleById.get(doc.vehicle_id)
    if (doc.expires_on) {
      existingDocKeys.add(`${doc.vehicle_id}:${doc.document_type}:${doc.expires_on}`)
    }
    const status = evaluateCompliance(doc.expires_on, { timeZone, leadDays, now })
    items.push({
      id: `vdoc-${doc.id}`,
      scope: 'vehicle',
      entityId: doc.vehicle_id,
      entityLabel: vehicle ? `${vehicle.make} ${vehicle.model}` : 'Fleet vehicle',
      subLabel: vehicle?.registration_plate ?? null,
      documentLabel: VEHICLE_DOC_LABELS[doc.document_type],
      documentNumber: doc.document_number,
      issuer: doc.issuer,
      expiresOn: doc.expires_on,
      state: status.state,
      daysRemaining: status.daysRemaining,
      rawVehicleDocument: doc,
    })
  }

  const vehicleRecordFields: ReadonlyArray<{
    type: 'insurance' | 'technical_inspection' | 'registration'
    label: string
    pick: (v: (typeof vehicles)[number]) => string | null | undefined
  }> = [
    { type: 'insurance', label: VEHICLE_DOC_LABELS.insurance, pick: (v) => v.insurance_expires_on },
    {
      type: 'technical_inspection',
      label: VEHICLE_DOC_LABELS.technical_inspection,
      pick: (v) => v.inspection_expires_on,
    },
    {
      type: 'registration',
      label: VEHICLE_DOC_LABELS.registration,
      pick: (v) => v.registration_expires_on,
    },
  ]

  for (const vehicle of vehicles) {
    if (vehicle.archived_at) continue
    for (const field of vehicleRecordFields) {
      const expiresOn = field.pick(vehicle) ?? null
      if (!expiresOn) continue
      if (existingDocKeys.has(`${vehicle.id}:${field.type}:${expiresOn}`)) continue
      const status = evaluateCompliance(expiresOn, { timeZone, leadDays, now })
      items.push({
        id: `veh-${field.type}-${vehicle.id}`,
        scope: 'vehicle',
        entityId: vehicle.id,
        entityLabel: `${vehicle.make} ${vehicle.model}`,
        subLabel: vehicle.registration_plate,
        documentLabel: field.label,
        documentNumber: null,
        issuer: null,
        expiresOn,
        state: status.state,
        daysRemaining: status.daysRemaining,
      })
    }
  }

  for (const driver of drivers) {
    if (driver.archived_at) continue
    const licence = evaluateCompliance(driver.license_expires_on, { timeZone, leadDays, now })
    items.push({
      id: `driver-lic-${driver.id}`,
      scope: 'driver',
      entityId: driver.id,
      entityLabel: driver.full_name,
      subLabel: driver.phone,
      documentLabel: 'Driver licence',
      documentNumber: driver.license_number,
      issuer: driver.license_country,
      expiresOn: driver.license_expires_on,
      state: licence.state,
      daysRemaining: licence.daysRemaining,
    })

    if (driver.commercial_permit_number || driver.commercial_permit_expires_on) {
      const permit = evaluateCompliance(driver.commercial_permit_expires_on, {
        timeZone,
        leadDays,
        now,
      })
      items.push({
        id: `driver-permit-${driver.id}`,
        scope: 'driver',
        entityId: driver.id,
        entityLabel: driver.full_name,
        subLabel: driver.phone,
        documentLabel: 'Commercial permit',
        documentNumber: driver.commercial_permit_number,
        issuer: null,
        expiresOn: driver.commercial_permit_expires_on,
        state: permit.state,
        daysRemaining: permit.daysRemaining,
      })
    }
  }

  return items.sort((a, b) => {
    const pDiff = STATE_PRIORITY[a.state] - STATE_PRIORITY[b.state]
    if (pDiff !== 0) return pDiff
    return (a.daysRemaining ?? 99999) - (b.daysRemaining ?? 99999)
  })
}

export function complianceTone(state: ComplianceState): BadgeTone {
  switch (state) {
    case 'expired':
      return 'critical'
    case 'due-soon':
      return 'caution'
    case 'valid':
      return 'positive'
    case 'unrecorded':
      return 'neutral'
  }
}

export function complianceLabel(
  item: Pick<ComplianceItem, 'state' | 'daysRemaining'> & { readonly expiresOn?: string | null },
  locale = 'en',
): string {
  switch (item.state) {
    case 'expired':
      return item.daysRemaining === -1
        ? 'Expired yesterday'
        : `Expired ${Math.abs(item.daysRemaining ?? 0)}d ago`
    case 'due-soon':
      return item.daysRemaining === 0 ? 'Expires today' : `Expires in ${item.daysRemaining}d`
    case 'valid': {
      if (item.expiresOn) {
        const parsed = new Date(`${item.expiresOn}T12:00:00Z`)
        if (!Number.isNaN(parsed.getTime())) {
          const formatted = new Intl.DateTimeFormat(locale, {
            month: 'short',
            year: 'numeric',
            timeZone: 'UTC',
          }).format(parsed)
          return `Valid · till ${formatted}`
        }
      }
      return 'Valid'
    }
    case 'unrecorded':
      return 'No expiry date'
  }
}
