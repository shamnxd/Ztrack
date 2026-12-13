import { Document, Font, Image, Page, StyleSheet, Text, View } from '@react-pdf/renderer'

import { formatDateTime } from '@/lib/datetime/format'
import { formatDistinctBilingualName, hasArabicScript } from '@/lib/i18n/arabic'
import { isRtlLocale, isWinAnsiLocale } from '@/lib/i18n/regions'
import { formatPdfMoney } from '@/lib/money/money'
import {
  PDF_MIXED_BOLD_FONT,
  PDF_MIXED_FONT,
  ensureArabicPdfFontsRegistered,
} from '@/lib/pdf/arabic-font'
import type { PaymentMethod, PaymentPurpose } from '@/types/database'

ensureArabicPdfFontsRegistered()
Font.registerHyphenationCallback((word) => [word])

export interface PaymentReceiptPdfData {
  readonly receiptNumber: string
  readonly paidAt: string
  readonly amountMinor: number
  readonly currency: string
  readonly method: PaymentMethod
  readonly purpose: PaymentPurpose
  readonly reference: string | null
  readonly notes: string | null
  readonly rentalReference: string | null
  readonly customerName: string
  readonly customerNameAr?: string | null
  readonly customerPhone?: string | null
  readonly customerEmail?: string | null
  readonly agency: {
    readonly name: string
    readonly nameAr?: string | null
    readonly legalName: string | null
    readonly commercialRegistrationNo?: string | null
    readonly taxIdentifier: string | null
    readonly phone: string | null
    readonly email: string | null
    readonly addressLine: string | null
    readonly addressAr?: string | null
    readonly locale: string
    readonly timeZone: string
    readonly logoUrl?: string | null
  }
}

const METHOD_EN: Record<PaymentMethod, string> = {
  cash: 'Cash',
  card: 'Card',
  bank_transfer: 'Bank transfer',
  cheque: 'Cheque',
  online: 'Online / UPI',
  other: 'Other',
}

const METHOD_AR: Record<PaymentMethod, string> = {
  cash: 'نقداً',
  card: 'بطاقة',
  bank_transfer: 'تحويل بنكي',
  cheque: 'شيك',
  online: 'دفع إلكتروني',
  other: 'أخرى',
}

const PURPOSE_EN: Record<PaymentPurpose, string> = {
  rental_charge: 'Rental charge payment',
  deposit: 'Refundable security deposit',
}

const PURPOSE_AR: Record<PaymentPurpose, string> = {
  rental_charge: 'دفعة إيجار مركبة',
  deposit: 'تأمين مسترد',
}

const BORDER = '#D1D5DB'
const INK = '#111827'
const MUTED = '#6B7280'
const BG = '#F9FAFB'

const styles = StyleSheet.create({
  page: {
    padding: 36,
    fontFamily: PDF_MIXED_FONT as unknown as string,
    fontSize: 9,
    color: INK,
    backgroundColor: '#FFFFFF',
    lineHeight: 1.4,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    borderBottomWidth: 1.5,
    borderBottomColor: INK,
    paddingBottom: 12,
    marginBottom: 16,
  },
  agencyCol: {
    width: '52%',
    gap: 2,
  },
  logo: {
    maxWidth: 110,
    maxHeight: 36,
    objectFit: 'contain',
    marginBottom: 4,
  },
  titleCol: {
    width: '44%',
    alignItems: 'flex-end',
    textAlign: 'right',
    gap: 2,
  },
  bold: {
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
  },
  agencyName: {
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    fontSize: 13,
  },
  agencyNameAr: {
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    fontSize: 11,
  },
  muted: {
    fontSize: 8,
    color: MUTED,
  },
  titleEn: {
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    fontSize: 14,
    letterSpacing: 0.4,
  },
  titleAr: {
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    fontSize: 12,
  },
  receiptNo: {
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    fontSize: 11,
    marginTop: 4,
  },
  amountBanner: {
    backgroundColor: BG,
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 4,
    padding: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  amountLabel: {
    fontSize: 8.5,
    color: MUTED,
  },
  amountValue: {
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    fontSize: 16,
    color: INK,
  },
  grid: {
    borderWidth: 1,
    borderColor: BORDER,
    borderRadius: 4,
    overflow: 'hidden',
    marginBottom: 18,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 0.7,
    borderBottomColor: BORDER,
    paddingHorizontal: 10,
    paddingVertical: 7,
    gap: 10,
  },
  rowLast: {
    borderBottomWidth: 0,
  },
  rowLabel: {
    width: '32%',
    fontSize: 8.2,
    color: MUTED,
  },
  rowValue: {
    width: '38%',
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    fontSize: 9,
    textAlign: 'center',
  },
  rowLabelAr: {
    width: '30%',
    fontSize: 8.5,
    color: MUTED,
    textAlign: 'right',
  },
  notesBox: {
    borderWidth: 0.8,
    borderColor: BORDER,
    borderRadius: 4,
    padding: 9,
    marginBottom: 24,
  },
  signatures: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 32,
    marginTop: 18,
  },
  sigBlock: {
    flex: 1,
    borderTopWidth: 0.8,
    borderTopColor: BORDER,
    paddingTop: 5,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  footer: {
    position: 'absolute',
    bottom: 24,
    left: 36,
    right: 36,
    borderTopWidth: 0.5,
    borderTopColor: BORDER,
    paddingTop: 6,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
})

export function PaymentReceiptDocument({ data }: { readonly data: PaymentReceiptPdfData }) {
  const { agency } = data
  const locale = agency.locale || 'en'
  const primaryAgencyName = agency.legalName || agency.name
  const showArabic =
    isRtlLocale(locale) ||
    hasArabicScript(primaryAgencyName) ||
    hasArabicScript(agency.addressLine) ||
    hasArabicScript(data.customerName) ||
    Boolean(agency.nameAr?.trim() || agency.addressAr?.trim() || data.customerNameAr?.trim())
  const distinctAgencyNameAr =
    agency.nameAr?.trim() && agency.nameAr.trim() !== primaryAgencyName.trim()
      ? agency.nameAr.trim()
      : null
  const distinctAgencyAddressAr =
    agency.addressAr?.trim() && agency.addressAr.trim() !== (agency.addressLine ?? '').trim()
      ? agency.addressAr.trim()
      : null
  const pdfLocale = isWinAnsiLocale(locale) ? locale : 'en'
  const zone = { locale: pdfLocale, timeZone: agency.timeZone || 'UTC' }
  const amountText = formatPdfMoney(data.amountMinor, data.currency, locale)
  const paidFormatted = formatDateTime(new Date(data.paidAt), zone)

  return (
    <Document
      title={`Receipt ${data.receiptNumber}`}
      author={agency.name}
      subject={`Payment receipt — ${data.customerName}`}
      creator="Ztrack"
      producer="Ztrack"
    >
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <View style={styles.agencyCol}>
            {agency.logoUrl ? <Image src={agency.logoUrl} style={styles.logo} /> : null}
            <Text style={styles.agencyName}>{primaryAgencyName}</Text>
            {showArabic && distinctAgencyNameAr ? (
              <Text style={styles.agencyNameAr}>{distinctAgencyNameAr}</Text>
            ) : null}
            {agency.commercialRegistrationNo ? (
              <Text style={styles.muted}>C.R. No.: {agency.commercialRegistrationNo}</Text>
            ) : null}
            {agency.addressLine ? <Text style={styles.muted}>{agency.addressLine}</Text> : null}
            {showArabic && distinctAgencyAddressAr ? (
              <Text style={styles.muted}>{distinctAgencyAddressAr}</Text>
            ) : null}
            {agency.phone || agency.email ? (
              <Text style={styles.muted}>
                {[agency.phone, agency.email].filter(Boolean).join(' · ')}
              </Text>
            ) : null}
          </View>

          <View style={styles.titleCol}>
            <Text style={styles.titleEn}>PAYMENT RECEIPT</Text>
            {showArabic ? <Text style={styles.titleAr}>إيصال استلام مبلغ</Text> : null}
            <Text style={styles.receiptNo}>{data.receiptNumber}</Text>
            <Text style={styles.muted}>{paidFormatted}</Text>
          </View>
        </View>

        <View style={styles.amountBanner}>
          <View>
            <Text style={styles.amountLabel}>Amount Received</Text>
            {showArabic ? <Text style={styles.amountLabel}>المبلغ المستلم</Text> : null}
          </View>
          <Text style={styles.amountValue}>{amountText}</Text>
        </View>

        <View style={styles.grid}>
          <View style={styles.row}>
            <Text style={styles.rowLabel}>Received From</Text>
            <Text style={[styles.rowValue, showArabic ? {} : { width: '68%', textAlign: 'right' }]}>
              {showArabic
                ? formatDistinctBilingualName(data.customerName, data.customerNameAr, ' · ')
                : data.customerName}
            </Text>
            {showArabic ? <Text style={styles.rowLabelAr}>استلمنا من</Text> : null}
          </View>

          <View style={styles.row}>
            <Text style={styles.rowLabel}>Payment Method</Text>
            <Text style={[styles.rowValue, showArabic ? {} : { width: '68%', textAlign: 'right' }]}>
              {showArabic
                ? `${METHOD_EN[data.method]} / ${METHOD_AR[data.method]}`
                : METHOD_EN[data.method]}
            </Text>
            {showArabic ? <Text style={styles.rowLabelAr}>طريقة الدفع</Text> : null}
          </View>

          <View style={styles.row}>
            <Text style={styles.rowLabel}>Purpose</Text>
            <Text style={[styles.rowValue, showArabic ? {} : { width: '68%', textAlign: 'right' }]}>
              {showArabic
                ? `${PURPOSE_EN[data.purpose]} / ${PURPOSE_AR[data.purpose]}`
                : PURPOSE_EN[data.purpose]}
            </Text>
            {showArabic ? <Text style={styles.rowLabelAr}>وذلك عن</Text> : null}
          </View>

          <View style={styles.row}>
            <Text style={styles.rowLabel}>Agreement / Rental Ref</Text>
            <Text style={[styles.rowValue, showArabic ? {} : { width: '68%', textAlign: 'right' }]}>
              {data.rentalReference || 'Standalone receipt'}
            </Text>
            {showArabic ? <Text style={styles.rowLabelAr}>رقم العقد</Text> : null}
          </View>

          <View style={[styles.row, styles.rowLast]}>
            <Text style={styles.rowLabel}>Reference / Cheque No.</Text>
            <Text style={[styles.rowValue, showArabic ? {} : { width: '68%', textAlign: 'right' }]}>
              {data.reference || '—'}
            </Text>
            {showArabic ? <Text style={styles.rowLabelAr}>المرجع</Text> : null}
          </View>
        </View>

        {data.notes ? (
          <View style={styles.notesBox}>
            <Text style={styles.muted}>{showArabic ? 'Notes / ملاحظات' : 'Notes'}</Text>
            <Text>{data.notes}</Text>
          </View>
        ) : null}

        <View style={styles.signatures}>
          <View style={styles.sigBlock}>
            <Text style={styles.muted}>Received By</Text>
            {showArabic ? <Text style={styles.muted}>توقيع المستلم</Text> : null}
          </View>
          <View style={styles.sigBlock}>
            <Text style={styles.muted}>Customer Signature</Text>
            {showArabic ? <Text style={styles.muted}>توقيع العميل</Text> : null}
          </View>
        </View>

        <View style={styles.footer} fixed>
          <Text style={styles.muted}>{agency.name}</Text>
          <Text style={styles.muted}>Receipt {data.receiptNumber}</Text>
        </View>
      </Page>
    </Document>
  )
}
