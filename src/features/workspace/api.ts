import { normalizePlanLimits } from '@/features/platform/api'
import { getSupabaseClient } from '@/lib/supabase/client'
import { AppError, toAppError } from '@/lib/supabase/errors'
import { SENSITIVE_FILE_CACHE_CONTROL, detectImageType } from '@/lib/supabase/storage'
import type {
  Organization,
  OrganizationSettings,
  PlanLimits,
  SubscriptionStatus,
  TablesUpdate,
} from '@/types/database'

import type { WorkspaceMembership } from './workspace-context'

/**
 * Loads every agency the signed-in user belongs to.
 *
 * Two plain queries rather than one embedded select. Row Level Security already
 * restricts `organizations` to the caller's agencies, so the scoping is enforced
 * server-side either way — and keeping the queries flat means the tenant filter
 * lives in one place (the policy) instead of being restated in a join.
 */
export async function fetchWorkspaces(userId: string): Promise<WorkspaceMembership[]> {
  const supabase = getSupabaseClient()

  const [
    organizationsResult,
    membershipsResult,
    planSelectedResult,
    planLimitsResult,
    subscriptionStatesResult,
  ] = await Promise.all([
    supabase.from('organizations').select('*'),
    supabase.from('organization_members').select('*').eq('user_id', userId).eq('status', 'active'),
    supabase.rpc('my_plan_selected_organizations'),
    supabase.rpc('my_agency_plan_limits'),
    supabase.rpc('my_agency_subscription_states'),
  ])

  if (organizationsResult.error) throw toAppError(organizationsResult.error)
  if (membershipsResult.error) throw toAppError(membershipsResult.error)
  if (planSelectedResult.error) throw toAppError(planSelectedResult.error)
  if (planLimitsResult.error) throw toAppError(planLimitsResult.error)
  if (subscriptionStatesResult.error) throw toAppError(subscriptionStatesResult.error)

  const planSelectedOrgIds = new Set(planSelectedResult.data ?? [])
  const planLimitsByOrgId = new Map<string, PlanLimits>(
    (planLimitsResult.data ?? []).map((row) => [
      row.organization_id,
      normalizePlanLimits(row.limits),
    ]),
  )
  const subscriptionStateByOrgId = new Map<
    string,
    { status: SubscriptionStatus | null; isExpired: boolean }
  >(
    (subscriptionStatesResult.data ?? []).map((row) => [
      row.organization_id,
      { status: row.status, isExpired: Boolean(row.is_expired) },
    ]),
  )
  const organizationsById = new Map<string, Organization>(
    (organizationsResult.data ?? []).map((organization) => [organization.id, organization]),
  )

  return (membershipsResult.data ?? [])
    .flatMap((membership) => {
      const organization = organizationsById.get(membership.organization_id)
      const subscriptionState = subscriptionStateByOrgId.get(membership.organization_id)
      // A membership without a readable organization means the row was removed
      // between the two queries. Drop it rather than rendering a broken entry.
      return organization
        ? [
            {
              organization,
              membership,
              planSelected: planSelectedOrgIds.has(organization.id),
              planLimits: planLimitsByOrgId.get(organization.id) ?? {},
              subscriptionStatus: subscriptionState?.status ?? null,
              isSubscriptionExpired: subscriptionState?.isExpired ?? false,
              isSubscriptionPastDue: subscriptionState?.status === 'past_due',
            },
          ]
        : []
    })
    .sort((a, b) => a.organization.name.localeCompare(b.organization.name))
}

export async function fetchOrganizationSettings(
  organizationId: string,
): Promise<OrganizationSettings | null> {
  const { data, error } = await getSupabaseClient()
    .from('organization_settings')
    .select('*')
    .eq('organization_id', organizationId)
    .maybeSingle()

  if (error) throw toAppError(error)
  return data
}

export async function updateOrganization(
  organizationId: string,
  changes: TablesUpdate<'organizations'>,
): Promise<Organization> {
  const { data, error } = await getSupabaseClient()
    .from('organizations')
    .update(changes)
    .eq('id', organizationId)
    .select('*')
    .single()

  if (error) throw toAppError(error)
  return data
}

export async function updateOrganizationSettings(
  organizationId: string,
  changes: TablesUpdate<'organization_settings'>,
): Promise<OrganizationSettings> {
  const { data, error } = await getSupabaseClient()
    .from('organization_settings')
    .update(changes)
    .eq('organization_id', organizationId)
    .select('*')
    .single()

  if (error) throw toAppError(error)
  return data
}

export const LOGO_BUCKET = 'organization-logos'
export const LOGO_MAX_BYTES = 2 * 1024 * 1024
export const LOGO_ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const

export type OrganizationBrandingAssetKind = 'logo' | 'org-signature' | 'org-seal'

/**
 * Uploads an agency branding image (logo, signature, or seal) to the private
 * `organization-logos` bucket.
 *
 * The object key must begin with the organization id — the storage policies
 * read that first path segment to decide who may read and write the object, so
 * the key is part of the security model rather than a naming convention.
 *
 * SVG is refused: it is an executable document format, and accepting arbitrary
 * SVG would place script content on the storage origin.
 */
export async function uploadOrganizationAsset(
  organizationId: string,
  kind: OrganizationBrandingAssetKind,
  file: File,
): Promise<string> {
  if (file.size > LOGO_MAX_BYTES) {
    throw new AppError('validation', 'Choose an image smaller than 2 MB.')
  }

  const contentType = await detectImageType(file)
  if (!contentType) {
    throw new AppError('validation', 'Choose a PNG, JPEG or WebP image.')
  }

  const extension =
    contentType === 'image/png' ? 'png' : contentType === 'image/webp' ? 'webp' : 'jpg'
  // A new key per upload so caches and signed URLs cannot serve the old image.
  const path = `${organizationId}/${kind}-${Date.now()}.${extension}`

  const { error } = await getSupabaseClient()
    .storage.from(LOGO_BUCKET)
    .upload(path, file, {
      cacheControl: kind === 'logo' ? '3600' : SENSITIVE_FILE_CACHE_CONTROL,
      upsert: false,
      contentType,
    })

  if (error) throw toAppError(error)
  return path
}

export function uploadOrganizationLogo(organizationId: string, file: File): Promise<string> {
  return uploadOrganizationAsset(organizationId, 'logo', file)
}

export async function removeOrganizationLogo(path: string): Promise<void> {
  const { error } = await getSupabaseClient().storage.from(LOGO_BUCKET).remove([path])
  if (error) throw toAppError(error)
}

export function isOrganizationAssetPath(path: string): boolean {
  return path.includes('/logo-') || path.includes('/org-signature-') || path.includes('/org-seal-')
}

/**
 * A short-lived URL for an asset in the private `organization-logos` bucket.
 */
export async function createLogoSignedUrl(path: string, expiresInSeconds = 3600): Promise<string> {
  const { data, error } = await getSupabaseClient()
    .storage.from(LOGO_BUCKET)
    .createSignedUrl(path, expiresInSeconds)

  if (error) throw toAppError(error)
  return data.signedUrl
}
