import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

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
