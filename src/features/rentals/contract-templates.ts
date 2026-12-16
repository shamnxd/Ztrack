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
