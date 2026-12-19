import {
  type QueryClient,
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'

import { useOrganization } from '@/features/workspace/workspace-context'

import {
  type ApBillsPageQuery,
  type DepositsPageQuery,
  type ReceivablesPageQuery,
  type RecordApPaymentInput,
  type SaveApBillInput,
  createApBill,
  deleteApBill,
  fetchApBill,
  fetchApBillPayments,
  fetchApBills,
  fetchApBillsPage,
  fetchDepositLedger,
  fetchDepositsPage,
  fetchOverpayments,
  fetchReceivables,
  fetchReceivablesPage,
  recordApBillPayment,
  updateApBill,
  voidApBill,
  voidApBillPayment,
} from './api'
import {
  type InvoicesPageQuery,
  type SaveInvoiceInput,
  createInvoice,
  deleteInvoice,
  fetchInvoice,
  fetchInvoices,
  fetchInvoicesPage,
  updateInvoice,
} from './invoices'

export const financeKeys = {
  all: (organizationId: string) => ['organization', organizationId, 'finance'] as const,
  receivables: (organizationId: string) =>
    ['organization', organizationId, 'finance', 'receivables'] as const,
  receivablesPaged: (organizationId: string, query: Omit<ReceivablesPageQuery, 'organizationId'>) =>
    ['organization', organizationId, 'finance', 'receivables', 'paged', query] as const,
  overpayments: (organizationId: string) =>
    ['organization', organizationId, 'finance', 'overpayments'] as const,
  deposits: (organizationId: string) =>
    ['organization', organizationId, 'finance', 'deposits'] as const,
  depositsPaged: (organizationId: string, query: Omit<DepositsPageQuery, 'organizationId'>) =>
    ['organization', organizationId, 'finance', 'deposits', 'paged', query] as const,
  payables: (organizationId: string) =>
    ['organization', organizationId, 'finance', 'payables'] as const,
  payableDetail: (organizationId: string, billId: string) =>
    ['organization', organizationId, 'finance', 'payables', 'detail', billId] as const,
  payablesPaged: (organizationId: string, query: Omit<ApBillsPageQuery, 'organizationId'>) =>
    ['organization', organizationId, 'finance', 'payables', 'paged', query] as const,
  billPayments: (organizationId: string, billId: string) =>
    ['organization', organizationId, 'finance', 'bill-payments', billId] as const,
  invoices: (organizationId: string) =>
    ['organization', organizationId, 'finance', 'invoices'] as const,
  invoiceDetail: (organizationId: string, invoiceId: string) =>
    ['organization', organizationId, 'finance', 'invoices', 'detail', invoiceId] as const,
  invoicesPaged: (organizationId: string, query: Omit<InvoicesPageQuery, 'organizationId'>) =>
    ['organization', organizationId, 'finance', 'invoices', 'paged', query] as const,
}

function invalidatePayables(
  client: QueryClient,
  organizationId: string,
  billId?: string,
): Promise<void> {
  const tasks = [
    client.invalidateQueries({ queryKey: financeKeys.payables(organizationId) }),
    client.invalidateQueries({ queryKey: ['organization', organizationId, 'rentals'] }),
    client.invalidateQueries({ queryKey: ['organization', organizationId, 'reports'] }),
    client.invalidateQueries({ queryKey: ['organization', organizationId, 'overview'] }),
    client.invalidateQueries({ queryKey: ['organization', organizationId, 'expenses'] }),
    client.invalidateQueries({ queryKey: ['organization', organizationId, 'fleet-ops'] }),
  ]
  if (billId) {
    tasks.push(
      client.invalidateQueries({ queryKey: financeKeys.billPayments(organizationId, billId) }),
    )
  }
  return Promise.all(tasks).then(() => {})
}

export function useReceivables() {
  const organization = useOrganization()
  return useQuery({
    queryKey: financeKeys.receivables(organization.id),
    queryFn: () => fetchReceivables(organization.id),
    staleTime: 20_000,
  })
}

export function useReceivablesPage(query: Omit<ReceivablesPageQuery, 'organizationId'>) {
  const organization = useOrganization()
  return useQuery({
    queryKey: financeKeys.receivablesPaged(organization.id, query),
    queryFn: () => fetchReceivablesPage({ ...query, organizationId: organization.id }),
    placeholderData: keepPreviousData,
    staleTime: 20_000,
  })
}

export function useOverpayments() {
  const organization = useOrganization()
  return useQuery({
    queryKey: financeKeys.overpayments(organization.id),
    queryFn: () => fetchOverpayments(organization.id),
    staleTime: 20_000,
  })
}

export function useDepositLedger(enabled = true) {
  const organization = useOrganization()
  return useQuery({
    queryKey: financeKeys.deposits(organization.id),
    queryFn: () => fetchDepositLedger(organization.id),
    enabled,
    staleTime: 20_000,
  })
}

export function useDepositsPage(query: Omit<DepositsPageQuery, 'organizationId'>) {
  const organization = useOrganization()
  return useQuery({
    queryKey: financeKeys.depositsPaged(organization.id, query),
    queryFn: () => fetchDepositsPage({ ...query, organizationId: organization.id }),
    placeholderData: keepPreviousData,
    staleTime: 20_000,
  })
}

export function useApBills(enabled = true) {
  const organization = useOrganization()
  return useQuery({
    queryKey: financeKeys.payables(organization.id),
    queryFn: () => fetchApBills(organization.id),
    enabled,
    staleTime: 20_000,
  })
}

export function useApBill(billId: string | undefined) {
  const organization = useOrganization()
  return useQuery({
    queryKey: financeKeys.payableDetail(organization.id, billId ?? 'none'),
    queryFn: () => fetchApBill(billId!),
    enabled: Boolean(billId),
    retry: false,
  })
}

export function useApBillsPage(query: Omit<ApBillsPageQuery, 'organizationId'>) {
  const organization = useOrganization()
  return useQuery({
    queryKey: financeKeys.payablesPaged(organization.id, query),
    queryFn: () => fetchApBillsPage({ ...query, organizationId: organization.id }),
    placeholderData: keepPreviousData,
    staleTime: 20_000,
  })
}

export function useApBillPayments(billId: string | null) {
  const organization = useOrganization()
  return useQuery({
    queryKey: financeKeys.billPayments(organization.id, billId ?? ''),
    queryFn: () => fetchApBillPayments(billId!),
    enabled: billId !== null,
  })
}

export function useCreateApBill() {
  const organization = useOrganization()
  const client = useQueryClient()

  return useMutation({
    mutationFn: (input: SaveApBillInput) => createApBill(organization.id, input),
    onSuccess: () => invalidatePayables(client, organization.id),
  })
}

export function useUpdateApBill() {
  const organization = useOrganization()
  const client = useQueryClient()

  return useMutation({
    mutationFn: ({ billId, input }: { billId: string; input: SaveApBillInput }) =>
      updateApBill(billId, input),
    onSuccess: (_data, vars) => invalidatePayables(client, organization.id, vars.billId),
  })
}

export function useVoidApBill() {
  const organization = useOrganization()
  const client = useQueryClient()

  return useMutation({
    mutationFn: ({ billId, reason }: { billId: string; reason: string | null }) =>
      voidApBill(billId, reason),
    onSuccess: (_data, vars) => invalidatePayables(client, organization.id, vars.billId),
  })
}

export function useDeleteApBill() {
  const organization = useOrganization()
  const client = useQueryClient()

  return useMutation({
    mutationFn: (billId: string) => deleteApBill(billId),
    onSuccess: () => invalidatePayables(client, organization.id),
  })
}

export function useRecordApBillPayment() {
  const organization = useOrganization()
  const client = useQueryClient()

  return useMutation({
    mutationFn: (input: Omit<RecordApPaymentInput, 'organizationId'>) =>
      recordApBillPayment({ ...input, organizationId: organization.id }),
    onSuccess: (_data, vars) => invalidatePayables(client, organization.id, vars.billId),
  })
}

export function useVoidApBillPayment(billId: string) {
  const organization = useOrganization()
  const client = useQueryClient()

  return useMutation({
    mutationFn: ({ paymentId, reason }: { paymentId: string; reason: string | null }) =>
      voidApBillPayment(paymentId, reason),
    onSuccess: () =>
      Promise.all([
        invalidatePayables(client, organization.id, billId),
        client.invalidateQueries({ queryKey: ['organization', organization.id, 'expenses'] }),
        client.invalidateQueries({ queryKey: ['organization', organization.id, 'overview'] }),
        client.invalidateQueries({ queryKey: ['organization', organization.id, 'reports'] }),
      ]).then(() => {}),
  })
}

function invalidateInvoices(client: QueryClient, organizationId: string): Promise<void> {
  return Promise.all([
    client.invalidateQueries({ queryKey: financeKeys.invoices(organizationId) }),
    client.invalidateQueries({ queryKey: financeKeys.receivables(organizationId) }),
    client.invalidateQueries({ queryKey: financeKeys.overpayments(organizationId) }),
    client.invalidateQueries({ queryKey: ['organization', organizationId, 'rentals'] }),
    client.invalidateQueries({ queryKey: ['organization', organizationId, 'overview'] }),
    client.invalidateQueries({ queryKey: ['organization', organizationId, 'reports'] }),
    client.invalidateQueries({ queryKey: ['organization', organizationId, 'customers'] }),
  ]).then(() => {})
}

export function useInvoices(enabled = true) {
  const organization = useOrganization()
  return useQuery({
    queryKey: financeKeys.invoices(organization.id),
    queryFn: () => fetchInvoices(organization.id),
    enabled,
    staleTime: 20_000,
  })
}

export function useInvoice(invoiceId: string | undefined) {
  const organization = useOrganization()
  return useQuery({
    queryKey: financeKeys.invoiceDetail(organization.id, invoiceId ?? 'none'),
    queryFn: () => fetchInvoice(invoiceId!),
    enabled: Boolean(invoiceId),
    retry: false,
  })
}

export function useInvoicesPage(query: Omit<InvoicesPageQuery, 'organizationId'>) {
  const organization = useOrganization()
  return useQuery({
    queryKey: financeKeys.invoicesPaged(organization.id, query),
    queryFn: () => fetchInvoicesPage({ ...query, organizationId: organization.id }),
    placeholderData: keepPreviousData,
    staleTime: 20_000,
  })
}

export function useCreateInvoice() {
  const organization = useOrganization()
  const client = useQueryClient()

  return useMutation({
    mutationFn: (input: SaveInvoiceInput) => createInvoice(organization.id, input),
    onSuccess: () => invalidateInvoices(client, organization.id),
  })
}

export function useUpdateInvoice() {
  const organization = useOrganization()
  const client = useQueryClient()

  return useMutation({
    mutationFn: ({
      invoiceId,
      input,
    }: {
      invoiceId: string
      input: Partial<SaveInvoiceInput> & { voidedAt?: string | null }
    }) => updateInvoice(invoiceId, input),
    onSuccess: () => invalidateInvoices(client, organization.id),
  })
}

export function useDeleteInvoice() {
  const organization = useOrganization()
  const client = useQueryClient()

  return useMutation({
    mutationFn: (invoiceId: string) => deleteInvoice(invoiceId),
    onSuccess: () => invalidateInvoices(client, organization.id),
  })
}
