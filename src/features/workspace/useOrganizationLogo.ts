import { useQuery } from '@tanstack/react-query'

import { queryKeys } from '@/lib/query/keys'
import type { Organization } from '@/types/database'

import { createLogoSignedUrl } from './api'

/**
 * Resolves a displayable URL for a private agency image (logo, signature, or seal).
 *
 * The bucket is private, so there is no stable public URL to store on the
 * organization row: a signed URL is minted per session and refreshed before it
 * expires. `staleTime` is kept comfortably under the signature lifetime so the
 * interface never renders a link that has already lapsed.
 */
const SIGNED_URL_TTL_SECONDS = 3600

export function useOrganizationLogo(organizationId: string, logoPath: string | null | undefined) {
  const resolvedPath = logoPath ?? null
  return useQuery({
    queryKey: queryKeys.organizationLogo(organizationId, resolvedPath),
    queryFn: () => createLogoSignedUrl(resolvedPath!, SIGNED_URL_TTL_SECONDS),
    enabled: resolvedPath !== null,
    staleTime: (SIGNED_URL_TTL_SECONDS - 300) * 1000,
    gcTime: SIGNED_URL_TTL_SECONDS * 1000,
    retry: 1,
  })
}

export function useOrganizationBrandingMedia(
  organization: Pick<Organization, 'id' | 'logo_path' | 'signature_path' | 'seal_path'>,
) {
  const { data: logoUrl } = useOrganizationLogo(organization.id, organization.logo_path)
  const { data: signatureUrl } = useOrganizationLogo(organization.id, organization.signature_path)
  const { data: sealUrl } = useOrganizationLogo(organization.id, organization.seal_path)
  return {
    logoUrl: logoUrl ?? null,
    signatureUrl: signatureUrl ?? null,
    sealUrl: sealUrl ?? null,
  }
}
