import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { useOrganization } from '@/features/workspace/workspace-context'

import {
  type CreateDriverInput,
  type UpdateDriverInput,
  createDriver,
  deleteDriver,
  fetchDrivers,
  setDriverArchived,
  updateDriver,
} from './api'

export const driverKeys = {
  all: (organizationId: string) => ['organization', organizationId, 'drivers'] as const,
  list: (organizationId: string, includeArchived: boolean) =>
    ['organization', organizationId, 'drivers', 'list', includeArchived] as const,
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
