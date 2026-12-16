import type { DocumentProps } from '@react-pdf/renderer'
import { createElement, type ReactElement } from 'react'

import {
  downloadPdfBlob,
  openPdfBlobForPrint,
  type PdfShareTarget,
  resolveSafeImageForPdf,
  sharePdfBlob,
} from '@/lib/pdf/pdf-assets'
import type {
  Organization,
  OrganizationSettings,
  PaymentMethod,
  PaymentPurpose,
} from '@/types/database'

import type { PaymentReceiptPdfData } from './receipt-document'

export interface BuildPaymentReceiptInput {
  readonly id: string
  readonly receiptNumber: string | null | undefined
  readonly reference: string | null | undefined
  readonly paidAt: string
  readonly amountMinor: number
  readonly currency: string
  readonly method: PaymentMethod
  readonly purpose: PaymentPurpose
  readonly notes: string | null | undefined
  readonly rentalReference?: string | null
  readonly customerName: string
  readonly customerNameAr?: string | null
  readonly organization: Organization
  readonly settings?: Pick<OrganizationSettings, 'date_format' | 'time_format'> | null
  readonly locale?: string
  readonly bilingualArabicEnabled?: boolean
  readonly logoUrl?: string | null
  readonly signatureUrl?: string | null
  readonly sealUrl?: string | null
}

export function buildPaymentReceiptPdfData(input: BuildPaymentReceiptInput): PaymentReceiptPdfData {
  const { organization, settings } = input
  const address = [
    organization.address_line1,
    organization.address_line2,
    organization.city,
    organization.country_code,
  ]
    .filter((v): v is string => Boolean(v && v.trim()))
    .join(', ')

  return {
    receiptNumber:
      input.receiptNumber || input.reference || `RCP-${input.id.slice(0, 6).toUpperCase()}`,
    paidAt: input.paidAt,
    amountMinor: input.amountMinor,
    currency: input.currency,
    method: input.method,
    purpose: input.purpose,
    reference: input.reference ?? null,
    notes: input.notes ?? null,
    rentalReference: input.rentalReference ?? null,
    customerName: input.customerName,
    customerNameAr: input.customerNameAr ?? null,
    agency: {
      name: organization.name,
      nameAr: organization.name_ar ?? null,
      legalName: organization.legal_name,
      commercialRegistrationNo: organization.commercial_registration_no ?? null,
      taxIdentifier: organization.tax_identifier,
      phone: organization.phone,
      email: organization.email,
      addressLine: address || null,
      addressAr: organization.address_ar ?? null,
      locale: input.locale || organization.locale,
      timeZone: organization.time_zone,
      dateFormat: settings?.date_format ?? null,
      timeFormat: settings?.time_format ?? null,
      bilingualArabicEnabled: input.bilingualArabicEnabled ?? false,
      logoUrl: input.logoUrl ?? null,
      signatureUrl: input.signatureUrl ?? null,
      sealUrl: input.sealUrl ?? null,
    },
  }
}

async function prepareReceiptPdfData(data: PaymentReceiptPdfData): Promise<PaymentReceiptPdfData> {
  const [safeLogoUrl, safeSignatureUrl, safeSealUrl] = await Promise.all([
    resolveSafeImageForPdf(data.agency.logoUrl),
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

/**
 * Renders the receipt PDF and invokes the OS share sheet without downloading.
 * Returns a `PdfShareTarget` when direct file sharing is unavailable so the UI
 * can show a fallback share sheet instead of silently downloading.
 */
export async function sharePaymentReceiptPdf(
  data: PaymentReceiptPdfData,
  options: { readonly amountLabel: string; readonly onView?: () => void },
): Promise<PdfShareTarget | null> {
  const blob = await renderPaymentReceiptPdf(data)
  const fileName = receiptFileName(data.receiptNumber)
  const shareText = [
    `Receipt ${data.receiptNumber}`,
    options.amountLabel,
    data.customerName,
    data.rentalReference ? `Contract ${data.rentalReference}` : null,
  ]
    .filter(Boolean)
    .join(' · ')
  const result = await sharePdfBlob(blob, fileName, {
    title: `Receipt ${data.receiptNumber}`,
    text: shareText,
  })
  if (result === 'unsupported') {
    return {
      blob,
      fileName,
      title: `Receipt ${data.receiptNumber}`,
      description: `${options.amountLabel} · ${data.customerName}`,
      shareText,
      recipientPhone: data.customerPhone,
      recipientEmail: data.customerEmail,
      onView: options.onView,
    }
  }
  return null
}
