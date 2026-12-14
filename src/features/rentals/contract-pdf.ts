import type { DocumentProps } from '@react-pdf/renderer'
import { createElement, type ReactElement } from 'react'

import { resolveSafeImageForPdf } from '@/lib/pdf/pdf-assets'
import type { ContractSnapshot } from '@/types/database'

export interface ContractPdfAssets {
  readonly logoUrl?: string | null
  readonly renterSignatureUrl?: string | null
  readonly agencySignatureUrl?: string | null
  readonly agencySealUrl?: string | null
}

function normalizeAssets(logoUrlOrAssets?: string | ContractPdfAssets | null): ContractPdfAssets {
  if (typeof logoUrlOrAssets === 'string') {
    return { logoUrl: logoUrlOrAssets }
  }
  if (!logoUrlOrAssets) {
    return {}
  }
  return logoUrlOrAssets
}

/**
 * Turning the contract component into PDF bytes.
 *
 * Kept apart from the component so the document stays a pure function of the
 * snapshot and its media assets, and can be rendered in Node by the test suite.
 */
export async function contractElement(
  snapshot: ContractSnapshot,
  logoUrlOrAssets?: string | ContractPdfAssets | null,
): Promise<ReactElement<DocumentProps>> {
  const assets = normalizeAssets(logoUrlOrAssets)
  const { ContractDocument } = await import('./contract-document')
  return createElement(ContractDocument, {
    snapshot,
    logoUrl: assets.logoUrl ?? null,
    renterSignatureUrl: assets.renterSignatureUrl ?? null,
    agencySignatureUrl: assets.agencySignatureUrl ?? null,
    agencySealUrl: assets.agencySealUrl ?? null,
  }) as unknown as ReactElement<DocumentProps>
}

export async function renderContractPdf(
  snapshot: ContractSnapshot,
  logoUrlOrAssets?: string | ContractPdfAssets | null,
): Promise<Blob> {
  const raw = normalizeAssets(logoUrlOrAssets)
  const [logoUrl, renterSignatureUrl, agencySignatureUrl, agencySealUrl] = await Promise.all([
    resolveSafeImageForPdf(raw.logoUrl),
    resolveSafeImageForPdf(raw.renterSignatureUrl),
    resolveSafeImageForPdf(raw.agencySignatureUrl),
    resolveSafeImageForPdf(raw.agencySealUrl),
  ])

  const [{ pdf }, element] = await Promise.all([
    import('@react-pdf/renderer'),
    contractElement(snapshot, {
      logoUrl,
      renterSignatureUrl,
      agencySignatureUrl,
      agencySealUrl,
    }),
  ])
  return pdf(element).toBlob()
}

/** Filename an agency would recognise in their downloads folder. */
export function contractFileName(snapshot: ContractSnapshot): string {
  const safeNumber = snapshot.contract_number.replace(/[^A-Za-z0-9-]/g, '')
  const suffix = snapshot.version > 1 ? `-v${snapshot.version}` : ''
  return `${safeNumber}${suffix}.pdf`
}
