import { Document, Font, Image, Page, StyleSheet, Text, View } from '@react-pdf/renderer'

import { formatDateTime, normalizeDateFormat, normalizeTimeFormat } from '@/lib/datetime/format'
import { hasArabicScript } from '@/lib/i18n/arabic'
import { isRtlLocale, isWinAnsiLocale } from '@/lib/i18n/regions'
import { formatPdfMoney } from '@/lib/money/money'
import {
  PDF_ARABIC_BOLD_FONT,
  PDF_ARABIC_FONT,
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
    readonly dateFormat?: string | null
    readonly timeFormat?: string | null
    readonly bilingualArabicEnabled?: boolean
    readonly logoUrl?: string | null
    readonly signatureUrl?: string | null
    readonly sealUrl?: string | null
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
const MUTED = '#4B5563'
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
    alignItems: 'center',
    borderBottomWidth: 1.5,
    borderBottomColor: INK,
    paddingBottom: 14,
    marginBottom: 14,
    gap: 12,
  },
  agencyColLeft: {
    width: '38%',
    gap: 2,
  },
  agencyColWide: {
    width: '64%',
    gap: 2,
  },
  logoCenterCol: {
    width: '24%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoRightCol: {
    width: '32%',
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  agencyColRight: {
    width: '38%',
    alignItems: 'flex-end',
    gap: 2,
  },
  logo: {
    maxWidth: 155,
    maxHeight: 58,
    objectFit: 'contain',
  },
  agencyName: {
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    fontSize: 12.2,
    lineHeight: 1.3,
    marginBottom: 6,
  },
  agencyNameAr: {
    fontFamily: PDF_ARABIC_BOLD_FONT as unknown as string,
    fontSize: 11.2,
    lineHeight: 1.35,
    textAlign: 'right',
    marginBottom: 6,
  },
  muted: {
    fontSize: 8.2,
    color: MUTED,
  },
  mutedAr: {
    fontFamily: PDF_ARABIC_FONT as unknown as string,
    fontSize: 8.5,
    color: MUTED,
    textAlign: 'right',
  },
  arCrRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 4,
  },
  titleBand: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  titleBandSpacer: {
    width: '28%',
  },
  titleCenterCol: {
    width: '44%',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  titleRightCol: {
    width: '28%',
    alignItems: 'flex-end',
    justifyContent: 'center',
    gap: 2,
  },
  titleEn: {
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    fontSize: 14,
    letterSpacing: 0.6,
    textAlign: 'center',
  },
  titleAr: {
    fontFamily: PDF_ARABIC_BOLD_FONT as unknown as string,
    fontSize: 12,
    textAlign: 'center',
  },
  receiptNo: {
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    fontSize: 11.5,
    textAlign: 'right',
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
  amountLabelAr: {
    fontFamily: PDF_ARABIC_FONT as unknown as string,
    fontSize: 9,
    color: MUTED,
    marginTop: 2,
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
    paddingVertical: 7.5,
    gap: 10,
  },
  rowLast: {
    borderBottomWidth: 0,
  },
  rowLabel: {
    width: '30%',
    fontSize: 8.4,
    color: MUTED,
  },
  rowValueWrap: {
    width: '42%',
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 4,
  },
  rowValueText: {
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    fontSize: 9.2,
    textAlign: 'center',
  },
  rowValueTextAr: {
    fontFamily: PDF_ARABIC_BOLD_FONT as unknown as string,
    fontSize: 9.6,
    textAlign: 'center',
  },
  rowLabelAr: {
    width: '28%',
    fontFamily: PDF_ARABIC_FONT as unknown as string,
    fontSize: 9,
    color: MUTED,
    textAlign: 'right',
  },
  notesBox: {
    borderWidth: 0.8,
    borderColor: BORDER,
    borderRadius: 4,
    padding: 10,
    marginBottom: 24,
    gap: 4,
  },
  notesHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  signatures: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 20,
    marginTop: 22,
  },
  sigSlotAgency: {
    width: '58%',
  },
  sigSlotCustomer: {
    width: '38%',
  },
  sigBlock: {
    borderTopWidth: 0.8,
    borderTopColor: BORDER,
    paddingTop: 5,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  agencyAuthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: 12,
    marginTop: 10,
  },
  sigImage: {
    width: 180,
    height: 84,
    objectFit: 'contain',
  },
  sealImage: {
    height: 104,
    width: 104,
    objectFit: 'contain',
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
  const showArabic = Boolean(agency.bilingualArabicEnabled) || isRtlLocale(locale)
  const distinctAgencyNameAr =
    agency.nameAr?.trim() && agency.nameAr.trim() !== primaryAgencyName.trim()
      ? agency.nameAr.trim()
      : null
  const distinctAgencyAddressAr =
    agency.addressAr?.trim() && agency.addressAr.trim() !== (agency.addressLine ?? '').trim()
      ? agency.addressAr.trim()
      : null
  const pdfLocale = isWinAnsiLocale(locale) ? locale : 'en'
  const zone = {
    locale: pdfLocale,
    timeZone: agency.timeZone || 'UTC',
    dateFormat: agency.dateFormat ? normalizeDateFormat(agency.dateFormat) : undefined,
    timeFormat: agency.timeFormat ? normalizeTimeFormat(agency.timeFormat) : undefined,
  }
  const amountText = formatPdfMoney(data.amountMinor, data.currency, locale)
  const paidFormatted = formatDateTime(new Date(data.paidAt), zone)

  const customerEn = data.customerName.trim()
  const customerAr =
    showArabic && data.customerNameAr?.trim() && data.customerNameAr.trim() !== customerEn
      ? data.customerNameAr.trim()
      : null

  return (
    <Document
      title={`Receipt ${data.receiptNumber}`}
      author={agency.name}
      subject={`Payment receipt — ${data.customerName}`}
      creator="Ztrack"
      producer="Ztrack"
    >
      <Page size="A4" style={styles.page}>
        {/* Header: Company Legal Name(s), CR/Contact & Enlarged Agency Logo */}
        <View style={styles.header}>
          <View style={showArabic ? styles.agencyColLeft : styles.agencyColWide}>
            <Text
              style={[
                styles.agencyName,
                hasArabicScript(primaryAgencyName)
                  ? { fontFamily: PDF_ARABIC_BOLD_FONT as unknown as string }
                  : {},
              ]}
            >
              {primaryAgencyName}
            </Text>
            {agency.commercialRegistrationNo ? (
              <Text style={styles.muted}>C.R. No.: {agency.commercialRegistrationNo}</Text>
            ) : null}
            {agency.addressLine ? <Text style={styles.muted}>{agency.addressLine}</Text> : null}
            {agency.phone || agency.email ? (
              <Text style={styles.muted}>
                {[agency.phone, agency.email].filter(Boolean).join(' · ')}
              </Text>
            ) : null}
          </View>

          {showArabic ? (
            <>
              <View style={styles.logoCenterCol}>
                {agency.logoUrl ? <Image src={agency.logoUrl} style={styles.logo} /> : null}
              </View>
              <View style={styles.agencyColRight}>
                {distinctAgencyNameAr ? (
                  <Text style={styles.agencyNameAr}>{distinctAgencyNameAr}</Text>
                ) : null}
                {agency.commercialRegistrationNo ? (
                  <View style={styles.arCrRow}>
                    <Text style={styles.muted}>{agency.commercialRegistrationNo}</Text>
                    <Text style={styles.mutedAr}>س.ت:</Text>
                  </View>
                ) : null}
                {distinctAgencyAddressAr ? (
                  <Text style={styles.mutedAr}>{distinctAgencyAddressAr}</Text>
                ) : null}
                {agency.phone ? (
                  <Text style={[styles.muted, { textAlign: 'right' }]}>{agency.phone}</Text>
                ) : null}
              </View>
            </>
          ) : (
            <View style={styles.logoRightCol}>
              {agency.logoUrl ? <Image src={agency.logoUrl} style={styles.logo} /> : null}
            </View>
          )}
        </View>

        {/* Centered PAYMENT RECEIPT Title & Receipt Number on Right */}
        <View style={styles.titleBand}>
          <View style={styles.titleBandSpacer} />
          <View style={styles.titleCenterCol}>
            <Text style={styles.titleEn}>PAYMENT RECEIPT</Text>
            {showArabic ? <Text style={styles.titleAr}>إيصال استلام مبلغ</Text> : null}
          </View>
          <View style={styles.titleRightCol}>
            <Text style={styles.receiptNo}>{data.receiptNumber}</Text>
            <Text style={[styles.muted, { textAlign: 'right' }]}>{paidFormatted}</Text>
          </View>
        </View>

        <View style={styles.amountBanner}>
          <View>
            <Text style={styles.amountLabel}>Amount Received</Text>
            {showArabic ? <Text style={styles.amountLabelAr}>المبلغ المستلم</Text> : null}
          </View>
          <Text style={styles.amountValue}>{amountText}</Text>
        </View>

        <View style={styles.grid}>
          <View style={styles.row}>
            <Text style={styles.rowLabel}>Received From</Text>
            <View
              style={[
                styles.rowValueWrap,
                showArabic ? {} : { width: '70%', justifyContent: 'flex-end' },
              ]}
            >
              <Text
                style={hasArabicScript(customerEn) ? styles.rowValueTextAr : styles.rowValueText}
              >
                {customerEn}
              </Text>
              {customerAr ? (
                <>
                  <Text style={styles.rowValueText}>·</Text>
                  <Text style={styles.rowValueTextAr}>{customerAr}</Text>
                </>
              ) : null}
            </View>
            {showArabic ? <Text style={styles.rowLabelAr}>استلمنا من</Text> : null}
          </View>

          <View style={styles.row}>
            <Text style={styles.rowLabel}>Payment Method</Text>
            <View
              style={[
                styles.rowValueWrap,
                showArabic ? {} : { width: '70%', justifyContent: 'flex-end' },
              ]}
            >
              <Text style={styles.rowValueText}>{METHOD_EN[data.method]}</Text>
              {showArabic ? (
                <>
                  <Text style={styles.rowValueText}>/</Text>
                  <Text style={styles.rowValueTextAr}>{METHOD_AR[data.method]}</Text>
                </>
              ) : null}
            </View>
            {showArabic ? <Text style={styles.rowLabelAr}>طريقة الدفع</Text> : null}
          </View>

          <View style={styles.row}>
            <Text style={styles.rowLabel}>Purpose</Text>
            <View
              style={[
                styles.rowValueWrap,
                showArabic ? {} : { width: '70%', justifyContent: 'flex-end' },
              ]}
            >
              <Text style={styles.rowValueText}>{PURPOSE_EN[data.purpose]}</Text>
              {showArabic ? (
                <>
                  <Text style={styles.rowValueText}>/</Text>
                  <Text style={styles.rowValueTextAr}>{PURPOSE_AR[data.purpose]}</Text>
                </>
              ) : null}
            </View>
            {showArabic ? <Text style={styles.rowLabelAr}>وذلك عن</Text> : null}
          </View>

          <View style={styles.row}>
            <Text style={styles.rowLabel}>Agreement / Rental Ref</Text>
            <View
              style={[
                styles.rowValueWrap,
                showArabic ? {} : { width: '70%', justifyContent: 'flex-end' },
              ]}
            >
              <Text style={styles.rowValueText}>
                {data.rentalReference || 'Standalone receipt'}
              </Text>
            </View>
            {showArabic ? <Text style={styles.rowLabelAr}>رقم العقد</Text> : null}
          </View>

          <View style={[styles.row, styles.rowLast]}>
            <Text style={styles.rowLabel}>Reference / Cheque No.</Text>
            <View
              style={[
                styles.rowValueWrap,
                showArabic ? {} : { width: '70%', justifyContent: 'flex-end' },
              ]}
            >
              <Text style={styles.rowValueText}>{data.reference || '—'}</Text>
            </View>
            {showArabic ? <Text style={styles.rowLabelAr}>المرجع</Text> : null}
          </View>
        </View>

        {data.notes ? (
          <View style={styles.notesBox}>
            <View style={styles.notesHeaderRow}>
              <Text style={styles.muted}>Notes</Text>
              {showArabic ? <Text style={styles.mutedAr}>ملاحظات</Text> : null}
            </View>
            <Text
              style={
                hasArabicScript(data.notes)
                  ? { fontFamily: PDF_ARABIC_FONT as unknown as string }
                  : undefined
              }
            >
              {data.notes}
            </Text>
          </View>
        ) : null}

        <View style={styles.signatures}>
          <View style={styles.sigSlotAgency}>
            <View style={styles.sigBlock}>
              <Text style={styles.muted}>Received By</Text>
              {showArabic ? <Text style={styles.mutedAr}>توقيع المستلم</Text> : null}
            </View>
            {agency.signatureUrl || agency.sealUrl ? (
              <View style={styles.agencyAuthRow}>
                {agency.signatureUrl ? (
                  <Image src={agency.signatureUrl} style={styles.sigImage} />
                ) : null}
                {agency.sealUrl ? <Image src={agency.sealUrl} style={styles.sealImage} /> : null}
              </View>
            ) : null}
          </View>

          <View style={styles.sigSlotCustomer}>
            <View style={styles.sigBlock}>
              <Text style={styles.muted}>Customer Signature</Text>
              {showArabic ? <Text style={styles.mutedAr}>توقيع العميل</Text> : null}
            </View>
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
