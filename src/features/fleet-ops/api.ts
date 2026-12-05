import { getSupabaseClient } from '@/lib/supabase/client'
import { toAppError } from '@/lib/supabase/errors'
import type {
  MaintenanceRecord,
  MaintenanceServiceType,
  MaintenanceStatus,
  TablesInsert,
  TablesUpdate,
  VehicleDocument,
} from '@/types/database'

export interface SaveMaintenanceInput {
  readonly vehicleId: string
  readonly vendorId: string | null
  readonly serviceType: MaintenanceServiceType
  readonly status: MaintenanceStatus
  readonly title: string
  readonly description: string | null
  readonly workshopName: string | null
  readonly scheduledOn: string | null
  readonly completedOn: string | null
  readonly odometerKm: number | null
  readonly nextServiceOn: string | null
  readonly nextServiceOdometerKm: number | null
  readonly currency: string
  readonly estimatedCostMinor: number
  readonly actualCostMinor: number
  readonly notes: string | null
}

export async function fetchMaintenanceRecords(
  organizationId: string,
): Promise<MaintenanceRecord[]> {
  const { data, error } = await getSupabaseClient()
    .from('maintenance_records')
    .select('*')
    .eq('organization_id', organizationId)
    .order('created_at', { ascending: false })

  if (error) throw toAppError(error)
  return data ?? []
}

export async function createMaintenanceRecord(
  organizationId: string,
  input: SaveMaintenanceInput,
): Promise<MaintenanceRecord> {
  const payload: TablesInsert<'maintenance_records'> = {
    organization_id: organizationId,
    vehicle_id: input.vehicleId,
    vendor_id: input.vendorId,
    service_type: input.serviceType,
    status: input.status,
    title: input.title,
    description: input.description,
    workshop_name: input.workshopName,
    scheduled_on: input.scheduledOn,
    completed_on: input.completedOn,
    odometer_km: input.odometerKm,
    next_service_on: input.nextServiceOn,
    next_service_odometer_km: input.nextServiceOdometerKm,
    currency: input.currency,
    estimated_cost_minor: input.estimatedCostMinor,
    actual_cost_minor: input.actualCostMinor,
    notes: input.notes,
  }

  const { data, error } = await getSupabaseClient()
    .from('maintenance_records')
    .insert(payload)
    .select('*')
    .single()

  if (error) throw toAppError(error)
  return data
}

export async function updateMaintenanceRecord(
  recordId: string,
  input: SaveMaintenanceInput,
): Promise<MaintenanceRecord> {
  const payload: TablesUpdate<'maintenance_records'> = {
    vehicle_id: input.vehicleId,
    vendor_id: input.vendorId,
    service_type: input.serviceType,
    status: input.status,
    title: input.title,
    description: input.description,
    workshop_name: input.workshopName,
    scheduled_on: input.scheduledOn,
    completed_on: input.completedOn,
    odometer_km: input.odometerKm,
    next_service_on: input.nextServiceOn,
    next_service_odometer_km: input.nextServiceOdometerKm,
    currency: input.currency,
    estimated_cost_minor: input.estimatedCostMinor,
    actual_cost_minor: input.actualCostMinor,
    notes: input.notes,
  }

  const { data, error } = await getSupabaseClient()
    .from('maintenance_records')
    .update(payload)
    .eq('id', recordId)
    .select('*')
    .single()

  if (error) throw toAppError(error)
  return data
}

export async function deleteMaintenanceRecord(recordId: string): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('maintenance_records')
    .delete()
    .eq('id', recordId)
  if (error) throw toAppError(error)
}

export async function fetchAllVehicleDocuments(organizationId: string): Promise<VehicleDocument[]> {
  const { data, error } = await getSupabaseClient()
    .from('vehicle_documents')
    .select('*')
    .eq('organization_id', organizationId)
    .order('expires_on', { ascending: true, nullsFirst: false })

  if (error) throw toAppError(error)
  return data ?? []
}
