import { Document, Image, Page, StyleSheet, Text, View } from '@react-pdf/renderer'

import { hasArabicScript } from '@/lib/i18n/arabic'
import {
  PDF_ARABIC_BOLD_FONT,
  PDF_ARABIC_FONT,
  PDF_MIXED_BOLD_FONT,
  PDF_MIXED_FONT,
  ensureArabicPdfFontsRegistered,
} from '@/lib/pdf/arabic-font'
import type { Organization, Quotation } from '@/types/database'

import {
  formatQuotationDate,
  formatQuotationPrice,
  parseQuotationItems,
  splitQuotationTermsLines,
} from './schemas'

ensureArabicPdfFontsRegistered()

const INK = '#111827'
const MUTED = '#4B5563'
const RULE = '#9CA3AF'
const TABLE_BORDER = '#374151'
const BRAND_ACCENT = '#1E3A8A'

function textFont(value: string, bold = false): string {
  if (hasArabicScript(value)) {
    return (bold ? PDF_ARABIC_BOLD_FONT : PDF_ARABIC_FONT) as unknown as string
  }
  return (bold ? PDF_MIXED_BOLD_FONT : PDF_MIXED_FONT) as unknown as string
}

const styles = StyleSheet.create({
  page: {
    paddingTop: 30,
    paddingBottom: 34,
    paddingHorizontal: 38,
    fontFamily: PDF_MIXED_FONT as unknown as string,
    fontSize: 10,
    color: INK,
    lineHeight: 1.38,
    backgroundColor: '#FFFFFF',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 18,
    gap: 14,
  },
  logoWrap: {
    width: '36%',
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  logo: {
    maxWidth: 135,
    maxHeight: 62,
    objectFit: 'contain',
  },
  orgBlock: {
    width: '62%',
    alignItems: 'flex-end',
    textAlign: 'right',
    gap: 3,
  },
  orgNameAr: {
    fontFamily: PDF_ARABIC_BOLD_FONT as unknown as string,
    fontSize: 14.5,
    color: BRAND_ACCENT,
    lineHeight: 1.3,
  },
  orgNameEn: {
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    fontSize: 13.5,
    color: BRAND_ACCENT,
    letterSpacing: 0.4,
    lineHeight: 1.25,
  },
  orgContactLine: {
    fontFamily: PDF_MIXED_FONT as unknown as string,
    fontSize: 8.5,
    color: MUTED,
  },
  titleWrap: {
    alignItems: 'center',
    marginBottom: 16,
  },
  title: {
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    fontSize: 16,
    letterSpacing: 1.2,
    textDecoration: 'underline',
    color: INK,
  },
  metaSection: {
    borderTopWidth: 1,
    borderTopColor: RULE,
    borderBottomWidth: 1,
    borderBottomColor: RULE,
    paddingVertical: 10,
    marginBottom: 18,
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 16,
  },
  metaLeft: {
    width: '48%',
    gap: 6,
  },
  metaRight: {
    width: '48%',
    alignItems: 'flex-end',
    textAlign: 'right',
    gap: 4,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
  },
  metaRowRight: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'flex-end',
    gap: 6,
  },
  metaLabel: {
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    fontSize: 10,
    color: INK,
  },
  metaValue: {
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    fontSize: 10,
    color: INK,
  },
  recipientSubAr: {
    fontFamily: PDF_ARABIC_BOLD_FONT as unknown as string,
    fontSize: 10.5,
    color: INK,
  },
  table: {
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderColor: TABLE_BORDER,
    marginBottom: 18,
  },
  tableHeaderRow: {
    flexDirection: 'row',
    backgroundColor: '#F8FAFC',
  },
  tableRow: {
    flexDirection: 'row',
  },
  cellSl: {
    width: '12%',
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: TABLE_BORDER,
    paddingVertical: 7,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cellModel: {
    width: '46%',
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: TABLE_BORDER,
    paddingVertical: 7,
    paddingHorizontal: 8,
    justifyContent: 'center',
  },
  cellUnit: {
    width: '20%',
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: TABLE_BORDER,
    paddingVertical: 7,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cellPrice: {
    width: '22%',
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: TABLE_BORDER,
    paddingVertical: 7,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  thText: {
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    fontSize: 9.5,
    color: INK,
    textAlign: 'center',
  },
  tdTextCenter: {
    fontSize: 10,
    color: INK,
    textAlign: 'center',
  },
  tdTextLeft: {
    fontSize: 10,
    color: INK,
    textAlign: 'left',
  },
  tdPriceText: {
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    fontSize: 10,
    color: INK,
    textAlign: 'center',
  },
  termsSection: {
    marginTop: 2,
    marginBottom: 16,
    gap: 4,
  },
  termsHeading: {
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    fontSize: 11,
    textDecoration: 'underline',
    color: INK,
    marginBottom: 4,
  },
  termLine: {
    fontSize: 10,
    color: INK,
    lineHeight: 1.45,
  },
  notesBox: {
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
    paddingTop: 8,
    marginBottom: 16,
  },
  notesLabel: {
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    fontSize: 9,
    color: MUTED,
    marginBottom: 2,
  },
  notesText: {
    fontSize: 9.5,
    color: MUTED,
    lineHeight: 1.4,
  },
  footerMarks: {
    marginTop: 20,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'flex-start',
    gap: 18,
  },
  sealImage: {
    maxWidth: 168,
    maxHeight: 111,
    objectFit: 'contain',
  },
  signatureImage: {
    maxWidth: 180,
    maxHeight: 87,
    objectFit: 'contain',
  },
})

export interface QuotationDocumentProps {
  readonly quotation: Quotation
  readonly organization: Pick<Organization, 'name' | 'legal_name' | 'name_ar' | 'phone' | 'email'>
  readonly logoUrl?: string | null
  readonly sealUrl?: string | null
  readonly signatureUrl?: string | null
}

/**
 * Branded PDF quotation layout modelled on `Quotation_Al yusr 2.pdf`:
 * logo + Arabic/English company header, centred underlined QUOTATION title,
 * date / quote no / recipient metadata strip, 4-column pricing table,
 * terms and conditions, and agency stamp + signature at bottom-left.
 */
export function QuotationDocument({
  quotation,
  organization,
  logoUrl,
  sealUrl,
  signatureUrl,
}: QuotationDocumentProps) {
  const items = parseQuotationItems(quotation.items)
  const termsLines = splitQuotationTermsLines(quotation.terms)
  const orgEnglishName = (organization.legal_name || organization.name || '').trim().toUpperCase()
  const contactLine = [organization.phone, organization.email].filter(Boolean).join('  ·  ')

  return (
    <Document title={`Quotation ${quotation.quotation_number}`}>
      <Page size="A4" style={styles.page}>
        {/* Header: agency logo left, Arabic + English agency name right */}
        <View style={styles.header}>
          <View style={styles.logoWrap}>
            {logoUrl ? <Image src={logoUrl} style={styles.logo} /> : null}
          </View>
          <View style={styles.orgBlock}>
            {organization.name_ar ? (
              <Text style={styles.orgNameAr}>{organization.name_ar}</Text>
            ) : null}
            <Text style={[styles.orgNameEn, { fontFamily: textFont(orgEnglishName, true) }]}>
              {orgEnglishName}
            </Text>
            {contactLine ? <Text style={styles.orgContactLine}>{contactLine}</Text> : null}
          </View>
        </View>

        {/* Centered underlined title */}
        <View style={styles.titleWrap}>
          <Text style={styles.title}>QUOTATION</Text>
        </View>

        {/* Horizontal dividers enclosing Date / Quotation No. and To recipient */}
        <View style={styles.metaSection}>
          <View style={styles.metaLeft}>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>DATE:</Text>
              <Text style={styles.metaValue}>{formatQuotationDate(quotation.quote_date)}</Text>
            </View>
            <View style={styles.metaRow}>
              <Text style={styles.metaLabel}>QUOTATION NO.</Text>
              <Text style={styles.metaValue}>{quotation.quotation_number}</Text>
            </View>
          </View>
          <View style={styles.metaRight}>
            <View style={styles.metaRowRight}>
              <Text style={styles.metaLabel}>To :</Text>
              <Text
                style={[styles.metaValue, { fontFamily: textFont(quotation.recipient_name, true) }]}
              >
                {quotation.recipient_name}
              </Text>
            </View>
            {quotation.recipient_name_ar ? (
              <Text style={styles.recipientSubAr}>{quotation.recipient_name_ar}</Text>
            ) : null}
          </View>
        </View>

        {/* Quotation pricing table */}
        <View style={styles.table}>
          <View style={styles.tableHeaderRow}>
            <View style={styles.cellSl}>
              <Text style={styles.thText}>SL NO.</Text>
            </View>
            <View style={styles.cellModel}>
              <Text style={styles.thText}>VEHICLE MODEL</Text>
            </View>
            <View style={styles.cellUnit}>
              <Text style={styles.thText}>UNIT</Text>
            </View>
            <View style={styles.cellPrice}>
              <Text style={styles.thText}>{`PRICE (${quotation.currency})`}</Text>
            </View>
          </View>

          {items.map((item, idx) => (
            <View key={`${idx}-${item.vehicle_model}`} style={styles.tableRow} wrap={false}>
              <View style={styles.cellSl}>
                <Text style={styles.tdTextCenter}>{String(idx + 1)}</Text>
              </View>
              <View style={styles.cellModel}>
                <Text style={[styles.tdTextLeft, { fontFamily: textFont(item.vehicle_model) }]}>
                  {item.vehicle_model}
                </Text>
              </View>
              <View style={styles.cellUnit}>
                <Text style={[styles.tdTextCenter, { fontFamily: textFont(item.unit) }]}>
                  {item.unit}
                </Text>
              </View>
              <View style={styles.cellPrice}>
                <Text style={styles.tdPriceText}>
                  {formatQuotationPrice(item.price_minor, quotation.currency)}
                </Text>
              </View>
            </View>
          ))}
        </View>

        {/* Terms and conditions */}
        {termsLines.length > 0 ? (
          <View style={styles.termsSection}>
            <Text style={styles.termsHeading}>Terms and conditions</Text>
            {termsLines.map((line, index) => (
              <Text
                key={index}
                style={[
                  styles.termLine,
                  {
                    fontFamily: textFont(line),
                    textAlign: hasArabicScript(line) ? 'right' : 'left',
                  },
                ]}
              >
                {line}
              </Text>
            ))}
          </View>
        ) : null}

        {/* Optional internal/customer notes */}
        {quotation.notes ? (
          <View style={styles.notesBox}>
            <Text style={styles.notesLabel}>Notes</Text>
            <Text style={[styles.notesText, { fontFamily: textFont(quotation.notes) }]}>
              {quotation.notes}
            </Text>
          </View>
        ) : null}

        {/* Agency stamp & signature bottom-left */}
        {sealUrl || signatureUrl ? (
          <View style={styles.footerMarks} wrap={false}>
            {sealUrl ? <Image src={sealUrl} style={styles.sealImage} /> : null}
            {signatureUrl ? <Image src={signatureUrl} style={styles.signatureImage} /> : null}
          </View>
        ) : null}
      </Page>
    </Document>
  )
}
