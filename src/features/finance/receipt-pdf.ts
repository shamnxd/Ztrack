import type { DocumentProps } from '@react-pdf/renderer'
import { createElement, type ReactElement } from 'react'

import type { PaymentReceiptPdfData } from './receipt-document'

export async function paymentReceiptElement(
  data: PaymentReceiptPdfData,
): Promise<ReactElement<DocumentProps>> {
  const { PaymentReceiptDocument } = await import('./receipt-document')
  return createElement(PaymentReceiptDocument, { data }) as unknown as ReactElement<DocumentProps>
}

export async function renderPaymentReceiptPdf(data: PaymentReceiptPdfData): Promise<Blob> {
  const [{ pdf }, element] = await Promise.all([
    import('@react-pdf/renderer'),
    paymentReceiptElement(data),
  ])
  return pdf(element).toBlob()
}

export function receiptFileName(receiptNumber: string): string {
  const safe = receiptNumber.replace(/[^A-Za-z0-9-]/g, '') || 'receipt'
  return `${safe}.pdf`
}

export async function downloadPaymentReceiptPdf(data: PaymentReceiptPdfData): Promise<void> {
  const blob = await renderPaymentReceiptPdf(data)
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = receiptFileName(data.receiptNumber)
  link.click()
  URL.revokeObjectURL(url)
}

export async function openPaymentReceiptPdfForPrint(data: PaymentReceiptPdfData): Promise<void> {
  const blob = await renderPaymentReceiptPdf(data)
  const url = URL.createObjectURL(blob)
  window.open(url, '_blank', 'noopener,noreferrer')
}
