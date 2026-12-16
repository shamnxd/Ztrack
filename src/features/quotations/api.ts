import { getSupabaseClient } from '@/lib/supabase/client'
import { toAppError } from '@/lib/supabase/errors'
import type { OrganizationSettings, Quotation, QuotationItem } from '@/types/database'

import { parseQuotationItems } from './schemas'

export interface CreateQuotationInput {
  readonly organization_id: string
  readonly quotation_number?: string
  readonly quote_date: string
  readonly customer_id?: string | null
  readonly recipient_name: string
  readonly recipient_name_ar?: string | null
  readonly currency: string
  readonly items: QuotationItem[]
  readonly terms?: string | null
  readonly notes?: string | null
}

export interface UpdateQuotationInput {
  readonly quotation_number: string
  readonly quote_date: string
  readonly customer_id?: string | null
  readonly recipient_name: string
  readonly recipient_name_ar?: string | null
  readonly currency: string
  readonly items: QuotationItem[]
  readonly terms?: string | null
  readonly notes?: string | null
  readonly converted_rental_id?: string | null
}

export interface UpdateQuotationSettingsInput {
  readonly organization_id: string
  readonly prefix: string
  readonly next_number: number
  readonly terms?: string | null
}

function normalizeQuotationRow(row: Quotation): Quotation {
  return {
    ...row,
    items: parseQuotationItems(row.items),
  }
}

export interface QuotationVehicleOption {
  readonly id: string
  readonly make: string
  readonly model: string
  readonly registration_plate: string
  readonly daily_rate_minor: number
  readonly monthly_rate_minor: number | null
  readonly currency: string
}

export async function fetchQuotationVehicleOptions(
  organizationId: string,
): Promise<QuotationVehicleOption[]> {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase
    .from('vehicles')
    .select('id, make, model, registration_plate, daily_rate_minor, monthly_rate_minor, currency')
    .eq('organization_id', organizationId)
    .is('archived_at', null)
    .order('make', { ascending: true })
    .order('model', { ascending: true })
    .limit(500)

  if (error) throw toAppError(error)
  return (data ?? []).map((row) => ({
    id: row.id,
    make: row.make,
    model: row.model,
    registration_plate: row.registration_plate,
    daily_rate_minor: row.daily_rate_minor,
    monthly_rate_minor: row.monthly_rate_minor ?? null,
    currency: row.currency,
  }))
}

export async function fetchQuotations(
  organizationId: string,
  search?: string,
): Promise<Quotation[]> {
  const supabase = getSupabaseClient()
  let query = supabase
    .from('quotations')
    .select('*')
    .eq('organization_id', organizationId)
    .order('quote_date', { ascending: false })
    .order('created_at', { ascending: false })

  const term = (search ?? '').trim().replace(/[,%()\\]/g, ' ')
  if (term) {
    query = query.or(`quotation_number.ilike.%${term}%,recipient_name.ilike.%${term}%`)
  }

  const { data, error } = await query
  if (error) throw toAppError(error)
  return (data ?? []).map((row) => normalizeQuotationRow(row))
}

export async function fetchQuotation(id: string): Promise<Quotation | null> {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase.from('quotations').select('*').eq('id', id).maybeSingle()
  if (error) throw toAppError(error)
  return data ? normalizeQuotationRow(data) : null
}

export async function createQuotation(input: CreateQuotationInput): Promise<Quotation> {
  const supabase = getSupabaseClient()
  const payload = {
    organization_id: input.organization_id,
    quotation_number: input.quotation_number?.trim() || '',
    quote_date: input.quote_date,
    customer_id: input.customer_id ?? null,
    recipient_name: input.recipient_name.trim(),
    recipient_name_ar: input.recipient_name_ar?.trim() || null,
    currency: input.currency.trim().toUpperCase(),
    items: input.items,
    terms: input.terms?.trim() || null,
    notes: input.notes?.trim() || null,
  }

  const { data, error } = await supabase.from('quotations').insert(payload).select('*').single()
  if (error) throw toAppError(error)
  return normalizeQuotationRow(data)
}

export async function updateQuotation(id: string, input: UpdateQuotationInput): Promise<Quotation> {
  const supabase = getSupabaseClient()
  const payload = {
    quotation_number: input.quotation_number.trim(),
    quote_date: input.quote_date,
    customer_id: input.customer_id ?? null,
    recipient_name: input.recipient_name.trim(),
    recipient_name_ar: input.recipient_name_ar?.trim() || null,
    currency: input.currency.trim().toUpperCase(),
    items: input.items,
    terms: input.terms?.trim() || null,
    notes: input.notes?.trim() || null,
    ...(input.converted_rental_id !== undefined
      ? { converted_rental_id: input.converted_rental_id }
      : {}),
  }

  const { data, error } = await supabase
    .from('quotations')
    .update(payload)
    .eq('id', id)
    .select('*')
    .single()
  if (error) throw toAppError(error)
  return normalizeQuotationRow(data)
}

export async function markQuotationConverted(id: string, rentalId: string): Promise<Quotation> {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase
    .from('quotations')
    .update({ converted_rental_id: rentalId })
    .eq('id', id)
    .select('*')
    .single()
  if (error) throw toAppError(error)
  return normalizeQuotationRow(data)
}

export async function deleteQuotation(id: string): Promise<void> {
  const supabase = getSupabaseClient()
  const { error } = await supabase.from('quotations').delete().eq('id', id)
  if (error) throw toAppError(error)
}

export async function updateQuotationSettings(
  input: UpdateQuotationSettingsInput,
): Promise<OrganizationSettings> {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase.rpc('quotation_update_settings', {
    p_organization_id: input.organization_id,
    p_prefix: input.prefix.trim(),
    p_next_number: input.next_number,
    p_terms: input.terms?.trim() || null,
  })
  if (error) throw toAppError(error)
  return data
}
