import {
  type QueryClient,
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'

import { useOrganization } from '@/features/workspace/workspace-context'

import {
  type CreateDriverInput,
  type DriversPageQuery,
  type UpdateDriverInput,
  createDriver,
  deleteDriver,
  fetchDriver,
  fetchDriverConflicts,
  fetchDrivers,
  fetchDriversPage,
  setDriverArchived,
  updateDriver,
} from './api'

export const driverKeys = {
  all: (organizationId: string) => ['organization', organizationId, 'drivers'] as const,
  list: (organizationId: string, includeArchived: boolean) =>
    ['organization', organizationId, 'drivers', 'list', includeArchived] as const,
  detail: (organizationId: string, driverId: string) =>
    ['organization', organizationId, 'drivers', 'detail', driverId] as const,
  paged: (organizationId: string, query: Omit<DriversPageQuery, 'organizationId'>) =>
    ['organization', organizationId, 'drivers', 'paged', query] as const,
  conflicts: (organizationId: string, from: string, to: string, excludeRentalId?: string) =>
    [
      'organization',
      organizationId,
      'drivers',
      'conflicts',
      from,
      to,
      excludeRentalId ?? null,
    ] as const,
}

function invalidateDrivers(client: QueryClient, organizationId: string): Promise<void> {
  return client.invalidateQueries({ queryKey: driverKeys.all(organizationId) }).then(() => {})
}

export function useDrivers(includeArchived = false) {
  const organization = useOrganization()
  return useQuery({
    queryKey: driverKeys.list(organization.id, includeArchived),
    queryFn: () => fetchDrivers(organization.id, includeArchived),
    staleTime: 30_000,
  })
}

export function useDriverConflicts(
  from: string | null,
  to: string | null,
  excludeRentalId?: string,
) {
  const organization = useOrganization()
  return useQuery({
    queryKey: driverKeys.conflicts(organization.id, from ?? '', to ?? '', excludeRentalId),
    queryFn: () => fetchDriverConflicts(organization.id, from!, to!, excludeRentalId),
    enabled: Boolean(from && to && new Date(to) > new Date(from)),
    staleTime: 15_000,
  })
}

export function useDriver(driverId: string | undefined) {
  const organization = useOrganization()
  return useQuery({
    queryKey: driverKeys.detail(organization.id, driverId ?? 'none'),
    queryFn: () => fetchDriver(driverId!),
    enabled: Boolean(driverId),
    retry: false,
  })
}

export function useDriverPage(query: Omit<DriversPageQuery, 'organizationId'>) {
  const organization = useOrganization()
  return useQuery({
    queryKey: driverKeys.paged(organization.id, query),
    queryFn: () => fetchDriversPage({ ...query, organizationId: organization.id }),
    placeholderData: keepPreviousData,
    staleTime: 20_000,
  })
}

export function useCreateDriver() {
  const organization = useOrganization()
  const client = useQueryClient()

  return useMutation({
    mutationFn: (input: Omit<CreateDriverInput, 'organizationId'>) =>
      createDriver({ ...input, organizationId: organization.id }),
    onSuccess: () => invalidateDrivers(client, organization.id),
  })
}

export function useUpdateDriver() {
  const organization = useOrganization()
  const client = useQueryClient()

  return useMutation({
    mutationFn: ({ driverId, input }: { driverId: string; input: UpdateDriverInput }) =>
      updateDriver(driverId, input),
    onSuccess: () => invalidateDrivers(client, organization.id),
  })
}

export function useSetDriverArchived() {
  const organization = useOrganization()
  const client = useQueryClient()

  return useMutation({
    mutationFn: ({ driverId, archived }: { driverId: string; archived: boolean }) =>
      setDriverArchived(driverId, archived),
    onSuccess: () => invalidateDrivers(client, organization.id),
  })
}

export function useDeleteDriver() {
  const organization = useOrganization()
  const client = useQueryClient()

  return useMutation({
    mutationFn: (driverId: string) => deleteDriver(driverId),
    onSuccess: () => invalidateDrivers(client, organization.id),
  })
}
