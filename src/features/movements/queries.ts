import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { useOrganization } from '@/features/workspace/workspace-context'

import {
  type CreateVehicleMovementInput,
  type MovementQuery,
  type UpdateVehicleMovementInput,
  createVehicleMovement,
  deleteVehicleMovement,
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
}

export function useVehicleMovementsPage(query: Omit<MovementQuery, 'organizationId'>) {
  const organization = useOrganization()
  return useQuery({
    queryKey: movementKeys.paged(organization.id, query),
    queryFn: () => fetchVehicleMovementsPage({ ...query, organizationId: organization.id }),
    placeholderData: keepPreviousData,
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

export function useCreateVehicleMovement() {
  const organization = useOrganization()
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: Omit<CreateVehicleMovementInput, 'organizationId'>) =>
      createVehicleMovement({ ...input, organizationId: organization.id }),
    onSuccess: () => client.invalidateQueries({ queryKey: movementKeys.all(organization.id) }),
  })
}

export function useUpdateVehicleMovement() {
  const organization = useOrganization()
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: UpdateVehicleMovementInput) => updateVehicleMovement(input),
    onSuccess: () => client.invalidateQueries({ queryKey: movementKeys.all(organization.id) }),
  })
}

export function useDeleteVehicleMovement() {
  const organization = useOrganization()
  const client = useQueryClient()
  return useMutation({
    mutationFn: (movementId: string) => deleteVehicleMovement(movementId),
    onSuccess: () => client.invalidateQueries({ queryKey: movementKeys.all(organization.id) }),
  })
}
