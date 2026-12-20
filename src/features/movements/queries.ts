import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query'

import { rentalKeys } from '@/features/rentals/queries'
import { vehicleKeys } from '@/features/vehicles/queries'
import { useOrganization } from '@/features/workspace/workspace-context'

import {
  type CreateVehicleMovementInput,
  type MovementQuery,
  type UpdateVehicleMovementInput,
  createVehicleMovement,
  deleteVehicleMovement,
  fetchOpenVehicleMovement,
  fetchVehicleMovement,
  fetchVehicleMovementsForMatching,
  fetchVehicleMovementsPage,
  updateVehicleMovement,
} from './api'

export const movementKeys = {
  all: (organizationId: string) => ['organization', organizationId, 'movements'] as const,
  paged: (organizationId: string, query: Omit<MovementQuery, 'organizationId'>) =>
    ['organization', organizationId, 'movements', 'paged', query] as const,
  matching: (organizationId: string, vehicleId: string) =>
    ['organization', organizationId, 'movements', 'matching', vehicleId] as const,
  openForVehicle: (organizationId: string, vehicleId: string) =>
    ['organization', organizationId, 'movements', 'open', vehicleId] as const,
  detail: (organizationId: string, movementId: string) =>
    ['organization', organizationId, 'movements', 'detail', movementId] as const,
}

export function useVehicleMovementsPage(
  query: Omit<MovementQuery, 'organizationId'>,
  enabled = true,
) {
  const organization = useOrganization()
  return useQuery({
    queryKey: movementKeys.paged(organization.id, query),
    queryFn: () => fetchVehicleMovementsPage({ ...query, organizationId: organization.id }),
    placeholderData: keepPreviousData,
    enabled,
  })
}

export function useVehicleMovementsForMatching(vehicleId: string | undefined) {
  const organization = useOrganization()
  return useQuery({
    queryKey: movementKeys.matching(organization.id, vehicleId ?? 'none'),
    queryFn: () => fetchVehicleMovementsForMatching(organization.id, vehicleId!),
    enabled: Boolean(vehicleId),
  })
}

export function useOpenVehicleMovement(vehicleId: string | undefined, enabled = true) {
  const organization = useOrganization()
  return useQuery({
    queryKey: movementKeys.openForVehicle(organization.id, vehicleId ?? 'none'),
    queryFn: () => fetchOpenVehicleMovement(organization.id, vehicleId!),
    enabled: Boolean(vehicleId) && enabled,
  })
}

export function useVehicleMovement(movementId: string | undefined) {
  const organization = useOrganization()
  return useQuery({
    queryKey: movementKeys.detail(organization.id, movementId ?? 'none'),
    queryFn: () => fetchVehicleMovement(movementId!),
    enabled: Boolean(movementId),
  })
}

async function invalidateMovementDependents(client: QueryClient, organizationId: string) {
  await Promise.all([
    client.invalidateQueries({ queryKey: movementKeys.all(organizationId) }),
    client.invalidateQueries({ queryKey: vehicleKeys.all(organizationId) }),
    client.invalidateQueries({ queryKey: ['organization', organizationId, 'vehicle-options'] }),
    client.invalidateQueries({ queryKey: rentalKeys.all(organizationId) }),
    client.invalidateQueries({
      predicate: (query) =>
        query.queryKey[0] === 'organization' &&
        query.queryKey[1] === organizationId &&
        query.queryKey[4] === 'notifications',
    }),
  ])
}

export function useCreateVehicleMovement() {
  const organization = useOrganization()
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: Omit<CreateVehicleMovementInput, 'organizationId'>) =>
      createVehicleMovement({ ...input, organizationId: organization.id }),
    onSuccess: () => invalidateMovementDependents(client, organization.id),
  })
}

export function useUpdateVehicleMovement() {
  const organization = useOrganization()
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: UpdateVehicleMovementInput) => updateVehicleMovement(input),
    onSuccess: () => invalidateMovementDependents(client, organization.id),
  })
}

export function useDeleteVehicleMovement() {
  const organization = useOrganization()
  const client = useQueryClient()
  return useMutation({
    mutationFn: (movementId: string) => deleteVehicleMovement(movementId),
    onSuccess: () => invalidateMovementDependents(client, organization.id),
  })
}
