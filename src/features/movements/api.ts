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
  TablesUpdate,
  VehicleMovement,
  VehicleMovementStatus,
  VehicleMovementType,
} from '@/types/database'

export interface MovementQuery {
  readonly organizationId: string
  readonly vehicleId?: string
  readonly status?: VehicleMovementStatus | 'all'
  readonly movementType?: VehicleMovementType | 'all'
  readonly search?: string
  readonly page?: number
  readonly pageSize?: number
}

export async function fetchVehicleMovementsPage(
  query: MovementQuery,
): Promise<PagedResult<VehicleMovement>> {
  const { page, pageSize, from, to } = resolvePaginationRange(query.page, query.pageSize)
  let request = getSupabaseClient()
    .from('vehicle_movements')
    .select('*', { count: 'exact' })
    .eq('organization_id', query.organizationId)

  if (query.vehicleId) {
    request = request.eq('vehicle_id', query.vehicleId)
  }
  if (query.status && query.status !== 'all') {
    request = request.eq('status', query.status)
  }
  if (query.movementType && query.movementType !== 'all') {
    request = request.eq('movement_type', query.movementType)
  }

  const search = escapeForOrFilter(query.search ?? '')
  if (search.length > 0) {
    const pattern = `%${search}%`
    const normalized = normalizeArabicSearch(search)
    request = request.or(
      [
        `operator_name.ilike.${pattern}`,
        `purpose.ilike.${pattern}`,
        ...(normalized ? [`operator_search_normalized.ilike.%${normalized}%`] : []),
        `operator_phone.ilike.${pattern}`,
      ].join(','),
    )
  }

  const { data, error, count } = await request
    .order('started_at', { ascending: false })
    .order('created_at', { ascending: false })
    .range(from, to)

  if (error) throw toAppError(error)
  return buildPagedResult(data ?? [], count, page, pageSize)
}

export async function fetchVehicleMovementsForMatching(
  organizationId: string,
  vehicleId: string,
): Promise<VehicleMovement[]> {
  const { data, error } = await getSupabaseClient()
    .from('vehicle_movements')
    .select('*')
    .eq('organization_id', organizationId)
    .eq('vehicle_id', vehicleId)
    .neq('status', 'cancelled')
    .order('started_at', { ascending: false })
    .limit(100)

  if (error) throw toAppError(error)
  return data ?? []
}

export async function fetchOpenVehicleMovement(
  organizationId: string,
  vehicleId: string,
): Promise<VehicleMovement | null> {
  const { data, error } = await getSupabaseClient()
    .from('vehicle_movements')
    .select('*')
    .eq('organization_id', organizationId)
    .eq('vehicle_id', vehicleId)
    .eq('status', 'out')
    .order('started_at', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (error) throw toAppError(error)
  return data
}

export interface CreateVehicleMovementInput {
  readonly organizationId: string
  readonly vehicleId: string
  readonly driverId: string | null
  readonly operatorName: string
  readonly operatorPhone: string | null
  readonly movementType: VehicleMovementType
  readonly status: VehicleMovementStatus
  readonly startedAt: string
  readonly endedAt: string | null
  readonly odometerOut: number | null
  readonly odometerIn: number | null
  readonly fuelOut: number | null
  readonly fuelIn: number | null
  readonly purpose: string | null
  readonly notes: string | null
}

export async function createVehicleMovement(
  input: CreateVehicleMovementInput,
): Promise<VehicleMovement> {
  const { data, error } = await getSupabaseClient()
    .from('vehicle_movements')
    .insert({
      organization_id: input.organizationId,
      vehicle_id: input.vehicleId,
      driver_id: input.driverId,
      operator_name: input.operatorName,
      operator_phone: input.operatorPhone,
      movement_type: input.movementType,
      status: input.status,
      started_at: input.startedAt,
      ended_at: input.endedAt,
      odometer_out: input.odometerOut,
      odometer_in: input.odometerIn,
      fuel_out: input.fuelOut,
      fuel_in: input.fuelIn,
      purpose: input.purpose,
      notes: input.notes,
    })
    .select('*')
    .single()

  if (error) throw toAppError(error)
  return data
}

export interface UpdateVehicleMovementInput {
  readonly movementId: string
  readonly vehicleId?: string
  readonly driverId?: string | null
  readonly operatorName?: string
  readonly operatorPhone?: string | null
  readonly movementType?: VehicleMovementType
  readonly status?: VehicleMovementStatus
  readonly startedAt?: string
  readonly endedAt?: string | null
  readonly odometerOut?: number | null
  readonly odometerIn?: number | null
  readonly fuelOut?: number | null
  readonly fuelIn?: number | null
  readonly purpose?: string | null
  readonly notes?: string | null
}

export async function updateVehicleMovement(
  input: UpdateVehicleMovementInput,
): Promise<VehicleMovement> {
  const patch: TablesUpdate<'vehicle_movements'> = {}
  if (input.vehicleId !== undefined) patch.vehicle_id = input.vehicleId
  if (input.driverId !== undefined) patch.driver_id = input.driverId
  if (input.operatorName !== undefined) patch.operator_name = input.operatorName
  if (input.operatorPhone !== undefined) patch.operator_phone = input.operatorPhone
  if (input.movementType !== undefined) patch.movement_type = input.movementType
  if (input.status !== undefined) patch.status = input.status
  if (input.startedAt !== undefined) patch.started_at = input.startedAt
  if (input.endedAt !== undefined) patch.ended_at = input.endedAt
  if (input.odometerOut !== undefined) patch.odometer_out = input.odometerOut
  if (input.odometerIn !== undefined) patch.odometer_in = input.odometerIn
  if (input.fuelOut !== undefined) patch.fuel_out = input.fuelOut
  if (input.fuelIn !== undefined) patch.fuel_in = input.fuelIn
  if (input.purpose !== undefined) patch.purpose = input.purpose
  if (input.notes !== undefined) patch.notes = input.notes

  const { data, error } = await getSupabaseClient()
    .from('vehicle_movements')
    .update(patch)
    .eq('id', input.movementId)
    .select('*')
    .single()

  if (error) throw toAppError(error)
  return data
}

export async function fetchVehicleMovement(movementId: string): Promise<VehicleMovement> {
  const { data, error } = await getSupabaseClient()
    .from('vehicle_movements')
    .select('*')
    .eq('id', movementId)
    .single()

  if (error) throw toAppError(error)
  return data
}

export async function deleteVehicleMovement(movementId: string): Promise<void> {
  const { error } = await getSupabaseClient()
    .from('vehicle_movements')
    .delete()
    .eq('id', movementId)
  if (error) throw toAppError(error)
}
