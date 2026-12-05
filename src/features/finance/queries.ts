import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { useOrganization } from '@/features/workspace/workspace-context'

import {
  type RecordApPaymentInput,
  type SaveApBillInput,
  createApBill,
  deleteApBill,
  fetchApBillPayments,
  fetchApBills,
  fetchDepositLedger,
  fetchReceivables,
  recordApBillPayment,
  updateApBill,
  voidApBill,
  voidApBillPayment,
} from './api'
import {
  type SaveInvoiceInput,
  createInvoice,
  deleteInvoice,
  fetchInvoices,
  updateInvoice,
} from './invoices'

export const financeKeys = {
  all: (organizationId: string) => ['organization', organizationId, 'finance'] as const,
  receivables: (organizationId: string) =>
    ['organization', organizationId, 'finance', 'receivables'] as const,
  deposits: (organizationId: string) =>
    ['organization', organizationId, 'finance', 'deposits'] as const,
  payables: (organizationId: string) =>
    ['organization', organizationId, 'finance', 'payables'] as const,
  billPayments: (organizationId: string, billId: string) =>
    ['organization', organizationId, 'finance', 'bill-payments', billId] as const,
  invoices: (organizationId: string) =>
    ['organization', organizationId, 'finance', 'invoices'] as const,
}

function invalidatePayables(
  client: QueryClient,
  organizationId: string,
  billId?: string,
): Promise<void> {
  const tasks = [client.invalidateQueries({ queryKey: financeKeys.payables(organizationId) })]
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

export function useDepositLedger() {
  const organization = useOrganization()
  return useQuery({
    queryKey: financeKeys.deposits(organization.id),
    queryFn: () => fetchDepositLedger(organization.id),
    staleTime: 20_000,
  })
}

export function useApBills() {
  const organization = useOrganization()
  return useQuery({
    queryKey: financeKeys.payables(organization.id),
    queryFn: () => fetchApBills(organization.id),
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
    mutationFn: (paymentId: string) => voidApBillPayment(paymentId),
    onSuccess: () => invalidatePayables(client, organization.id, billId),
  })
}

export function useInvoices() {
  const organization = useOrganization()
  return useQuery({
    queryKey: financeKeys.invoices(organization.id),
    queryFn: () => fetchInvoices(organization.id),
    staleTime: 20_000,
  })
}

export function useCreateInvoice() {
  const organization = useOrganization()
  const client = useQueryClient()

  return useMutation({
    mutationFn: (input: SaveInvoiceInput) => createInvoice(organization.id, input),
    onSuccess: () => client.invalidateQueries({ queryKey: financeKeys.invoices(organization.id) }),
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
    onSuccess: () => client.invalidateQueries({ queryKey: financeKeys.invoices(organization.id) }),
  })
}

export function useDeleteInvoice() {
  const organization = useOrganization()
  const client = useQueryClient()

  return useMutation({
    mutationFn: (invoiceId: string) => deleteInvoice(invoiceId),
    onSuccess: () => client.invalidateQueries({ queryKey: financeKeys.invoices(organization.id) }),
  })
}
