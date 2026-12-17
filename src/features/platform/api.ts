import { ALL_FEATURES, type PlanFeatureKey } from '@/features/subscription/features'
import { asNumber, priceLabel } from '@/features/subscription/domain'
import { getSupabaseClient } from '@/lib/supabase/client'
import { AppError, toAppError } from '@/lib/supabase/errors'
import { invokeEdgeFunction } from '@/lib/supabase/invoke-function'
import type {
  AgreementTemplateId,
  BillingInterval,
  DemoRequestStatus,
  PlanLimits,
  PlatformAccountBalance,
  PlatformAccountLedgerRow,
  PlatformAccountSubType,
  PlatformAccountType,
  PlatformAdminRow,
  PlatformAgencyDetailRow,
  PlatformAgencyRow,
  PlatformAgencyWipeSummary,
  PlatformBillStatus,
  PlatformCashFlowRow,
  PlatformDashboardRow,
  PlatformDemoAccountRow,
  PlatformDemoRequestRow,
  PlatformFinanceAccountRow,
  PlatformFinanceBillRow,
  PlatformFinanceEntryRow,
  PlatformFinanceEntryType,
  PlatformFinanceJournalLine,
  PlatformFinanceJournalRow,
  PlatformFinancePartnerRow,
  PlatformFinancePaymentRow,
  PlatformFinanceReceivableRow,
  PlatformFinanceSummaryRow,
  PlatformPartnerCurrencyBalance,
  PlatformPaymentRow,
  PlatformPaymentStatus,
  PlatformPlanRow,
  PlatformRevenueRow,
  PlatformSettingsRow,
  PlatformStatementRow,
  PlatformTaxSummaryRow,
  PlatformTrialBalanceRow,
  SubscriptionStatus,
} from '@/types/database'

function asMinor(value: number | string | null): number | null {
  return value === null ? null : asNumber(value)
}

/** True only when this session is the admin account and belongs to no agency. */
export async function resolvePlatformOperator(): Promise<boolean> {
  const supabase = getSupabaseClient()
  const { data, error } = await supabase.from('platform_operators').select('user_id').maybeSingle()
  if (error) throw toAppError(error)
  if (!data) return false

  const membership = await supabase.from('organization_members').select('organization_id').limit(1)
  if (membership.error) throw toAppError(membership.error)
  return (membership.data ?? []).length === 0
}

/**
 * After a successful password sign-in on the admin page.
 *
 * An agency membership is reported and left signed in, so the page can show
 * the refusal and then end the session. Otherwise, verifies that the signed-in
 * account holds an existing platform operator seat.
 */
export async function finishAdminSignIn(): Promise<'admin' | 'agency' | 'unavailable'> {
  const supabase = getSupabaseClient()
  const membership = await supabase.from('organization_members').select('organization_id').limit(1)
  if (membership.error) throw toAppError(membership.error)
  if ((membership.data ?? []).length > 0) return 'agency'

  const existing = await supabase.from('platform_operators').select('user_id').maybeSingle()
  if (existing.error) throw toAppError(existing.error)
  if (!existing.data) return 'unavailable'

  return 'admin'
}

export async function fetchPlatformDashboard(): Promise<PlatformDashboardRow> {
  const { data, error } = await getSupabaseClient().rpc('platform_dashboard_summary')
  if (error) throw toAppError(error)
  const row = (data ?? [])[0]
  return {
    total_agencies: asNumber(row?.total_agencies),
    new_agencies_30d: asNumber(row?.new_agencies_30d),
    paying_agencies: asNumber(row?.paying_agencies),
    free_agencies: asNumber(row?.free_agencies),
    attention_agencies: asNumber(row?.attention_agencies),
    failed_payments_30d: asNumber(row?.failed_payments_30d),
  }
}

export async function fetchPlatformDirectory(): Promise<PlatformAgencyRow[]> {
  const { data, error } = await getSupabaseClient().rpc('platform_agency_directory')
  if (error) throw toAppError(error)
  return (data ?? []).map((row) => ({
    ...row,
    amount_minor: asMinor(row.amount_minor),
    interval_count: row.interval_count === null ? null : Number(row.interval_count),
  }))
}

export async function fetchPlatformAgency(
  organizationId: string,
): Promise<PlatformAgencyDetailRow> {
  const { data, error } = await getSupabaseClient().rpc('platform_agency_detail', {
    p_organization_id: organizationId,
  })
  if (error) throw toAppError(error)
  const row = (data ?? [])[0]
  if (!row) throw toAppError({ message: 'That agency does not exist.', code: 'P0002' })
  return {
    ...row,
    amount_minor: asMinor(row.amount_minor),
    member_count: asNumber(row.member_count),
    vehicle_count: asNumber(row.vehicle_count),
    cancel_at_period_end: Boolean(row.cancel_at_period_end),
  }
}

export async function fetchPlatformRevenue(): Promise<PlatformRevenueRow[]> {
  const { data, error } = await getSupabaseClient().rpc('platform_revenue_summary')
  if (error) throw toAppError(error)
  return (data ?? []).map((row) => ({
    ...row,
    monthly_recurring_minor: asNumber(row.monthly_recurring_minor),
    subscription_count: asNumber(row.subscription_count),
    collected_this_month_minor: asNumber(row.collected_this_month_minor),
  }))
}

export async function fetchPlatformPayments(filter: {
  status?: PlatformPaymentStatus | null
  organizationId?: string | null
  limit?: number
}): Promise<PlatformPaymentRow[]> {
  const { data, error } = await getSupabaseClient().rpc('platform_list_payments', {
    p_status: filter.status ?? null,
    p_organization_id: filter.organizationId ?? null,
    p_limit: filter.limit ?? 100,
  })
  if (error) throw toAppError(error)
  return (data ?? []).map((row) => ({ ...row, amount_minor: asNumber(row.amount_minor) }))
}

export function normalizeFeaturesList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  return raw
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter((item) => item.length > 0)
}

export function normalizePlanLimits(raw: unknown): PlanLimits {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const record = raw as Record<string, unknown>
  const limits: PlanLimits = {}
  if (typeof record.max_vehicles === 'number' && Number.isFinite(record.max_vehicles)) {
    limits.max_vehicles = record.max_vehicles
  }
  if (typeof record.max_team_members === 'number' && Number.isFinite(record.max_team_members)) {
    limits.max_team_members = record.max_team_members
  }
  if (typeof record.max_drivers === 'number' && Number.isFinite(record.max_drivers)) {
    limits.max_drivers = record.max_drivers
  }
  for (const feature of ALL_FEATURES) {
    if (typeof record[feature.key] === 'boolean') {
      limits[feature.key] = record[feature.key] as boolean
    }
  }
  return limits
}

export async function fetchPlatformPlans(): Promise<PlatformPlanRow[]> {
  const { data, error } = await getSupabaseClient().rpc('platform_list_plans')
  if (error) throw toAppError(error)
  return (data ?? []).map((row) => ({
    ...row,
    amount_minor: asNumber(row.amount_minor),
    interval_count: Number(row.interval_count),
    trial_days: Number(row.trial_days ?? 0),
    badge_text: row.badge_text ?? null,
    is_highlighted: Boolean(row.is_highlighted),
    features: normalizeFeaturesList(row.features),
    limits: normalizePlanLimits(row.limits),
    sort_order: Number(row.sort_order),
    subscriber_count: asNumber(row.subscriber_count),
  }))
}

export async function createPlatformPlan(input: {
  name: string
  description: string | null
  amountMinor: number
  currency: string
  interval: BillingInterval
  trialDays?: number
  badgeText?: string | null
  isHighlighted?: boolean
  features?: string[]
  limits?: PlanLimits
}): Promise<void> {
  const { error } = await getSupabaseClient().rpc('platform_create_plan', {
    p_name: input.name,
    p_description: input.description,
    p_amount_minor: input.amountMinor,
    p_currency: input.currency,
    p_billing_interval: input.interval,
    p_trial_days: input.trialDays ?? 0,
    p_badge_text: input.badgeText ?? null,
    p_is_highlighted: input.isHighlighted ?? false,
    p_features: input.features ?? [],
    p_limits: input.limits ?? {},
  })
  if (error) throw toAppError(error)
}

export async function updatePlatformPlan(input: {
  planId: string
  name: string
  description: string | null
  sortOrder: number | null
  trialDays?: number | null
  badgeText?: string | null
  isHighlighted?: boolean | null
  features?: string[] | null
  limits?: PlanLimits | null
}): Promise<void> {
  const { error } = await getSupabaseClient().rpc('platform_update_plan', {
    p_plan_id: input.planId,
    p_name: input.name,
    p_description: input.description,
    p_sort_order: input.sortOrder,
    p_trial_days: input.trialDays ?? null,
    p_badge_text: input.badgeText ?? null,
    p_is_highlighted: input.isHighlighted ?? null,
    p_features: input.features ?? null,
    p_limits: input.limits ?? null,
  })
  if (error) throw toAppError(error)
}

export async function setPlatformPlanActive(planId: string, active: boolean): Promise<void> {
  const { error } = await getSupabaseClient().rpc('platform_set_plan_active', {
    p_plan_id: planId,
    p_active: active,
  })
  if (error) throw toAppError(error)
}

export async function setDefaultPlatformPlan(planId: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('platform_set_default_plan', {
    p_plan_id: planId,
  })
  if (error) throw toAppError(error)
}

/** Formats all plans (active and hidden/archived) for admin assignment pickers. */
export function toAdminPlanSelectOptions(
  plans: readonly PlatformPlanRow[],
): Array<{ value: string; label: string }> {
  return plans.map((plan) => ({
    value: plan.id,
    label: `${plan.name}${plan.is_active ? '' : ' (Hidden)'} · ${priceLabel(
      plan.amount_minor,
      plan.currency,
      plan.billing_interval,
      plan.interval_count,
    )}`,
  }))
}

/**
 * Puts an agency on a plan (null for the default plan). Goes through the
 * subscription function, which cancels any Razorpay subscription first.
 */
export async function setAgencyPlan(
  organizationId: string,
  planId: string | null,
  status: SubscriptionStatus,
  currentPeriodEnd: string | null = null,
): Promise<void> {
  await invokeEdgeFunction('agency-subscription', {
    action: 'admin-change',
    organizationId,
    planId,
    status,
    currentPeriodEnd,
  })
}

export async function fetchPlatformSettings(): Promise<PlatformSettingsRow> {
  const { data, error } = await getSupabaseClient().rpc('platform_get_settings')
  if (error) throw toAppError(error)
  const row = (data ?? [])[0]
  return row
    ? {
        ...row,
        email_verification_method: row.email_verification_method === 'link' ? 'link' : 'otp',
      }
    : {
        company_name: null,
        support_email: null,
        last_webhook_at: null,
        last_webhook_event: null,
        require_email_verification: true,
        email_verification_method: 'otp',
      }
}

export async function updatePlatformSettings(input: {
  companyName: string | null
  supportEmail: string | null
  requireEmailVerification?: boolean | null
  emailVerificationMethod?: 'link' | 'otp' | null
}): Promise<void> {
  const { error } = await getSupabaseClient().rpc('platform_update_settings', {
    p_company_name: input.companyName,
    p_support_email: input.supportEmail,
    p_require_email_verification: input.requireEmailVerification ?? null,
    ...(input.emailVerificationMethod !== undefined
      ? { p_email_verification_method: input.emailVerificationMethod }
      : {}),
  })
  if (error) throw toAppError(error)
}

export interface RazorpayStatus {
  configured: boolean
  mode: 'test' | 'live' | null
  source: 'database' | 'env' | 'none'
  keyIdMasked: string | null
  webhookSecretSet: boolean
  webhookUrl: string
  connectedAt: string | null
}

export function fetchRazorpayStatus(): Promise<RazorpayStatus> {
  return invokeEdgeFunction<RazorpayStatus>('agency-subscription', { action: 'admin-status' })
}

export function connectRazorpayIntegration(input: {
  keyId: string
  keySecret: string
  webhookSecret: string
}): Promise<RazorpayStatus> {
  return invokeEdgeFunction<RazorpayStatus>('agency-subscription', {
    action: 'admin-connect-razorpay',
    ...input,
  })
}

export function disconnectRazorpayIntegration(): Promise<RazorpayStatus> {
  return invokeEdgeFunction<RazorpayStatus>('agency-subscription', {
    action: 'admin-disconnect-razorpay',
  })
}

export async function fetchPlatformAdmins(): Promise<PlatformAdminRow[]> {
  const { data, error } = await getSupabaseClient().rpc('platform_list_admins')
  if (error) throw toAppError(error)
  return data ?? []
}

/** Creates a new admin account. The signed-in admin's session stays put. */
export async function createPlatformAdmin(input: {
  fullName: string
  email: string
  password: string
}): Promise<void> {
  await invokeEdgeFunction('platform-admins', {
    action: 'create',
    full_name: input.fullName,
    email: input.email,
    password: input.password,
  })
}

/** Changes the signed-in admin's own password after re-verifying the current one. */
export async function setOwnAdminPassword(
  currentPassword: string,
  password: string,
): Promise<void> {
  await invokeEdgeFunction('platform-admins', {
    action: 'set-password',
    current_password: currentPassword,
    password,
  })
}

/** Sends a password reset email to another admin account. */
export async function sendAdminResetEmail(userId: string): Promise<void> {
  await invokeEdgeFunction('platform-admins', { action: 'send-reset-email', user_id: userId })
}

export async function removePlatformAdmin(userId: string): Promise<void> {
  await invokeEdgeFunction('platform-admins', { action: 'remove', user_id: userId })
}

export async function fetchPlatformDemoRequests(filter: {
  status?: DemoRequestStatus | null
  limit?: number
}): Promise<PlatformDemoRequestRow[]> {
  const { data, error } = await getSupabaseClient().rpc('platform_list_demo_requests', {
    p_status: filter.status ?? null,
    p_limit: filter.limit ?? 200,
  })
  if (error) throw toAppError(error)
  return data ?? []
}

export async function updatePlatformDemoRequestStatus(
  requestId: string,
  status: DemoRequestStatus,
): Promise<void> {
  const { error } = await getSupabaseClient().rpc('platform_update_demo_request_status', {
    p_request_id: requestId,
    p_status: status,
  })
  if (error) throw toAppError(error)
}

const BOOLEAN_FEATURE_KEYS: ReadonlyArray<PlanFeatureKey> = ALL_FEATURES.map((f) => f.key)
const EXTRA_LIMIT_KEYS = ['extra_vehicles', 'extra_team_members', 'extra_drivers'] as const
const MAX_LIMIT_KEYS = ['max_vehicles', 'max_team_members', 'max_drivers'] as const

export type AgencyFeatureOverridesMap = PlanLimits

export function sanitizeAgencyOverrides(data: unknown): AgencyFeatureOverridesMap {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return {}
  const record = data as Record<string, unknown>
  const result: AgencyFeatureOverridesMap = {}

  for (const key of BOOLEAN_FEATURE_KEYS) {
    if (typeof record[key] === 'boolean') {
      result[key] = record[key]
    }
  }
  for (const key of EXTRA_LIMIT_KEYS) {
    const val = record[key]
    if (typeof val === 'number' && Number.isInteger(val) && val >= 1) {
      result[key] = val
    }
  }
  for (const key of MAX_LIMIT_KEYS) {
    if (key in record) {
      const val = record[key]
      if (val === null) {
        result[key] = null
      } else if (typeof val === 'number' && Number.isInteger(val) && val >= 1) {
        result[key] = val
      }
    }
  }
  return result
}

export async function fetchAgencyFeatureOverrides(
  organizationId: string,
): Promise<AgencyFeatureOverridesMap> {
  const { data, error } = await getSupabaseClient().rpc('platform_get_agency_feature_overrides', {
    p_organization_id: organizationId,
  })
  if (error) throw toAppError(error)
  return sanitizeAgencyOverrides(data)
}

export async function setAgencyFeatureOverrides(
  organizationId: string,
  overrides: AgencyFeatureOverridesMap,
): Promise<AgencyFeatureOverridesMap> {
  const payload = sanitizeAgencyOverrides(overrides)
  const { data, error } = await getSupabaseClient().rpc('platform_set_agency_feature_overrides', {
    p_organization_id: organizationId,
    p_overrides: payload,
  })
  if (error) throw toAppError(error)
  return sanitizeAgencyOverrides(data)
}

export async function fetchAgencyContractTemplate(
  organizationId: string,
): Promise<AgreementTemplateId> {
  const { data, error } = await getSupabaseClient().rpc('platform_get_agency_contract_template', {
    p_organization_id: organizationId,
  })
  if (error) throw toAppError(error)
  return data ?? 'standard'
}

export async function setAgencyContractTemplate(
  organizationId: string,
  template: AgreementTemplateId,
): Promise<AgreementTemplateId> {
  const { data, error } = await getSupabaseClient().rpc('platform_set_agency_contract_template', {
    p_organization_id: organizationId,
    p_template: template,
  })
  if (error) throw toAppError(error)
  return data ?? template
}

function normalizeWipeSummary(
  organizationId: string,
  raw: Partial<PlatformAgencyWipeSummary> | null | undefined,
  storageRemoved?: number,
): PlatformAgencyWipeSummary {
  return {
    organization_id: raw?.organization_id ?? organizationId,
    vehicles_deleted: asNumber(raw?.vehicles_deleted),
    customers_deleted: asNumber(raw?.customers_deleted),
    drivers_deleted: asNumber(raw?.drivers_deleted),
    rentals_deleted: asNumber(raw?.rentals_deleted),
    movements_deleted: asNumber(raw?.movements_deleted),
    invoices_deleted: asNumber(raw?.invoices_deleted),
    payments_deleted: asNumber(raw?.payments_deleted),
    expenses_deleted: asNumber(raw?.expenses_deleted),
    ap_bills_deleted: asNumber(raw?.ap_bills_deleted),
    maintenance_deleted: asNumber(raw?.maintenance_deleted),
    tolls_deleted: asNumber(raw?.tolls_deleted),
    financing_deleted: asNumber(raw?.financing_deleted),
    gps_units_deleted: asNumber(raw?.gps_units_deleted),
    notifications_deleted: asNumber(raw?.notifications_deleted),
    team_events_deleted: asNumber(raw?.team_events_deleted),
    ...(storageRemoved !== undefined ? { storage_removed: storageRemoved } : {}),
  }
}

export async function wipeAgencyData(organizationId: string): Promise<PlatformAgencyWipeSummary> {
  try {
    const response = await invokeEdgeFunction<{
      ok: boolean
      summary?: PlatformAgencyWipeSummary
      storage_removed?: number
    }>('platform-admins', {
      action: 'wipe-agency-data',
      organization_id: organizationId,
    })
    return normalizeWipeSummary(organizationId, response?.summary, response?.storage_removed)
  } catch (error) {
    const canFallbackToRpc =
      error instanceof AppError &&
      (error.kind === 'network' ||
        error.kind === 'unknown' ||
        (error.kind === 'validation' &&
          error.message.includes('not something admin accounts can do')))
    if (!canFallbackToRpc) throw error
  }

  const { data, error } = await getSupabaseClient().rpc('platform_wipe_agency_data', {
    p_organization_id: organizationId,
  })
  if (error) throw toAppError(error)
  return normalizeWipeSummary(organizationId, data)
}

export interface CreatePlatformDemoAccountInput {
  readonly label?: string
  readonly features: Partial<Record<PlanFeatureKey, boolean>>
  readonly limits: {
    readonly max_vehicles: number | null
    readonly max_team_members: number | null
    readonly max_drivers: number | null
  }
}

export interface CreatedPlatformDemoAccount {
  readonly demo: PlatformDemoAccountRow
  readonly credentials: {
    readonly email: string
    readonly password: string
  }
}

export async function fetchPlatformDemoAccounts(): Promise<PlatformDemoAccountRow[]> {
  const response = await invokeEdgeFunction<{ ok: boolean; demos?: PlatformDemoAccountRow[] }>(
    'platform-demos',
    { action: 'list' },
  )
  return response?.demos ?? []
}

export async function createPlatformDemoAccount(
  input: CreatePlatformDemoAccountInput,
): Promise<CreatedPlatformDemoAccount> {
  const response = await invokeEdgeFunction<{
    ok: boolean
    demo: PlatformDemoAccountRow
    credentials: { email: string; password: string }
  }>('platform-demos', {
    action: 'create',
    label: input.label?.trim() || undefined,
    features: input.features,
    limits: input.limits,
  })
  return {
    demo: response.demo,
    credentials: response.credentials,
  }
}

export async function deletePlatformDemoAccount(demoId: string): Promise<void> {
  await invokeEdgeFunction<{ ok: boolean }>('platform-demos', {
    action: 'delete',
    demo_id: demoId,
  })
}

// -----------------------------------------------------------------------------
// Platform Finance (partners, expenses, deposits, transfers, refunds)
// -----------------------------------------------------------------------------

export const PLATFORM_EXPENSE_CATEGORIES = [
  { value: 'hosting_cloud', label: 'Cloud & hosting' },
  { value: 'domains_tools', label: 'Domains & SaaS tools' },
  { value: 'marketing_ads', label: 'Marketing & ads' },
  { value: 'support_ops', label: 'Support & operations' },
  { value: 'salary_payout', label: 'Team & contractor payouts' },
  { value: 'taxes_legal', label: 'Taxes, fees & legal' },
  { value: 'travel_misc', label: 'Travel & office' },
  { value: 'other', label: 'Other' },
] as const

export const PLATFORM_EXPENSE_CATEGORY_LABELS: Readonly<Record<string, string>> =
  Object.fromEntries(PLATFORM_EXPENSE_CATEGORIES.map((item) => [item.value, item.label]))

function normalizePartnerBalances(raw: unknown): PlatformPartnerCurrencyBalance[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((entry): entry is Record<string, unknown> =>
      Boolean(entry && typeof entry === 'object'),
    )
    .map((entry) => ({
      currency: typeof entry.currency === 'string' ? entry.currency : 'INR',
      deposited_minor: asNumber(entry.deposited_minor as number | string | null),
      collections_minor: asNumber(entry.collections_minor as number | string | null),
      transfers_in_minor: asNumber(entry.transfers_in_minor as number | string | null),
      spent_minor: asNumber(entry.spent_minor as number | string | null),
      refunded_by_partner_minor: asNumber(
        entry.refunded_by_partner_minor as number | string | null,
      ),
      withdrawn_minor: asNumber(entry.withdrawn_minor as number | string | null),
      transfers_out_minor: asNumber(entry.transfers_out_minor as number | string | null),
      balance_minor: asNumber(entry.balance_minor as number | string | null),
    }))
}

function normalizeAccountBalances(raw: unknown): PlatformAccountBalance[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((entry): entry is Record<string, unknown> =>
      Boolean(entry && typeof entry === 'object'),
    )
    .map((entry) => ({
      currency: typeof entry.currency === 'string' ? entry.currency : 'INR',
      debit_minor: asNumber(entry.debit_minor as number | string | null),
      credit_minor: asNumber(entry.credit_minor as number | string | null),
      balance_minor: asNumber(entry.balance_minor as number | string | null),
    }))
}

function normalizeJournalLines(raw: unknown): PlatformFinanceJournalLine[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((entry): entry is Record<string, unknown> =>
      Boolean(entry && typeof entry === 'object'),
    )
    .map((entry) => ({
      id: typeof entry.id === 'string' ? entry.id : '',
      account_id: typeof entry.account_id === 'string' ? entry.account_id : '',
      account_code: typeof entry.account_code === 'string' ? entry.account_code : '',
      account_name: typeof entry.account_name === 'string' ? entry.account_name : '',
      account_type: (typeof entry.account_type === 'string'
        ? entry.account_type
        : 'asset') as PlatformAccountType,
      partner_id: typeof entry.partner_id === 'string' ? entry.partner_id : null,
      partner_name: typeof entry.partner_name === 'string' ? entry.partner_name : null,
      debit_minor: asNumber(entry.debit_minor as number | string | null),
      credit_minor: asNumber(entry.credit_minor as number | string | null),
      line_memo: typeof entry.line_memo === 'string' ? entry.line_memo : null,
    }))
}

export async function fetchPlatformFinanceSummary(): Promise<PlatformFinanceSummaryRow[]> {
  const { data, error } = await getSupabaseClient().rpc('platform_finance_summary')
  if (error) throw toAppError(error)
  return (data ?? []).map((row) => ({
    currency: row.currency,
    collected_total_minor: asNumber(row.collected_total_minor),
    refunded_total_minor: asNumber(row.refunded_total_minor),
    other_income_minor: asNumber(row.other_income_minor),
    net_revenue_minor: asNumber(row.net_revenue_minor),
    total_expenses_minor: asNumber(row.total_expenses_minor),
    total_deposits_minor: asNumber(row.total_deposits_minor),
    total_withdrawals_minor: asNumber(row.total_withdrawals_minor),
    net_profit_minor: asNumber(row.net_profit_minor),
    cash_and_bank_balance_minor: asNumber(row.cash_and_bank_balance_minor),
    combined_partner_balance_minor: asNumber(row.combined_partner_balance_minor),
    accounts_receivable_minor: asNumber(row.accounts_receivable_minor),
    accounts_payable_minor: asNumber(row.accounts_payable_minor),
    fixed_assets_minor: asNumber(row.fixed_assets_minor),
    net_tax_payable_minor: asNumber(row.net_tax_payable_minor),
  }))
}

export async function fetchPlatformFinanceAccounts(
  includeInactive = true,
): Promise<PlatformFinanceAccountRow[]> {
  const { data, error } = await getSupabaseClient().rpc('platform_finance_list_accounts', {
    p_include_inactive: includeInactive,
  })
  if (error) throw toAppError(error)
  return (data ?? []).map((row) => ({
    ...row,
    balances: normalizeAccountBalances(row.balances),
  }))
}

export async function upsertPlatformFinanceAccount(input: {
  id?: string | null
  code: string
  name: string
  accountType: PlatformAccountType
  subType: PlatformAccountSubType
  bankName?: string | null
  accountNumberLast4?: string | null
  defaultCurrency?: string
  notes?: string | null
  isActive?: boolean
}): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('platform_finance_upsert_account', {
    p_id: input.id ?? null,
    p_code: input.code,
    p_name: input.name,
    p_account_type: input.accountType,
    p_sub_type: input.subType,
    p_bank_name: input.bankName ?? null,
    p_account_number_last4: input.accountNumberLast4 ?? null,
    p_default_currency: input.defaultCurrency ?? 'INR',
    p_notes: input.notes ?? null,
    p_is_active: input.isActive ?? true,
  })
  if (error) throw toAppError(error)
  return String(data)
}

export async function fetchPlatformFinancePartners(): Promise<PlatformFinancePartnerRow[]> {
  const { data, error } = await getSupabaseClient().rpc('platform_finance_list_partners')
  if (error) throw toAppError(error)
  return (data ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    role_title: row.role_title ?? null,
    email: row.email ?? null,
    notes: row.notes ?? null,
    is_active: Boolean(row.is_active),
    created_at: row.created_at,
    wallet_account_id: row.wallet_account_id ?? null,
    balances: normalizePartnerBalances(row.balances),
  }))
}

export async function upsertPlatformFinancePartner(input: {
  id?: string | null
  name: string
  roleTitle?: string | null
  email?: string | null
  notes?: string | null
  isActive?: boolean
}): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('platform_finance_upsert_partner', {
    p_id: input.id ?? null,
    p_name: input.name,
    p_role_title: input.roleTitle ?? null,
    p_email: input.email ?? null,
    p_notes: input.notes ?? null,
    p_is_active: input.isActive ?? true,
  })
  if (error) throw toAppError(error)
  return String(data)
}

export async function deletePlatformFinancePartner(partnerId: string): Promise<boolean> {
  const { data, error } = await getSupabaseClient().rpc('platform_finance_delete_partner', {
    p_partner_id: partnerId,
  })
  if (error) throw toAppError(error)
  return Boolean(data)
}

export async function fetchPlatformFinanceEntries(filter?: {
  entryType?: PlatformFinanceEntryType | null
  partnerId?: string | null
  accountId?: string | null
  currency?: string | null
  limit?: number
}): Promise<PlatformFinanceEntryRow[]> {
  const { data, error } = await getSupabaseClient().rpc('platform_finance_list_entries', {
    p_entry_type: filter?.entryType ?? null,
    p_partner_id: filter?.partnerId ?? null,
    p_currency: filter?.currency ?? null,
    p_limit: filter?.limit ?? 200,
    p_account_id: filter?.accountId ?? null,
  })
  if (error) throw toAppError(error)
  return (data ?? []).map((row) => ({
    ...row,
    entry_type: row.entry_type,
    amount_minor: asNumber(row.amount_minor),
    tax_minor: asNumber(row.tax_minor),
  }))
}

export async function createPlatformFinanceEntry(input: {
  entryType: PlatformFinanceEntryType
  partnerId?: string | null
  toPartnerId?: string | null
  accountId?: string | null
  toAccountId?: string | null
  counterAccountId?: string | null
  amountMinor: number
  taxMinor?: number
  taxLabel?: string | null
  currency: string
  category?: string | null
  description: string
  reference?: string | null
  entryDate?: string | null
}): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('platform_finance_create_entry', {
    p_entry_type: input.entryType,
    p_partner_id: input.partnerId ?? null,
    p_to_partner_id: input.toPartnerId ?? null,
    p_amount_minor: input.amountMinor,
    p_currency: input.currency,
    p_category: input.category ?? null,
    p_description: input.description,
    p_reference: input.reference ?? null,
    p_entry_date: input.entryDate ?? null,
    p_account_id: input.accountId ?? null,
    p_to_account_id: input.toAccountId ?? null,
    p_counter_account_id: input.counterAccountId ?? null,
    p_tax_minor: input.taxMinor ?? 0,
    p_tax_label: input.taxLabel ?? null,
  })
  if (error) throw toAppError(error)
  return String(data)
}

export async function deletePlatformFinanceEntry(entryId: string): Promise<boolean> {
  const { data, error } = await getSupabaseClient().rpc('platform_finance_delete_entry', {
    p_entry_id: entryId,
  })
  if (error) throw toAppError(error)
  return Boolean(data)
}

export async function fetchPlatformFinancePayments(filter?: {
  status?: PlatformPaymentStatus | null
  organizationId?: string | null
  limit?: number
}): Promise<PlatformFinancePaymentRow[]> {
  const { data, error } = await getSupabaseClient().rpc('platform_finance_list_payments', {
    p_status: filter?.status ?? null,
    p_organization_id: filter?.organizationId ?? null,
    p_limit: filter?.limit ?? 200,
  })
  if (error) throw toAppError(error)
  return (data ?? []).map((row) => ({
    ...row,
    amount_minor: asNumber(row.amount_minor),
    refunded_amount_minor: asNumber(row.refunded_amount_minor),
  }))
}

export async function recordPlatformFinancePayment(input: {
  organizationId: string
  planId?: string | null
  amountMinor: number
  currency: string
  paidAt?: string | null
  partnerId?: string | null
  accountId?: string | null
  reference?: string | null
  notes?: string | null
}): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('platform_finance_record_payment', {
    p_organization_id: input.organizationId,
    p_plan_id: input.planId ?? null,
    p_amount_minor: input.amountMinor,
    p_currency: input.currency,
    p_paid_at: input.paidAt ?? null,
    p_partner_id: input.partnerId ?? null,
    p_reference: input.reference ?? null,
    p_notes: input.notes ?? null,
    p_account_id: input.accountId ?? null,
  })
  if (error) throw toAppError(error)
  return String(data)
}

export async function refundPlatformFinancePayment(input: {
  paymentId: string
  refundAmountMinor?: number | null
  refundReason?: string | null
  refundPartnerId?: string | null
  refundAccountId?: string | null
  cancelSubscription?: boolean
}): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('platform_finance_refund_payment', {
    p_payment_id: input.paymentId,
    p_refund_amount_minor: input.refundAmountMinor ?? null,
    p_refund_reason: input.refundReason ?? null,
    p_refund_partner_id: input.refundPartnerId ?? null,
    p_cancel_subscription: input.cancelSubscription ?? false,
    p_refund_account_id: input.refundAccountId ?? null,
  })
  if (error) throw toAppError(error)
  return String(data)
}

export async function fetchPlatformFinanceJournals(filter?: {
  fromDate?: string | null
  toDate?: string | null
  voucherType?: string | null
  accountId?: string | null
  currency?: string | null
  limit?: number
}): Promise<PlatformFinanceJournalRow[]> {
  const { data, error } = await getSupabaseClient().rpc('platform_finance_list_journals', {
    p_from_date: filter?.fromDate ?? null,
    p_to_date: filter?.toDate ?? null,
    p_voucher_type: filter?.voucherType ?? null,
    p_account_id: filter?.accountId ?? null,
    p_currency: filter?.currency ?? null,
    p_limit: filter?.limit ?? 200,
  })
  if (error) throw toAppError(error)
  return (data ?? []).map((row) => ({
    ...row,
    total_minor: asNumber(row.total_minor),
    lines: normalizeJournalLines(row.lines),
  }))
}

export async function createPlatformFinanceJournal(input: {
  entryDate: string
  currency: string
  narration: string
  reference?: string | null
  lines: readonly {
    account_id: string
    partner_id?: string | null
    debit_minor: number
    credit_minor: number
    line_memo?: string | null
  }[]
}): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('platform_finance_create_journal', {
    p_entry_date: input.entryDate,
    p_currency: input.currency,
    p_narration: input.narration,
    p_reference: input.reference ?? null,
    p_lines: input.lines.map((line) => ({
      account_id: line.account_id,
      partner_id: line.partner_id ?? null,
      debit_minor: line.debit_minor,
      credit_minor: line.credit_minor,
      line_memo: line.line_memo ?? null,
    })),
  })
  if (error) throw toAppError(error)
  return String(data)
}

export async function deletePlatformFinanceJournal(journalId: string): Promise<boolean> {
  const { data, error } = await getSupabaseClient().rpc('platform_finance_delete_journal', {
    p_journal_id: journalId,
  })
  if (error) throw toAppError(error)
  return Boolean(data)
}

export async function fetchPlatformAccountLedger(filter: {
  accountId: string
  fromDate?: string | null
  toDate?: string | null
  currency?: string | null
}): Promise<PlatformAccountLedgerRow[]> {
  const { data, error } = await getSupabaseClient().rpc('platform_finance_account_ledger', {
    p_account_id: filter.accountId,
    p_from_date: filter.fromDate ?? null,
    p_to_date: filter.toDate ?? null,
    p_currency: filter.currency ?? null,
  })
  if (error) throw toAppError(error)
  return (data ?? []).map((row) => ({
    ...row,
    debit_minor: asNumber(row.debit_minor),
    credit_minor: asNumber(row.credit_minor),
    opening_balance_minor: asNumber(row.opening_balance_minor),
    running_balance_minor: asNumber(row.running_balance_minor),
  }))
}

export async function fetchPlatformTrialBalance(filter?: {
  fromDate?: string | null
  asOfDate?: string | null
  currency?: string | null
}): Promise<PlatformTrialBalanceRow[]> {
  const { data, error } = await getSupabaseClient().rpc('platform_finance_trial_balance', {
    p_from_date: filter?.fromDate ?? null,
    p_as_of_date: filter?.asOfDate ?? null,
    p_currency: filter?.currency ?? null,
  })
  if (error) throw toAppError(error)
  return (data ?? []).map((row) => ({
    ...row,
    period_debit_minor: asNumber(row.period_debit_minor),
    period_credit_minor: asNumber(row.period_credit_minor),
    closing_debit_minor: asNumber(row.closing_debit_minor),
    closing_credit_minor: asNumber(row.closing_credit_minor),
  }))
}

export async function fetchPlatformStatements(filter?: {
  fromDate?: string | null
  asOfDate?: string | null
  currency?: string | null
}): Promise<PlatformStatementRow[]> {
  const { data, error } = await getSupabaseClient().rpc('platform_finance_statements', {
    p_from_date: filter?.fromDate ?? null,
    p_as_of_date: filter?.asOfDate ?? null,
    p_currency: filter?.currency ?? null,
  })
  if (error) throw toAppError(error)
  return (data ?? []).map((row) => ({
    ...row,
    amount_minor: asNumber(row.amount_minor),
  }))
}

export async function fetchPlatformCashFlow(filter?: {
  fromDate?: string | null
  toDate?: string | null
  currency?: string | null
}): Promise<PlatformCashFlowRow[]> {
  const { data, error } = await getSupabaseClient().rpc('platform_finance_cash_flow', {
    p_from_date: filter?.fromDate ?? null,
    p_to_date: filter?.toDate ?? null,
    p_currency: filter?.currency ?? null,
  })
  if (error) throw toAppError(error)
  return (data ?? []).map((row) => ({
    ...row,
    opening_cash_minor: asNumber(row.opening_cash_minor),
    operating_inflow_minor: asNumber(row.operating_inflow_minor),
    operating_outflow_minor: asNumber(row.operating_outflow_minor),
    operating_net_minor: asNumber(row.operating_net_minor),
    investing_net_minor: asNumber(row.investing_net_minor),
    financing_inflow_minor: asNumber(row.financing_inflow_minor),
    financing_outflow_minor: asNumber(row.financing_outflow_minor),
    financing_net_minor: asNumber(row.financing_net_minor),
    net_cash_change_minor: asNumber(row.net_cash_change_minor),
    closing_cash_minor: asNumber(row.closing_cash_minor),
  }))
}

export async function fetchPlatformTaxSummary(filter?: {
  fromDate?: string | null
  toDate?: string | null
  currency?: string | null
}): Promise<PlatformTaxSummaryRow[]> {
  const { data, error } = await getSupabaseClient().rpc('platform_finance_tax_summary', {
    p_from_date: filter?.fromDate ?? null,
    p_to_date: filter?.toDate ?? null,
    p_currency: filter?.currency ?? null,
  })
  if (error) throw toAppError(error)
  return (data ?? []).map((row) => ({
    ...row,
    output_tax_minor: asNumber(row.output_tax_minor),
    input_tax_minor: asNumber(row.input_tax_minor),
    net_tax_payable_minor: asNumber(row.net_tax_payable_minor),
  }))
}

export async function fetchPlatformFinanceLockDate(): Promise<string | null> {
  const { data, error } = await getSupabaseClient().rpc('platform_finance_get_lock_date')
  if (error) throw toAppError(error)
  return data ? String(data) : null
}

export async function setPlatformFinanceLockDate(lockDate: string | null): Promise<string | null> {
  const { data, error } = await getSupabaseClient().rpc('platform_finance_set_lock_date', {
    p_lock_date: lockDate || null,
  })
  if (error) throw toAppError(error)
  return data ? String(data) : null
}

export async function fetchPlatformFinanceBills(filter?: {
  status?: PlatformBillStatus | null
  limit?: number
}): Promise<PlatformFinanceBillRow[]> {
  const { data, error } = await getSupabaseClient().rpc('platform_finance_list_bills', {
    p_status: filter?.status ?? null,
    p_limit: filter?.limit ?? 200,
  })
  if (error) throw toAppError(error)
  return (data ?? []).map((row) => ({
    ...row,
    subtotal_minor: asNumber(row.subtotal_minor),
    tax_minor: asNumber(row.tax_minor),
    total_minor: asNumber(row.total_minor),
    paid_minor: asNumber(row.paid_minor),
    balance_minor: asNumber(row.balance_minor),
  }))
}

export async function createPlatformFinanceBill(input: {
  vendorName: string
  billNo?: string | null
  billDate?: string | null
  dueDate?: string | null
  currency: string
  expenseAccountId?: string | null
  subtotalMinor: number
  taxMinor?: number
  taxLabel?: string | null
  description: string
  partnerId?: string | null
  notes?: string | null
}): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('platform_finance_create_bill', {
    p_vendor_name: input.vendorName,
    p_bill_no: input.billNo ?? null,
    p_bill_date: input.billDate ?? null,
    p_due_date: input.dueDate ?? null,
    p_currency: input.currency,
    p_expense_account_id: input.expenseAccountId ?? null,
    p_subtotal_minor: input.subtotalMinor,
    p_tax_minor: input.taxMinor ?? 0,
    p_tax_label: input.taxLabel ?? null,
    p_description: input.description,
    p_partner_id: input.partnerId ?? null,
    p_notes: input.notes ?? null,
  })
  if (error) throw toAppError(error)
  return String(data)
}

export async function payPlatformFinanceBill(input: {
  billId: string
  amountMinor: number
  accountId: string
  paymentDate?: string | null
  partnerId?: string | null
  reference?: string | null
  notes?: string | null
}): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('platform_finance_pay_bill', {
    p_bill_id: input.billId,
    p_amount_minor: input.amountMinor,
    p_account_id: input.accountId,
    p_payment_date: input.paymentDate ?? null,
    p_partner_id: input.partnerId ?? null,
    p_reference: input.reference ?? null,
    p_notes: input.notes ?? null,
  })
  if (error) throw toAppError(error)
  return String(data)
}

export async function deletePlatformFinanceBill(billId: string): Promise<boolean> {
  const { data, error } = await getSupabaseClient().rpc('platform_finance_delete_bill', {
    p_bill_id: billId,
  })
  if (error) throw toAppError(error)
  return Boolean(data)
}

export async function fetchPlatformFinanceReceivables(filter?: {
  status?: PlatformBillStatus | null
  limit?: number
}): Promise<PlatformFinanceReceivableRow[]> {
  const { data, error } = await getSupabaseClient().rpc('platform_finance_list_receivables', {
    p_status: filter?.status ?? null,
    p_limit: filter?.limit ?? 200,
  })
  if (error) throw toAppError(error)
  return (data ?? []).map((row) => ({
    ...row,
    subtotal_minor: asNumber(row.subtotal_minor),
    tax_minor: asNumber(row.tax_minor),
    total_minor: asNumber(row.total_minor),
    collected_minor: asNumber(row.collected_minor),
    balance_minor: asNumber(row.balance_minor),
  }))
}

export async function createPlatformFinanceReceivable(input: {
  customerName: string
  organizationId?: string | null
  invoiceNo?: string | null
  issueDate?: string | null
  dueDate?: string | null
  currency: string
  incomeAccountId?: string | null
  subtotalMinor: number
  taxMinor?: number
  taxLabel?: string | null
  description: string
  notes?: string | null
}): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('platform_finance_create_receivable', {
    p_customer_name: input.customerName,
    p_organization_id: input.organizationId ?? null,
    p_invoice_no: input.invoiceNo ?? null,
    p_issue_date: input.issueDate ?? null,
    p_due_date: input.dueDate ?? null,
    p_currency: input.currency,
    p_income_account_id: input.incomeAccountId ?? null,
    p_subtotal_minor: input.subtotalMinor,
    p_tax_minor: input.taxMinor ?? 0,
    p_tax_label: input.taxLabel ?? null,
    p_description: input.description,
    p_notes: input.notes ?? null,
  })
  if (error) throw toAppError(error)
  return String(data)
}

export async function collectPlatformFinanceReceivable(input: {
  receivableId: string
  amountMinor: number
  accountId: string
  paymentDate?: string | null
  partnerId?: string | null
  reference?: string | null
  notes?: string | null
}): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('platform_finance_collect_receivable', {
    p_receivable_id: input.receivableId,
    p_amount_minor: input.amountMinor,
    p_account_id: input.accountId,
    p_payment_date: input.paymentDate ?? null,
    p_partner_id: input.partnerId ?? null,
    p_reference: input.reference ?? null,
    p_notes: input.notes ?? null,
  })
  if (error) throw toAppError(error)
  return String(data)
}

export async function deletePlatformFinanceReceivable(receivableId: string): Promise<boolean> {
  const { data, error } = await getSupabaseClient().rpc('platform_finance_delete_receivable', {
    p_receivable_id: receivableId,
  })
  if (error) throw toAppError(error)
  return Boolean(data)
}
