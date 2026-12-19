import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { useOrganization } from '@/features/workspace/workspace-context'
import { normalizeArabicSearch } from '@/lib/i18n/arabic'
import { getSupabaseClient } from '@/lib/supabase/client'
import { toAppError } from '@/lib/supabase/errors'
import {
  type PagedResult,
  buildPagedResult,
  escapeForOrFilter,
  resolvePaginationRange,
} from '@/lib/supabase/pagination'
import type { Payment, PaymentMethod, PaymentPurpose } from '@/types/database'

import { financeKeys } from './queries'

export interface ReceiptListRow extends Payment {
  readonly customer_name: string
  readonly customer_name_ar: string | null
  readonly rental_reference: string | null
  readonly rental_status: string | null
}

export interface ReceiptsPageQuery {
  readonly organizationId: string
  readonly search?: string
  readonly purpose?: PaymentPurpose | 'all'
  readonly method?: PaymentMethod | 'all'
  readonly rentalId?: string | null
  readonly customerId?: string | null
  readonly includeVoided?: boolean
  readonly page?: number
  readonly pageSize?: number
}

export async function fetchReceiptsPage(
  query: ReceiptsPageQuery,
): Promise<PagedResult<ReceiptListRow>> {
  const { page, pageSize, from, to } = resolvePaginationRange(query.page, query.pageSize)
  let request = getSupabaseClient()
    .from('payments')
    .select('*, customer:customers(display_name, name_ar), rental:rentals(reference, status)', {
      count: 'exact',
    })
    .eq('organization_id', query.organizationId)
    .eq('direction', 'inbound')

  if (!query.includeVoided) {
    request = request.is('voided_at', null)
  }
  if (query.rentalId) {
    request = request.eq('rental_id', query.rentalId)
  }
  if (query.customerId) {
    request = request.eq('customer_id', query.customerId)
  }
  if (query.purpose && query.purpose !== 'all') {
    request = request.eq('purpose', query.purpose)
  }
  if (query.method && query.method !== 'all') {
    request = request.eq('method', query.method)
  }

  const search = escapeForOrFilter(query.search ?? '')
  if (search.length > 0) {
    const pattern = `%${search}%`
    const normalized = normalizeArabicSearch(search)
    const supabase = getSupabaseClient()
    const customerClauses = [
      `display_name.ilike.${pattern}`,
      `name_ar.ilike.${pattern}`,
      ...(normalized ? [`name_search_normalized.ilike.%${normalized}%`] : []),
    ]
    const [customersRes, rentalsRes] = await Promise.all([
      supabase
        .from('customers')
        .select('id')
        .eq('organization_id', query.organizationId)
        .or(customerClauses.join(','))
        .limit(200),
      supabase
        .from('rentals')
        .select('id')
        .eq('organization_id', query.organizationId)
        .ilike('reference', pattern)
        .limit(200),
    ])

    if (customersRes.error) throw toAppError(customersRes.error)
    if (rentalsRes.error) throw toAppError(rentalsRes.error)

    const clauses = [
      `receipt_number.ilike.${pattern}`,
      `reference.ilike.${pattern}`,
      `notes.ilike.${pattern}`,
    ]
    const customerIds = (customersRes.data ?? []).map((c) => c.id)
    if (customerIds.length > 0) {
      clauses.push(`customer_id.in.(${customerIds.join(',')})`)
    }
    const rentalIds = (rentalsRes.data ?? []).map((r) => r.id)
    if (rentalIds.length > 0) {
      clauses.push(`rental_id.in.(${rentalIds.join(',')})`)
    }
    request = request.or(clauses.join(','))
  }

  const { data, error, count } = await request
    .order('paid_at', { ascending: false })
    .order('created_at', { ascending: false })
    .range(from, to)

  if (error) throw toAppError(error)

  const rows: ReceiptListRow[] = (data ?? []).map((raw) => {
    const row = raw as Payment & {
      customer?: { display_name?: string; name_ar?: string | null } | null
      rental?: { reference?: string; status?: string | null } | null
    }
    return {
      ...row,
      customer_name: row.customer?.display_name ?? 'Customer',
      customer_name_ar: row.customer?.name_ar ?? null,
      rental_reference: row.rental?.reference ?? null,
      rental_status: row.rental?.status ?? null,
    }
  })

  return buildPagedResult(rows, count, page, pageSize)
}

export interface CreateReceiptInput {
  readonly organizationId: string
  readonly customerId: string
  readonly rentalId: string | null
  readonly purpose: PaymentPurpose
  readonly method: PaymentMethod
  readonly amountMinor: number
  readonly currency: string
  readonly paidAt: string
  readonly reference: string | null
  readonly notes: string | null
}

export async function createPaymentReceipt(input: CreateReceiptInput): Promise<Payment> {
  const supabase = getSupabaseClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  const { data, error } = await supabase
    .from('payments')
    .insert({
      organization_id: input.organizationId,
      customer_id: input.customerId,
      rental_id: input.rentalId,
      direction: 'inbound',
      purpose: input.purpose,
      method: input.method,
      amount_minor: input.amountMinor,
      currency: input.currency,
      paid_at: input.paidAt,
      reference: input.reference,
      notes: input.notes,
      recorded_by: user?.id ?? null,
    })
    .select('*')
    .single()

  if (error) throw toAppError(error)
  return data
}

export const receiptKeys = {
  all: (organizationId: string) => ['organization', organizationId, 'finance', 'receipts'] as const,
  paged: (organizationId: string, query: Omit<ReceiptsPageQuery, 'organizationId'>) =>
    ['organization', organizationId, 'finance', 'receipts', 'paged', query] as const,
}

export function useReceiptsPage(query: Omit<ReceiptsPageQuery, 'organizationId'>, enabled = true) {
  const organization = useOrganization()
  return useQuery({
    queryKey: receiptKeys.paged(organization.id, query),
    queryFn: () => fetchReceiptsPage({ ...query, organizationId: organization.id }),
    enabled,
    placeholderData: keepPreviousData,
  })
}

export function useCreatePaymentReceipt() {
  const organization = useOrganization()
  const client = useQueryClient()
  return useMutation({
    mutationFn: (input: Omit<CreateReceiptInput, 'organizationId'>) =>
      createPaymentReceipt({ ...input, organizationId: organization.id }),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['organization', organization.id, 'finance'] }),
        client.invalidateQueries({ queryKey: receiptKeys.all(organization.id) }),
        client.invalidateQueries({ queryKey: financeKeys.receivables(organization.id) }),
        client.invalidateQueries({ queryKey: financeKeys.deposits(organization.id) }),
        client.invalidateQueries({ queryKey: ['organization', organization.id, 'rentals'] }),
        client.invalidateQueries({ queryKey: ['organization', organization.id, 'customers'] }),
        client.invalidateQueries({ queryKey: ['organization', organization.id, 'overview'] }),
        client.invalidateQueries({ queryKey: ['organization', organization.id, 'reports'] }),
        client.invalidateQueries({ queryKey: queryKeysPlaceholder(organization.id) }),
      ])
    },
  })
}

function queryKeysPlaceholder(organizationId: string) {
  return ['organization', organizationId, 'settings'] as const
}
