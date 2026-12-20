import {
  type QueryClient,
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'

import { updateVehicleDocument } from '@/features/vehicles/api'
import { vehicleKeys } from '@/features/vehicles/queries'
import { useOrganization } from '@/features/workspace/workspace-context'

import {
  type MaintenancePageQuery,
  type SaveMaintenanceInput,
  type SaveServiceComponentInput,
  createMaintenanceRecord,
  createServiceComponent,
  deleteMaintenanceRecord,
  deleteServiceComponent,
  fetchAllVehicleDocuments,
  fetchMaintenancePage,
  fetchMaintenanceRecord,
  fetchMaintenanceRecords,
  fetchServiceComponents,
  updateMaintenanceRecord,
} from './api'

export const fleetOpsKeys = {
  maintenance: (organizationId: string) => ['organization', organizationId, 'maintenance'] as const,
  components: (organizationId: string) =>
    ['organization', organizationId, 'maintenance-components'] as const,
  maintenanceDetail: (organizationId: string, recordId: string) =>
    ['organization', organizationId, 'maintenance', 'detail', recordId] as const,
  maintenancePaged: (organizationId: string, query: Omit<MaintenancePageQuery, 'organizationId'>) =>
    ['organization', organizationId, 'maintenance', 'paged', query] as const,
  complianceDocs: (organizationId: string) =>
    ['organization', organizationId, 'compliance-documents'] as const,
}

function invalidateMaintenance(client: QueryClient, organizationId: string): Promise<void> {
  return Promise.all([
    client.invalidateQueries({ queryKey: fleetOpsKeys.maintenance(organizationId) }),
    client.invalidateQueries({ queryKey: vehicleKeys.all(organizationId) }),
    client.invalidateQueries({ queryKey: ['organization', organizationId, 'vehicle-options'] }),
    client.invalidateQueries({
      predicate: (query) =>
        query.queryKey[0] === 'organization' &&
        query.queryKey[1] === organizationId &&
        query.queryKey[4] === 'notifications',
    }),
  ]).then(() => undefined)
}

export function useMaintenanceRecords() {
  const organization = useOrganization()
  return useQuery({
    queryKey: fleetOpsKeys.maintenance(organization.id),
    queryFn: () => fetchMaintenanceRecords(organization.id),
    staleTime: 20_000,
  })
}

export function useMaintenanceRecord(recordId: string | undefined) {
  const organization = useOrganization()
  return useQuery({
    queryKey: fleetOpsKeys.maintenanceDetail(organization.id, recordId ?? 'none'),
    queryFn: () => fetchMaintenanceRecord(recordId!),
    enabled: Boolean(recordId),
    retry: false,
  })
}

export function useMaintenancePage(query: Omit<MaintenancePageQuery, 'organizationId'>) {
  const organization = useOrganization()
  return useQuery({
    queryKey: fleetOpsKeys.maintenancePaged(organization.id, query),
    queryFn: () => fetchMaintenancePage({ ...query, organizationId: organization.id }),
    placeholderData: keepPreviousData,
    staleTime: 20_000,
  })
}

export function useCreateMaintenanceRecord() {
  const organization = useOrganization()
  const client = useQueryClient()

  return useMutation({
    mutationFn: (input: SaveMaintenanceInput) => createMaintenanceRecord(organization.id, input),
    onSuccess: () => invalidateMaintenance(client, organization.id),
  })
}

export function useUpdateMaintenanceRecord() {
  const organization = useOrganization()
  const client = useQueryClient()

  return useMutation({
    mutationFn: ({ recordId, input }: { recordId: string; input: SaveMaintenanceInput }) =>
      updateMaintenanceRecord(recordId, input),
    onSuccess: () => invalidateMaintenance(client, organization.id),
    meta: { silent: true },
  })
}

export function useDeleteMaintenanceRecord() {
  const organization = useOrganization()
  const client = useQueryClient()

  return useMutation({
    mutationFn: (recordId: string) => deleteMaintenanceRecord(recordId),
    onSuccess: () => invalidateMaintenance(client, organization.id),
    meta: { silent: true },
  })
}

export function useServiceComponents() {
  const organization = useOrganization()
  return useQuery({
    queryKey: fleetOpsKeys.components(organization.id),
    queryFn: () => fetchServiceComponents(organization.id),
    staleTime: 60_000,
  })
}

export function useCreateServiceComponent() {
  const organization = useOrganization()
  const client = useQueryClient()

  return useMutation({
    mutationFn: (input: SaveServiceComponentInput) =>
      createServiceComponent(organization.id, input),
    onSuccess: () =>
      client.invalidateQueries({ queryKey: fleetOpsKeys.components(organization.id) }),
  })
}

export function useDeleteServiceComponent() {
  const organization = useOrganization()
  const client = useQueryClient()

  return useMutation({
    mutationFn: (componentId: string) => deleteServiceComponent(componentId),
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: fleetOpsKeys.components(organization.id) }),
        invalidateMaintenance(client, organization.id),
      ]),
  })
}

export function useAllVehicleDocuments() {
  const organization = useOrganization()
  return useQuery({
    queryKey: fleetOpsKeys.complianceDocs(organization.id),
    queryFn: () => fetchAllVehicleDocuments(organization.id),
    staleTime: 30_000,
  })
}

export function useRenewVehicleDocument() {
  const organization = useOrganization()
  const client = useQueryClient()

  return useMutation({
    mutationFn: (input: {
      documentId: string
      expiresOn: string | null
      documentNumber: string | null
      issuer: string | null
    }) =>
      updateVehicleDocument(input.documentId, {
        expires_on: input.expiresOn,
        document_number: input.documentNumber,
        issuer: input.issuer,
      }),
    meta: { silent: true },
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: fleetOpsKeys.complianceDocs(organization.id) }),
        client.invalidateQueries({ queryKey: ['organization', organization.id, 'vehicles'] }),
      ]),
  })
}
