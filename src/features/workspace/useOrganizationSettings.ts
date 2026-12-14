import { useQuery } from '@tanstack/react-query'
import { useContext, useEffect, useMemo } from 'react'

import { isPlanFeatureEnabled } from '@/features/subscription/features'
import { DEFAULT_COMPLIANCE_LEAD_DAYS, type ComplianceOptions } from '@/lib/compliance/expiry'
import { setDateTimeFormatPreferences } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { isRtlLocale } from '@/lib/i18n/regions'
import { queryKeys } from '@/lib/query/keys'

import { fetchOrganizationSettings } from './api'
import { WorkspaceContext, useOrganization } from './workspace-context'

/** Operational preferences for the active agency. */
export function useOrganizationSettings() {
  const organization = useOrganization()

  const query = useQuery({
    queryKey: queryKeys.organizationSettings(organization.id),
    queryFn: () => fetchOrganizationSettings(organization.id),
    staleTime: 5 * 60_000,
  })

  useEffect(() => {
    if (query.data) {
      setDateTimeFormatPreferences({
        dateFormat: query.data.date_format,
        timeFormat: query.data.time_format,
      })
    }
  }, [query.data])

  return query
}

/**
 * The two inputs every expiry calculation needs: the agency's time zone and its
 * chosen warning window.
 *
 * Resolved once here so no component reaches for `new Date()` or hard-codes
 * "30 days" of its own — that is precisely how several slightly different
 * versions of the same rule end up in a codebase.
 */
export function useComplianceOptions(): ComplianceOptions {
  const organization = useOrganization()
  const { data: settings } = useOrganizationSettings()

  const leadDays = settings?.compliance_reminder_lead_days ?? DEFAULT_COMPLIANCE_LEAD_DAYS

  return useMemo(
    () => ({ timeZone: organization.time_zone, leadDays }),
    [organization.time_zone, leadDays],
  )
}

/** Distance unit for odometer display, defaulting to kilometres. */
export function useDistanceUnit(): 'km' | 'mi' {
  const { data: settings } = useOrganizationSettings()
  return settings?.distance_unit === 'mi' ? 'mi' : 'km'
}

/**
 * Show Arabic-specific fields only for Arabic users/workspaces (active Arabic UI
 * locale, Arabic workspace locale, or the bilingual Arabic agreement plan feature).
 * Reads `WorkspaceContext` directly so standalone component tests without a provider stay safe.
 */
export function useShowArabicFields(): boolean {
  const { locale: uiLocale } = useAppTranslation()
  const workspace = useContext(WorkspaceContext)

  return (
    isRtlLocale(uiLocale) ||
    Boolean(
      workspace &&
      ((workspace.organization !== null && isRtlLocale(workspace.organization.locale)) ||
        isPlanFeatureEnabled(workspace.planLimits, 'bilingual_arabic_agreement')),
    )
  )
}
