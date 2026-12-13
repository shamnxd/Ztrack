import {
  type QueryClient,
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'

import { rentalKeys } from '@/features/rentals/queries'
import { useOrganization } from '@/features/workspace/workspace-context'
import type { TollAndFine } from '@/types/database'

import {
  type SaveTollFineInput,
  type TollsPageQuery,
  billTollFineToRental,
  createTollOrFine,
  deleteTollOrFine,
  fetchTollOrFine,
  fetchTollsAndFines,
  fetchTollsPage,
  fetchVehicleRentalsForMatching,
  updateTollOrFine,
} from './api'

export const tollKeys = {
  all: (organizationId: string) => ['organization', organizationId, 'tolls'] as const,
  detail: (organizationId: string, recordId: string) =>
    ['organization', organizationId, 'tolls', 'detail', recordId] as const,
  paged: (organizationId: string, query: Omit<TollsPageQuery, 'organizationId'>) =>
    ['organization', organizationId, 'tolls', 'paged', query] as const,
  vehicleRentals: (organizationId: string, vehicleId: string) =>
    ['organization', organizationId, 'tolls', 'vehicle-rentals', vehicleId] as const,
}

function invalidateTolls(client: QueryClient, organizationId: string): Promise<void> {
  return client.invalidateQueries({ queryKey: tollKeys.all(organizationId) })
}

export function useTollsAndFines() {
  const organization = useOrganization()
  return useQuery({
    queryKey: tollKeys.all(organization.id),
    queryFn: () => fetchTollsAndFines(organization.id),
    staleTime: 20_000,
  })
}

export function useTollOrFine(recordId: string | undefined) {
  const organization = useOrganization()
  return useQuery({
    queryKey: tollKeys.detail(organization.id, recordId ?? 'none'),
    queryFn: () => fetchTollOrFine(recordId!),
    enabled: Boolean(recordId),
    retry: false,
  })
}

export function useTollsPage(query: Omit<TollsPageQuery, 'organizationId'>) {
  const organization = useOrganization()
  return useQuery({
    queryKey: tollKeys.paged(organization.id, query),
    queryFn: () => fetchTollsPage({ ...query, organizationId: organization.id }),
    placeholderData: keepPreviousData,
    staleTime: 20_000,
  })
}

export function useVehicleRentalsForMatching(vehicleId: string | undefined) {
  const organization = useOrganization()
  return useQuery({
    queryKey: tollKeys.vehicleRentals(organization.id, vehicleId ?? 'none'),
    queryFn: () => fetchVehicleRentalsForMatching(organization.id, vehicleId!),
    enabled: Boolean(vehicleId),
    staleTime: 15_000,
  })
}

export function useCreateTollOrFine() {
  const organization = useOrganization()
  const client = useQueryClient()

  return useMutation({
    mutationFn: (input: SaveTollFineInput) => createTollOrFine(organization.id, input),
    onSuccess: () => invalidateTolls(client, organization.id),
  })
}

export function useUpdateTollOrFine() {
  const organization = useOrganization()
  const client = useQueryClient()

  return useMutation({
    mutationFn: ({ recordId, input }: { recordId: string; input: SaveTollFineInput }) =>
      updateTollOrFine(recordId, input),
    onSuccess: () => invalidateTolls(client, organization.id),
  })
}

export function useBillTollToRental() {
  const organization = useOrganization()
  const client = useQueryClient()

  return useMutation({
    mutationFn: ({ record, rentalId }: { record: TollAndFine; rentalId: string }) =>
      billTollFineToRental(organization.id, record, rentalId),
    onSuccess: () =>
      Promise.all([
        invalidateTolls(client, organization.id),
        client.invalidateQueries({ queryKey: rentalKeys.all(organization.id) }),
        client.invalidateQueries({ queryKey: ['organization', organization.id, 'finance'] }),
      ]),
  })
}

export function useDeleteTollOrFine() {
  const organization = useOrganization()
  const client = useQueryClient()

  return useMutation({
    mutationFn: (recordId: string) => deleteTollOrFine(recordId),
    onSuccess: () => invalidateTolls(client, organization.id),
  })
}
