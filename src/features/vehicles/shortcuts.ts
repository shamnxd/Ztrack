import { issueContract, fetchRentalContracts } from '@/features/rentals/api'
import { contractFileName, renderContractPdf } from '@/features/rentals/contract-pdf'
import { createLogoSignedUrl } from '@/features/workspace/api'
import { getSupabaseClient } from '@/lib/supabase/client'
import { toAppError } from '@/lib/supabase/errors'

export interface VehicleAgreementShortcutResult {
  readonly kind: 'downloaded' | 'navigate_rental' | 'no_rental'
  readonly rentalId?: string
  readonly message?: string
}

/**
 * Finds the active or most recent non-cancelled rental for a vehicle, loads (or
 * issues) its latest rental contract PDF, and downloads/opens it cleanly.
 */
export async function openVehicleRentalAgreement(options: {
  organizationId: string
  logoPath: string | null
  vehicleId: string
  preferredRentalId?: string | null
  canIssue?: boolean
}): Promise<VehicleAgreementShortcutResult> {
  let targetRentalId = options.preferredRentalId ?? null
  let targetRentalStatus: string | null = null

  if (!targetRentalId) {
    const { data, error } = await getSupabaseClient()
      .from('rentals')
      .select('id, status')
      .eq('organization_id', options.organizationId)
      .eq('vehicle_id', options.vehicleId)
      .neq('status', 'cancelled')
      .order('picked_up_at', { ascending: false, nullsFirst: false })
      .order('starts_at', { ascending: false })
      .limit(5)

    if (error) throw toAppError(error)
    const rows = data ?? []
    const active = rows.find((r) => r.status === 'active') ?? rows[0]
    if (!active) {
      return {
        kind: 'no_rental',
        message: 'No active or past rental agreement was found for this vehicle.',
      }
    }
    targetRentalId = active.id
    targetRentalStatus = active.status
  }

  let contracts = await fetchRentalContracts(targetRentalId)
  if (contracts.length === 0) {
    if (options.canIssue && targetRentalStatus !== 'draft') {
      try {
        const issued = await issueContract(targetRentalId, 'Opened from fleet vehicle shortcut')
        contracts = [issued]
      } catch {
        return {
          kind: 'navigate_rental',
          rentalId: targetRentalId,
          message: 'Open rental to issue its agreement first.',
        }
      }
    } else {
      return {
        kind: 'navigate_rental',
        rentalId: targetRentalId,
        message: 'No signed or issued contract yet — opening the rental.',
      }
    }
  }

  const latest = contracts[0]!
  let logoUrl: string | null = null
  if (options.logoPath) {
    try {
      logoUrl = await createLogoSignedUrl(options.logoPath, 600)
    } catch {
      logoUrl = null
    }
  }

  const blob = await renderContractPdf(latest.snapshot, logoUrl)
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = contractFileName(latest.snapshot)
  link.click()
  URL.revokeObjectURL(url)

  return { kind: 'downloaded', rentalId: targetRentalId }
}
