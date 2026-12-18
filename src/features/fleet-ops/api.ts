import { normalizeArabicSearch } from '@/lib/i18n/arabic'
import { getSupabaseClient } from '@/lib/supabase/client'
import { toAppError } from '@/lib/supabase/errors'
import {
  type PagedResult,
  buildPagedResult,
  escapeForOrFilter,
  resolvePaginationRange,
} from '@/lib/supabase/pagination'
import type {
  MaintenanceRecord,
  MaintenanceServiceComponent,
  MaintenanceServiceType,
  MaintenanceStatus,
  TablesInsert,
  TablesUpdate,
  VehicleDocument,
} from '@/types/database'

export interface SaveMaintenanceInput {
  readonly vehicleId: string
  readonly vendorId: string | null
  readonly componentId?: string | null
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

export interface MaintenancePageQuery {
  readonly organizationId: string
  readonly search?: string
  readonly status?: '' | MaintenanceStatus
  readonly serviceType?: '' | MaintenanceServiceType
  readonly componentId?: string
  readonly vehicleId?: string
  readonly page?: number
  readonly pageSize?: number
}

async function findMatchingVehicleIds(organizationId: string, term: string): Promise<string[]> {
  const pattern = `%${term}%`
  const { data, error } = await getSupabaseClient()
    .from('vehicles')
    .select('id')
    .eq('organization_id', organizationId)
    .or(`registration_plate.ilike.${pattern},make.ilike.${pattern},model.ilike.${pattern}`)
    .limit(200)

  if (error) throw toAppError(error)
  return (data ?? []).map((v) => v.id)
}

export async function fetchMaintenancePage(
  query: MaintenancePageQuery,
): Promise<PagedResult<MaintenanceRecord>> {
  const { page, pageSize, from, to } = resolvePaginationRange(query.page, query.pageSize)
  let request = getSupabaseClient()
    .from('maintenance_records')
    .select('*', { count: 'exact' })
    .eq('organization_id', query.organizationId)

  if (query.status) {
    request = request.eq('status', query.status)
  }
  if (query.serviceType) {
    request = request.eq('service_type', query.serviceType)
  }
  if (query.componentId) {
    request = request.eq('component_id', query.componentId)
  }
  if (query.vehicleId) {
    request = request.eq('vehicle_id', query.vehicleId)
  }

  const search = escapeForOrFilter(query.search ?? '')
  if (search.length > 0) {
    const pattern = `%${search}%`
    const normalized = normalizeArabicSearch(search)
    const clauses = [`title.ilike.${pattern}`, `workshop_name.ilike.${pattern}`]
    if (normalized && normalized !== search.toLowerCase()) {
      const np = `%${normalized}%`
      clauses.push(`title.ilike.${np}`, `workshop_name.ilike.${np}`)
    }
    const matchedVehicles = await findMatchingVehicleIds(query.organizationId, search)
    if (matchedVehicles.length > 0) {
      clauses.push(`vehicle_id.in.(${matchedVehicles.join(',')})`)
    }
    request = request.or(clauses.join(','))
  }

  const { data, error, count } = await request
    .order('created_at', { ascending: false })
    .order('id', { ascending: true })
    .range(from, to)

  if (error) throw toAppError(error)
  return buildPagedResult(data ?? [], count, page, pageSize)
}

export async function fetchMaintenanceRecord(recordId: string): Promise<MaintenanceRecord> {
  const { data, error } = await getSupabaseClient()
    .from('maintenance_records')
    .select('*')
    .eq('id', recordId)
    .single()

  if (error) throw toAppError(error)
  return data
}

export async function createMaintenanceRecord(
  organizationId: string,
  input: SaveMaintenanceInput,
): Promise<MaintenanceRecord> {
  const payload: TablesInsert<'maintenance_records'> = {
    organization_id: organizationId,
    vehicle_id: input.vehicleId,
    vendor_id: input.vendorId,
    component_id: input.componentId ?? null,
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
    component_id: input.componentId ?? null,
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

export async function fetchServiceComponents(
  organizationId: string,
): Promise<MaintenanceServiceComponent[]> {
  const { data, error } = await getSupabaseClient()
    .from('maintenance_service_components')
    .select('*')
    .eq('organization_id', organizationId)
    .order('name', { ascending: true })

  if (error) throw toAppError(error)
  return data ?? []
}

export interface SaveServiceComponentInput {
  readonly name: string
  readonly baseServiceType: MaintenanceServiceType
  readonly intervalKm: number | null
}

export async function createServiceComponent(
  organizationId: string,
  input: SaveServiceComponentInput,
): Promise<MaintenanceServiceComponent> {
  const { data, error } = await getSupabaseClient()
    .from('maintenance_service_components')
    .insert({
      organization_id: organizationId,
      name: input.name,
      base_service_type: input.baseServiceType,
      interval_km: input.intervalKm,
    })
    .select('*')
    .single()

  if (error) throw toAppError(error)
  return data
}

export async function deleteServiceComponent(componentId: string): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('maintenance_service_components')
    .delete()
    .eq('id', componentId)

  if (error) throw toAppError(error)
}
