import type { DocumentProps } from '@react-pdf/renderer'
import { createElement, type ReactElement } from 'react'

import {
  downloadPdfBlob,
  openPdfBlobForPrint,
  openPdfBlobInTab,
  type PdfShareTarget,
  resolveSafeImageForPdf,
  sharePdfBlob,
} from '@/lib/pdf/pdf-assets'
import type { Organization, Quotation } from '@/types/database'

export interface QuotationPdfAssets {
  readonly logoUrl?: string | null
  readonly sealUrl?: string | null
  readonly signatureUrl?: string | null
}

export function quotationFileName(
  quotation: Pick<Quotation, 'quotation_number' | 'recipient_name'>,
): string {
  const safeNo = quotation.quotation_number.replace(/[^A-Za-z0-9-_]/g, '') || 'Quotation'
  return `${safeNo}.pdf`
}

export async function quotationElement(
  quotation: Quotation,
  organization: Pick<Organization, 'name' | 'legal_name' | 'name_ar' | 'phone' | 'email'>,
  assets: QuotationPdfAssets = {},
): Promise<ReactElement<DocumentProps>> {
  const { QuotationDocument } = await import('./quotation-document')
  return createElement(QuotationDocument, {
    quotation,
    organization,
    logoUrl: assets.logoUrl ?? null,
    sealUrl: assets.sealUrl ?? null,
    signatureUrl: assets.signatureUrl ?? null,
  }) as unknown as ReactElement<DocumentProps>
}

export async function renderQuotationPdf(
  quotation: Quotation,
  organization: Pick<Organization, 'name' | 'legal_name' | 'name_ar' | 'phone' | 'email'>,
  rawAssets: QuotationPdfAssets = {},
): Promise<Blob> {
  const [logoUrl, sealUrl, signatureUrl] = await Promise.all([
    resolveSafeImageForPdf(rawAssets.logoUrl),
    resolveSafeImageForPdf(rawAssets.sealUrl),
    resolveSafeImageForPdf(rawAssets.signatureUrl),
  ])

  const [{ pdf }, element] = await Promise.all([
    import('@react-pdf/renderer'),
    quotationElement(quotation, organization, {
      logoUrl,
      sealUrl,
      signatureUrl,
    }),
  ])

  return pdf(element).toBlob()
}

export async function downloadQuotationPdf(
  quotation: Quotation,
  organization: Pick<Organization, 'name' | 'legal_name' | 'name_ar' | 'phone' | 'email'>,
  assets: QuotationPdfAssets = {},
): Promise<void> {
  const blob = await renderQuotationPdf(quotation, organization, assets)
  downloadPdfBlob(blob, quotationFileName(quotation))
}

export async function openQuotationPdfForPrint(
  quotation: Quotation,
  organization: Pick<Organization, 'name' | 'legal_name' | 'name_ar' | 'phone' | 'email'>,
  assets: QuotationPdfAssets = {},
): Promise<void> {
  const blob = await renderQuotationPdf(quotation, organization, assets)
  openPdfBlobForPrint(blob, quotationFileName(quotation))
}

export async function viewQuotationPdfInTab(
  quotation: Quotation,
  organization: Pick<Organization, 'name' | 'legal_name' | 'name_ar' | 'phone' | 'email'>,
  assets: QuotationPdfAssets = {},
): Promise<boolean> {
  const blob = await renderQuotationPdf(quotation, organization, assets)
  return openPdfBlobInTab(blob)
}

/**
 * Shares a quotation PDF without forcing a download first. Returns a
 * `PdfShareTarget` when native Web Share for files isn't supported so the
 * caller can open `PdfShareDialog`.
 */
export async function shareQuotationPdf(
  quotation: Quotation,
  organization: Pick<Organization, 'name' | 'legal_name' | 'name_ar' | 'phone' | 'email'>,
  assets: QuotationPdfAssets = {},
  options?: { readonly onView?: () => void },
): Promise<PdfShareTarget | null> {
  const blob = await renderQuotationPdf(quotation, organization, assets)
  const fileName = quotationFileName(quotation)
  const orgLabel = organization.legal_name || organization.name
  const shareText = `Quotation ${quotation.quotation_number} for ${quotation.recipient_name} · ${orgLabel}`

  const result = await sharePdfBlob(blob, fileName, {
    title: `Quotation ${quotation.quotation_number}`,
    text: shareText,
  })

  if (result === 'unsupported') {
    return {
      blob,
      fileName,
      title: `Quotation ${quotation.quotation_number}`,
      description: `${quotation.recipient_name} · ${quotation.quotation_number}`,
      shareText,
      onView: options?.onView,
    }
  }

  return null
}
