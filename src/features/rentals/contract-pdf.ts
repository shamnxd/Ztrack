import type { DocumentProps } from '@react-pdf/renderer'
import { createElement, type ReactElement } from 'react'

import { type PdfShareTarget, resolveSafeImageForPdf, sharePdfBlob } from '@/lib/pdf/pdf-assets'
import type { ContractSnapshot, RentalContract } from '@/types/database'

export interface ContractPdfAssets {
  readonly logoUrl?: string | null
  readonly renterSignatureUrl?: string | null
  readonly signedAt?: string | null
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
    signedAt: assets.signedAt ?? null,
  }) as unknown as ReactElement<DocumentProps>
}

export async function renderContractPdf(
  snapshot: ContractSnapshot,
  logoUrlOrAssets?: string | ContractPdfAssets | null,
): Promise<Blob> {
  const raw = normalizeAssets(logoUrlOrAssets)
  const [logoUrl, renterSignatureUrl] = await Promise.all([
    resolveSafeImageForPdf(raw.logoUrl),
    resolveSafeImageForPdf(raw.renterSignatureUrl),
  ])

  const [{ pdf }, element] = await Promise.all([
    import('@react-pdf/renderer'),
    contractElement(snapshot, {
      logoUrl,
      renterSignatureUrl,
      signedAt: raw.signedAt ?? null,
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

/**
 * Shares an already-rendered contract PDF Blob without downloading. Returns a
 * `PdfShareTarget` when native file sharing is unavailable so the UI can show
 * a fallback share dialog.
 */
export async function shareContractPdfBlob(
  contract: Pick<RentalContract, 'contract_number' | 'snapshot'>,
  blob: Blob,
  options?: { readonly onView?: () => void },
): Promise<PdfShareTarget | null> {
  const fileName = contractFileName(contract.snapshot)
  const vehicleLabel = [
    contract.snapshot.vehicle.make,
    contract.snapshot.vehicle.model,
    contract.snapshot.vehicle.registration_plate,
  ]
    .filter(Boolean)
    .join(' ')
  const shareText = `Rental agreement ${contract.contract_number} · ${contract.snapshot.renter.display_name}${vehicleLabel ? ` · ${vehicleLabel}` : ''}`
  const result = await sharePdfBlob(blob, fileName, {
    title: `Contract ${contract.contract_number}`,
    text: shareText,
  })
  if (result === 'unsupported') {
    return {
      blob,
      fileName,
      title: `Contract ${contract.contract_number}`,
      description: `${contract.snapshot.renter.display_name}${vehicleLabel ? ` · ${vehicleLabel}` : ''}`,
      shareText,
      recipientPhone: contract.snapshot.renter.phone,
      recipientEmail: contract.snapshot.renter.email,
      onView: options?.onView,
    }
  }
  return null
}
