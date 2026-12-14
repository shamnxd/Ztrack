import type { DocumentProps } from '@react-pdf/renderer'
import { createElement, type ReactElement } from 'react'

import { downloadPdfBlob, openPdfBlobForPrint, resolveSafeLogoForPdf } from '@/lib/pdf/pdf-assets'

import type { PaymentReceiptPdfData } from './receipt-document'

async function prepareReceiptPdfData(data: PaymentReceiptPdfData): Promise<PaymentReceiptPdfData> {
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

export async function paymentReceiptElement(
  data: PaymentReceiptPdfData,
): Promise<ReactElement<DocumentProps>> {
  const { PaymentReceiptDocument } = await import('./receipt-document')
  return createElement(PaymentReceiptDocument, { data }) as unknown as ReactElement<DocumentProps>
}

export async function renderPaymentReceiptPdf(data: PaymentReceiptPdfData): Promise<Blob> {
  const prepared = await prepareReceiptPdfData(data)
  const [{ pdf }, element] = await Promise.all([
    import('@react-pdf/renderer'),
    paymentReceiptElement(prepared),
  ])
  return pdf(element).toBlob()
}

export function receiptFileName(receiptNumber: string): string {
  const safe = receiptNumber.replace(/[^A-Za-z0-9-]/g, '') || 'receipt'
  return `${safe}.pdf`
}

export async function downloadPaymentReceiptPdf(data: PaymentReceiptPdfData): Promise<void> {
  const blob = await renderPaymentReceiptPdf(data)
  downloadPdfBlob(blob, receiptFileName(data.receiptNumber))
}

export async function openPaymentReceiptPdfForPrint(data: PaymentReceiptPdfData): Promise<void> {
  const blob = await renderPaymentReceiptPdf(data)
  openPdfBlobForPrint(blob, receiptFileName(data.receiptNumber))
}
