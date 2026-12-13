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
  Driver,
  DriverConflictRow,
  DriverStatus,
  DriverType,
  TablesInsert,
  TablesUpdate,
} from '@/types/database'

export interface CreateDriverInput {
  readonly organizationId: string
  readonly fullName: string
  readonly nameAr?: string | null
  readonly dateOfBirth: string | null
  readonly phone: string | null
  readonly email: string | null
  readonly driverType: DriverType
  readonly status: DriverStatus
  readonly defaultVehicleId: string | null
  readonly licenseNumber: string | null
  readonly licenseClass: string | null
  readonly licenseCountry: string | null
  readonly licenseIssuedOn: string | null
  readonly licenseExpiresOn: string | null
  readonly commercialPermitNumber: string | null
  readonly commercialPermitExpiresOn: string | null
  readonly currency: string
  readonly dailyAllowanceMinor: number
  readonly notes: string | null
}

export type UpdateDriverInput = Omit<CreateDriverInput, 'organizationId'>

export async function fetchDrivers(
  organizationId: string,
  includeArchived = false,
): Promise<Driver[]> {
  let request = getSupabaseClient()
    .from('drivers')
    .select('*')
    .eq('organization_id', organizationId)
    .order('full_name', { ascending: true })

  if (!includeArchived) {
    request = request.is('archived_at', null)
  }

  const { data, error } = await request
  if (error) throw toAppError(error)
  return data ?? []
}

export async function fetchDriverConflicts(
  organizationId: string,
  from: string,
  to: string,
  excludeRentalId?: string,
): Promise<DriverConflictRow[]> {
  const { data, error } = await getSupabaseClient().rpc('driver_conflicts_between', {
    p_organization_id: organizationId,
    p_from: from,
    p_to: to,
    p_exclude_rental_id: excludeRentalId ?? null,
  })
  if (error) throw toAppError(error)
  return data ?? []
}

export interface DriversPageQuery {
  readonly organizationId: string
  readonly includeArchived?: boolean
  readonly search?: string
  readonly driverType?: '' | DriverType
  readonly status?: '' | DriverStatus | 'expiring'
  /** Inclusive upper ISO date (today + 30d in agency tz) when `status === 'expiring'`. */
  readonly expiringOnOrBefore?: string
  readonly page?: number
  readonly pageSize?: number
}

export async function fetchDriversPage(query: DriversPageQuery): Promise<PagedResult<Driver>> {
  const { page, pageSize, from, to } = resolvePaginationRange(query.page, query.pageSize)
  let request = getSupabaseClient()
    .from('drivers')
    .select('*', { count: 'exact' })
    .eq('organization_id', query.organizationId)

  if (!query.includeArchived) {
    request = request.is('archived_at', null)
  }

  if (query.driverType) {
    request = request.eq('driver_type', query.driverType)
  }

  if (query.status === 'expiring') {
    if (query.expiringOnOrBefore) {
      request = request
        .not('license_expires_on', 'is', null)
        .lte('license_expires_on', query.expiringOnOrBefore)
    }
  } else if (query.status) {
    request = request.eq('status', query.status)
  }

  const search = escapeForOrFilter(query.search ?? '')
  if (search.length > 0) {
    const pattern = `%${search}%`
    const normalized = normalizeArabicSearch(search)
    request = request.or(
      [
        `full_name.ilike.${pattern}`,
        `name_ar.ilike.${pattern}`,
        ...(normalized ? [`name_search_normalized.ilike.%${normalized}%`] : []),
        `phone.ilike.${pattern}`,
        `license_number.ilike.${pattern}`,
      ].join(','),
    )
  }

  const { data, error, count } = await request
    .order('full_name', { ascending: true })
    .order('id', { ascending: true })
    .range(from, to)

  if (error) throw toAppError(error)
  return buildPagedResult(data ?? [], count, page, pageSize)
}

export async function fetchDriver(driverId: string): Promise<Driver> {
  const { data, error } = await getSupabaseClient()
    .from('drivers')
    .select('*')
    .eq('id', driverId)
    .single()

  if (error) throw toAppError(error)
  return data
}

export async function createDriver(input: CreateDriverInput): Promise<Driver> {
  const payload: TablesInsert<'drivers'> = {
    organization_id: input.organizationId,
    full_name: input.fullName,
    name_ar: input.nameAr ?? null,
    date_of_birth: input.dateOfBirth,
    phone: input.phone,
    email: input.email,
    driver_type: input.driverType,
    status: input.status,
    default_vehicle_id: input.defaultVehicleId,
    license_number: input.licenseNumber,
    license_class: input.licenseClass,
    license_country: input.licenseCountry,
    license_issued_on: input.licenseIssuedOn,
    license_expires_on: input.licenseExpiresOn,
    commercial_permit_number: input.commercialPermitNumber,
    commercial_permit_expires_on: input.commercialPermitExpiresOn,
    currency: input.currency,
    daily_allowance_minor: input.dailyAllowanceMinor,
    notes: input.notes,
  }

  const { data, error } = await getSupabaseClient()
    .from('drivers')
    .insert(payload)
    .select('*')
    .single()
  if (error) throw toAppError(error)
  return data
}

export async function updateDriver(driverId: string, input: UpdateDriverInput): Promise<Driver> {
  const payload: TablesUpdate<'drivers'> = {
    full_name: input.fullName,
    name_ar: input.nameAr ?? null,
    date_of_birth: input.dateOfBirth,
    phone: input.phone,
    email: input.email,
    driver_type: input.driverType,
    status: input.status,
    default_vehicle_id: input.defaultVehicleId,
    license_number: input.licenseNumber,
    license_class: input.licenseClass,
    license_country: input.licenseCountry,
    license_issued_on: input.licenseIssuedOn,
    license_expires_on: input.licenseExpiresOn,
    commercial_permit_number: input.commercialPermitNumber,
    commercial_permit_expires_on: input.commercialPermitExpiresOn,
    currency: input.currency,
    daily_allowance_minor: input.dailyAllowanceMinor,
    notes: input.notes,
  }

  const { data, error } = await getSupabaseClient()
    .from('drivers')
    .update(payload)
    .eq('id', driverId)
    .select('*')
    .single()

  if (error) throw toAppError(error)
  return data
}

export async function setDriverArchived(driverId: string, archived: boolean): Promise<Driver> {
  const { data, error } = await getSupabaseClient()
    .from('drivers')
    .update({ archived_at: archived ? new Date().toISOString() : null })
    .eq('id', driverId)
    .select('*')
    .single()

  if (error) throw toAppError(error)
  return data
}

export async function deleteDriver(driverId: string): Promise<void> {
  const { error } = await getSupabaseClient().from('drivers').delete().eq('id', driverId)
  if (error) throw toAppError(error)
}
