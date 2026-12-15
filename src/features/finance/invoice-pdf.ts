import type { DocumentProps } from '@react-pdf/renderer'
import { createElement, type ReactElement } from 'react'

import {
  downloadPdfBlob,
  openPdfBlobForPrint,
  resolveSafeImageForPdf,
  resolveSafeLogoForPdf,
} from '@/lib/pdf/pdf-assets'

import { invoiceFileName, type InvoicePdfData } from './invoice-data'

async function preparePdfData(data: InvoicePdfData): Promise<InvoicePdfData> {
  const [safeLogoUrl, safeSignatureUrl, safeSealUrl] = await Promise.all([
    resolveSafeLogoForPdf(data.agency.logoUrl),
    resolveSafeImageForPdf(data.agency.signatureUrl),
    resolveSafeImageForPdf(data.agency.sealUrl),
  ])

  if (
    safeLogoUrl === data.agency.logoUrl &&
    safeSignatureUrl === data.agency.signatureUrl &&
    safeSealUrl === data.agency.sealUrl
  ) {
    return data
  }

  return {
    ...data,
    agency: {
      ...data.agency,
      logoUrl: safeLogoUrl,
      signatureUrl: safeSignatureUrl,
      sealUrl: safeSealUrl,
    },
  }
}

/**
 * Produces the React element passed to `@react-pdf/renderer`'s `pdf(...)`.
 *
 * Kept lazy-imported behind dynamic `import()` so the ~1.3 MB PDF engine stays
 * out of initial route chunks until the user downloads or prints an invoice.
 */
export async function invoiceElement(data: InvoicePdfData): Promise<ReactElement<DocumentProps>> {
  const { InvoiceDocument } = await import('./invoice-document')
  return createElement(InvoiceDocument, { data }) as unknown as ReactElement<DocumentProps>
}

export async function renderInvoicePdf(data: InvoicePdfData): Promise<Blob> {
  const prepared = await preparePdfData(data)
  const [{ pdf }, element] = await Promise.all([
    import('@react-pdf/renderer'),
    invoiceElement(prepared),
  ])
  return pdf(element).toBlob()
}

/**
 * Triggers a direct PDF file download in the browser using an object URL and
 * temporary anchor element.
 */
export async function downloadInvoicePdf(data: InvoicePdfData): Promise<void> {
  const blob = await renderInvoicePdf(data)
  downloadPdfBlob(blob, invoiceFileName(data))
}

/**
 * Opens the generated PDF in a new browser tab so the user can print using the
 * browser's native PDF print viewer cleanly without printing app chrome.
 */
export async function openInvoicePdfForPrint(data: InvoicePdfData): Promise<void> {
  const blob = await renderInvoicePdf(data)
  openPdfBlobForPrint(blob, invoiceFileName(data))
}

export { invoiceFileName }
