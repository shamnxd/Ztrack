import type { AgreementTemplateId, ContractSnapshot } from '@/types/database'

export interface ContractTemplateDefinition {
  readonly id: AgreementTemplateId
  readonly name: string
  readonly summary: string
  readonly badge: string
}

/**
 * Private contract PDF template catalog.
 *
 * Only Platform Admin reads this list to assign a template to an agency;
 * individual agencies cannot browse or switch between private templates.
 */
export const PRIVATE_CONTRACT_TEMPLATES: readonly ContractTemplateDefinition[] = [
  {
    id: 'standard',
    name: 'Standard Modern',
    summary:
      'Clean contemporary Ztrack A4 layout with tinted summary panels, itemized charges, handover condition, and full terms.',
    badge: 'Default',
  },
  {
    id: 'classic_corporate',
    name: 'Classic Executive',
    summary:
      'Formal bordered corporate agreement with centered agency masthead, framed metadata strip, ledger grid, and dual signature boxes.',
    badge: 'Executive',
  },
  {
    id: 'compact_desk',
    name: 'Compact Desk (1-Page Focus)',
    summary:
      'High-density counter-print layout fitting renter, vehicle, mileage allowance, charges, and signatures cleanly onto one primary page.',
    badge: 'Compact',
  },
  {
    id: 'bilingual_om',
    name: 'Bilingual Arabic & English',
    summary:
      'Bilingual Arabic & English agreement with Page 1 inspection diagram (OUT / IN), mileage/fuel grid, and Page 2 bilingual clauses.',
    badge: 'Bilingual AR/EN',
  },
]

export function getContractTemplateMeta(id: AgreementTemplateId): ContractTemplateDefinition {
  return (
    PRIVATE_CONTRACT_TEMPLATES.find((entry) => entry.id === id) ?? PRIVATE_CONTRACT_TEMPLATES[0]!
  )
}

export function resolveContractTemplate(snapshot: ContractSnapshot): AgreementTemplateId {
  if (snapshot.agency.agreement_template) {
    return snapshot.agency.agreement_template
  }
  return snapshot.agency.bilingual_agreement_enabled ? 'bilingual_om' : 'standard'
}

/**
 * Whether the agency's assigned contract template is the Bilingual Arabic & English (`bilingual_om`) layout.
 * Requires the resolved template setting to match `bilingual_om` when loaded, falling back to `hasBilingualFeature`
 * only while settings have not yet resolved.
 */
export function isBilingualContractTemplateActive(
  agreementTemplate: AgreementTemplateId | null | undefined,
  hasBilingualFeature: boolean,
): boolean {
  if (agreementTemplate) {
    return agreementTemplate === 'bilingual_om'
  }
  return hasBilingualFeature
}

/**
 * Resolves the effective handover readings for the vehicle currently on the contract.
 * When a contract has mid-rental replacement legs (`vehicle_assignments`), uses the
 * current/matching replacement leg's outgoing odometer & fuel instead of the initial
 * vehicle's starting reading.
 */
export function resolveActiveHandover(
  snapshot: Pick<ContractSnapshot, 'vehicle' | 'handover' | 'vehicle_assignments'>,
) {
  const { vehicle, handover, vehicle_assignments: assignments } = snapshot
  const activeLeg =
    assignments && assignments.length > 0
      ? ([...assignments].reverse().find((leg) => vehicle && leg.vehicle_id === vehicle.id) ??
        assignments[assignments.length - 1] ??
        null)
      : null

  const pickupOdometer = activeLeg?.odometer_out ?? handover?.pickup_odometer ?? null
  const pickupFuelPercent = activeLeg?.fuel_out ?? handover?.pickup_fuel_percent ?? null
  const returnOdometer = handover?.return_odometer ?? null
  const returnFuelPercent = handover?.return_fuel_percent ?? null
  const totalDrivenKm =
    handover?.total_driven_km ??
    (pickupOdometer !== null && returnOdometer !== null
      ? Math.max(0, returnOdometer - pickupOdometer)
      : null)

  return {
    pickupOdometer,
    pickupFuelPercent,
    returnOdometer,
    returnFuelPercent,
    totalDrivenKm,
  }
}
