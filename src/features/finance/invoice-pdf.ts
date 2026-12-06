import type { DocumentProps } from '@react-pdf/renderer'
import { createElement, type ReactElement } from 'react'

import { invoiceFileName, type InvoicePdfData } from './invoice-data'

/**
 * Converts a remote or signed agency logo URL into a PNG/JPEG data URL safe for
 * `@react-pdf/renderer`'s `<Image>` element (which does not support WebP and
 * fails cleanly if skipped when unreachable or CORS-blocked).
 */
async function resolveSafeLogoForPdf(logoUrl: string | null): Promise<string | null> {
  if (!logoUrl) return null
  if (logoUrl.startsWith('data:image/png') || logoUrl.startsWith('data:image/jpeg')) {
    return logoUrl
  }
  if (typeof fetch !== 'function' || typeof FileReader === 'undefined') {
    return null
  }

  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
    const timer = controller ? setTimeout(() => controller.abort(), 4000) : null
    const response = await fetch(logoUrl, controller ? { signal: controller.signal } : undefined)
    if (timer) clearTimeout(timer)
    if (!response.ok) return null

    const blob = await response.blob()
    if (blob.type === 'image/png' || blob.type === 'image/jpeg') {
      return await new Promise<string | null>((resolve) => {
        const reader = new FileReader()
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null)
        reader.onerror = () => resolve(null)
        reader.readAsDataURL(blob)
      })
    }

    // Transcode WebP or other raster image formats to PNG via canvas if available.
    if (typeof document !== 'undefined' && typeof createImageBitmap === 'function') {
      const bitmap = await createImageBitmap(blob)
      try {
        const canvas = document.createElement('canvas')
        canvas.width = bitmap.width
        canvas.height = bitmap.height
        const ctx = canvas.getContext('2d')
        if (!ctx) return null
        ctx.drawImage(bitmap, 0, 0)
        return canvas.toDataURL('image/png')
      } finally {
        bitmap.close()
      }
    }

    return null
  } catch {
    return null
  }
}

async function preparePdfData(data: InvoicePdfData): Promise<InvoicePdfData> {
  const safeLogoUrl = await resolveSafeLogoForPdf(data.agency.logoUrl)
  if (safeLogoUrl === data.agency.logoUrl) return data
  return {
    ...data,
    agency: {
      ...data.agency,
      logoUrl: safeLogoUrl,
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
  const url = URL.createObjectURL(blob)
  try {
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = invoiceFileName(data)
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }
}

/**
 * Opens the generated PDF in a new browser tab so the user can print using the
 * browser's native PDF print viewer cleanly without printing app chrome.
 */
export async function openInvoicePdfForPrint(data: InvoicePdfData): Promise<void> {
  const blob = await renderInvoicePdf(data)
  const url = URL.createObjectURL(blob)
  const win = window.open(url, '_blank', 'noopener,noreferrer')
  if (!win) {
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = invoiceFileName(data)
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export { invoiceFileName }
