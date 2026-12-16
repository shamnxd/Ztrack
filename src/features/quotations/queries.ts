import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { useOrganization } from '@/features/workspace/workspace-context'
import { queryKeys } from '@/lib/query/keys'

import {
  type CreateQuotationInput,
  type UpdateQuotationInput,
  type UpdateQuotationSettingsInput,
  createQuotation,
  deleteQuotation,
  fetchQuotation,
  fetchQuotationVehicleOptions,
  fetchQuotations,
  markQuotationConverted,
  updateQuotation,
  updateQuotationSettings,
} from './api'

export const quotationKeys = {
  all: (organizationId: string) => ['organization', organizationId, 'quotations'] as const,
  list: (organizationId: string, search?: string) =>
    ['organization', organizationId, 'quotations', 'list', search ?? ''] as const,
  detail: (organizationId: string, id: string) =>
    ['organization', organizationId, 'quotations', 'detail', id] as const,
  vehicles: (organizationId: string) =>
    ['organization', organizationId, 'quotations', 'vehicles'] as const,
}

export function useQuotationVehicleOptions() {
  const organization = useOrganization()
  return useQuery({
    queryKey: quotationKeys.vehicles(organization.id),
    queryFn: () => fetchQuotationVehicleOptions(organization.id),
    staleTime: 60_000,
  })
}

export function useQuotations(search?: string) {
  const organization = useOrganization()
  return useQuery({
    queryKey: quotationKeys.list(organization.id, search),
    queryFn: () => fetchQuotations(organization.id, search),
  })
}

export function useQuotation(id: string | undefined) {
  const organization = useOrganization()
  return useQuery({
    queryKey: quotationKeys.detail(organization.id, id ?? ''),
    queryFn: () => fetchQuotation(id!),
    enabled: Boolean(id),
  })
}

export function useCreateQuotation() {
  const organization = useOrganization()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: Omit<CreateQuotationInput, 'organization_id'>) =>
      createQuotation({ ...input, organization_id: organization.id }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: quotationKeys.all(organization.id) }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.organizationSettings(organization.id),
        }),
      ])
    },
  })
}

export function useUpdateQuotation() {
  const organization = useOrganization()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateQuotationInput }) =>
      updateQuotation(id, input),
    onSuccess: async (updated) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: quotationKeys.all(organization.id) }),
        queryClient.invalidateQueries({
          queryKey: quotationKeys.detail(organization.id, updated.id),
        }),
      ])
    },
  })
}

export function useMarkQuotationConverted() {
  const organization = useOrganization()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ id, rentalId }: { id: string; rentalId: string }) =>
      markQuotationConverted(id, rentalId),
    onSuccess: async (updated) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: quotationKeys.all(organization.id) }),
        queryClient.invalidateQueries({
          queryKey: quotationKeys.detail(organization.id, updated.id),
        }),
      ])
    },
  })
}

export function useDeleteQuotation() {
  const organization = useOrganization()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (id: string) => deleteQuotation(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: quotationKeys.all(organization.id) })
    },
  })
}

export function useUpdateQuotationSettings() {
  const organization = useOrganization()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: Omit<UpdateQuotationSettingsInput, 'organization_id'>) =>
      updateQuotationSettings({ ...input, organization_id: organization.id }),
    onSuccess: async (updatedSettings) => {
      queryClient.setQueryData(queryKeys.organizationSettings(organization.id), updatedSettings)
      await queryClient.invalidateQueries({
        queryKey: queryKeys.organizationSettings(organization.id),
      })
    },
  })
}
