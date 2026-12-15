import { Document, Font, Image, Page, StyleSheet, Text, View } from '@react-pdf/renderer'

import { formatDate, formatDateTime, parseIsoDate } from '@/lib/datetime/format'
import { isRtlLocale, isWinAnsiLocale } from '@/lib/i18n/regions'
import { computeTaxBreakdown } from '@/lib/money/tax'
import type { InvoiceStatus } from '@/types/database'

import {
  PDF_MIXED_BOLD_FONT,
  PDF_MIXED_FONT,
  ensureArabicPdfFontsRegistered,
} from '@/lib/pdf/arabic-font'

import { formatPdfMoney, type InvoicePdfData } from './invoice-data'

ensureArabicPdfFontsRegistered()

/**
 * Keep words unbroken inside Helvetica cells rather than inserting soft hyphens.
 */
Font.registerHyphenationCallback((word) => [word])

const STATUS_TEXT: Record<InvoiceStatus, string> = {
  draft: 'Draft',
  issued: 'Issued',
  paid: 'Paid',
  voided: 'Voided',
}

function formatPdfDate(iso: string | null, timeZone: string, locale: string): string {
  if (!iso) return '—'
  const parsed = parseIsoDate(iso, timeZone) ?? new Date(iso)
  return formatDate(parsed, { locale, timeZone })
}

function formatPdfDateTime(iso: string | null, timeZone: string, locale: string): string {
  if (!iso) return '—'
  return formatDateTime(new Date(iso), { locale, timeZone })
}

const COLORS = {
  ink: '#111827',
  body: '#374151',
  muted: '#6B7280',
  label: '#6B7280',
  hairline: '#E5E7EB',
  rule: '#D1D5DB',
  ledgerHeaderBg: '#F9FAFB',
} as const

const styles = StyleSheet.create({
  page: {
    paddingTop: 46,
    paddingBottom: 56,
    paddingHorizontal: 46,
    fontFamily: PDF_MIXED_FONT as unknown as string,
    fontSize: 9,
    color: COLORS.ink,
    backgroundColor: '#FFFFFF',
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  logoImage: {
    maxWidth: 112,
    maxHeight: 36,
    objectFit: 'contain',
  },
  sectionLabel: {
    fontSize: 7.5,
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    color: COLORS.label,
    marginBottom: 4,
  },
  partyName: {
    fontSize: 9.5,
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    color: COLORS.ink,
    marginBottom: 2,
  },
  bodyLine: {
    fontSize: 8.5,
    lineHeight: 1.45,
    color: COLORS.body,
  },
  taxIdLine: {
    fontSize: 8.2,
    color: COLORS.ink,
    marginTop: 3,
  },
  kvLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 14,
    paddingVertical: 1.5,
  },
  kvKey: {
    fontSize: 8.2,
    color: COLORS.muted,
  },
  kvVal: {
    fontSize: 8.5,
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    color: COLORS.ink,
    textAlign: 'right',
  },

  // Minimal (Stripe-style)
  minHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 22,
  },
  minTitle: {
    fontSize: 20,
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    color: COLORS.ink,
    marginBottom: 10,
  },
  minMetaGrid: {
    width: 230,
  },
  minParties: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 28,
    marginBottom: 18,
  },
  minPartyCol: {
    flex: 1,
  },
  minHeadline: {
    fontSize: 13.5,
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    color: COLORS.ink,
    marginTop: 4,
    marginBottom: 18,
  },

  // Classic (Xero / QuickBooks style)
  clsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.ink,
    marginBottom: 18,
  },
  clsTitle: {
    fontSize: 20,
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    letterSpacing: 0.6,
    color: COLORS.ink,
  },

  // Modern Monochrome
  modTopRule: {
    borderTopWidth: 2,
    borderTopColor: COLORS.ink,
    paddingTop: 16,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 18,
  },
  modThreeCol: {
    flexDirection: 'row',
    gap: 18,
    borderTopWidth: 0.5,
    borderBottomWidth: 0.5,
    borderColor: COLORS.rule,
    paddingVertical: 12,
    marginBottom: 18,
  },

  // Formal Tax Ledger (Sharp B2B grid, zero radius)
  ledFrame: {
    borderWidth: 0.75,
    borderColor: COLORS.rule,
    marginBottom: 14,
  },
  ledTopBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: COLORS.ledgerHeaderBg,
    borderBottomWidth: 0.75,
    borderBottomColor: COLORS.rule,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  ledTitle: {
    fontSize: 11.5,
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    letterSpacing: 0.8,
    color: COLORS.ink,
  },
  ledSplitRow: {
    flexDirection: 'row',
    borderBottomWidth: 0.75,
    borderBottomColor: COLORS.rule,
  },
  ledCellLeft: {
    flex: 1.15,
    padding: 9,
    borderRightWidth: 0.75,
    borderRightColor: COLORS.rule,
  },
  ledCellRight: {
    flex: 0.85,
    padding: 9,
  },

  // Rental strip (unboxed hairline strip for minimal/classic)
  tripStrip: {
    flexDirection: 'row',
    gap: 18,
    borderTopWidth: 0.5,
    borderBottomWidth: 0.5,
    borderColor: COLORS.hairline,
    paddingVertical: 8,
    marginBottom: 16,
  },
  tripCol: {
    flex: 1,
  },
  tripLabel: {
    fontSize: 7.2,
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    color: COLORS.label,
    marginBottom: 2,
  },
  tripVal: {
    fontSize: 8.3,
    color: COLORS.ink,
  },

  // Tables
  table: {
    marginBottom: 16,
  },
  thRowMinimal: {
    flexDirection: 'row',
    borderBottomWidth: 0.75,
    borderBottomColor: COLORS.ink,
    paddingBottom: 6,
  },
  thRowClassic: {
    flexDirection: 'row',
    backgroundColor: COLORS.ledgerHeaderBg,
    borderTopWidth: 0.75,
    borderBottomWidth: 0.75,
    borderColor: COLORS.rule,
    paddingVertical: 6.5,
    paddingHorizontal: 6,
  },
  thRowLedger: {
    flexDirection: 'row',
    backgroundColor: COLORS.ledgerHeaderBg,
    borderWidth: 0.75,
    borderColor: COLORS.rule,
    paddingVertical: 6.5,
    paddingHorizontal: 8,
  },
  thText: {
    fontSize: 7.5,
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: COLORS.muted,
  },
  tdRow: {
    flexDirection: 'row',
    paddingVertical: 8,
    borderBottomWidth: 0.5,
    borderBottomColor: COLORS.hairline,
    alignItems: 'flex-start',
  },
  tdRowClassic: {
    flexDirection: 'row',
    paddingVertical: 7.5,
    paddingHorizontal: 6,
    borderBottomWidth: 0.5,
    borderBottomColor: COLORS.hairline,
    alignItems: 'flex-start',
  },
  tdRowLedger: {
    flexDirection: 'row',
    paddingVertical: 7,
    paddingHorizontal: 8,
    borderLeftWidth: 0.75,
    borderRightWidth: 0.75,
    borderBottomWidth: 0.5,
    borderColor: COLORS.rule,
    alignItems: 'flex-start',
  },
  colIdx: { width: 22 },
  colDesc: { flex: 1, paddingRight: 10 },
  colQty: { width: 42, textAlign: 'right' },
  colUnit: { width: 84, textAlign: 'right' },
  colAmt: { width: 88, textAlign: 'right' },
  cellDescTitle: { fontSize: 8.8, color: COLORS.ink, lineHeight: 1.35 },
  cellDescSub: { fontSize: 7.6, color: COLORS.muted, marginTop: 1.5 },
  cellNum: { fontSize: 8.6, color: COLORS.body },
  cellNumStrong: {
    fontSize: 8.6,
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    color: COLORS.ink,
  },

  // Bottom notes + totals
  summarySplit: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 28,
    marginTop: 4,
  },
  notesCol: {
    flex: 1,
    paddingTop: 2,
  },
  noteBlock: {
    marginBottom: 12,
  },
  noteText: {
    fontSize: 8.2,
    lineHeight: 1.45,
    color: COLORS.body,
  },
  totalsCol: {
    width: 225,
  },
  totRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 3.5,
  },
  totLabel: {
    fontSize: 8.5,
    color: COLORS.muted,
  },
  totVal: {
    fontSize: 8.5,
    color: COLORS.ink,
    textAlign: 'right',
  },
  grandRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: COLORS.ink,
    marginTop: 4,
    paddingTop: 7,
    paddingBottom: 4,
  },
  grandRowDouble: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 0.75,
    borderBottomWidth: 1.5,
    borderColor: COLORS.ink,
    marginTop: 4,
    paddingVertical: 6,
  },
  grandLabel: {
    fontSize: 9.5,
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    color: COLORS.ink,
  },
  grandVal: {
    fontSize: 10,
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    color: COLORS.ink,
    textAlign: 'right',
  },
  dueRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 0.5,
    borderTopColor: COLORS.rule,
    marginTop: 3,
    paddingTop: 5,
  },
  dueLabel: {
    fontSize: 8.8,
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    color: COLORS.ink,
  },
  dueVal: {
    fontSize: 9.2,
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    color: COLORS.ink,
    textAlign: 'right',
  },
  authSection: {
    marginTop: 18,
    alignItems: 'flex-end',
  },
  authMediaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 12,
    marginTop: 4,
  },
  authSigImage: {
    maxHeight: 57,
    maxWidth: 158,
    objectFit: 'contain',
  },
  authSealImage: {
    height: 69,
    width: 69,
    objectFit: 'contain',
  },
  authCaption: {
    marginTop: 4,
    paddingTop: 4,
    borderTopWidth: 0.75,
    borderTopColor: COLORS.rule,
    minWidth: 150,
    textAlign: 'right',
    fontSize: 8,
    color: COLORS.muted,
  },

  footer: {
    position: 'absolute',
    bottom: 24,
    left: 46,
    right: 46,
    borderTopWidth: 0.5,
    borderTopColor: COLORS.hairline,
    paddingTop: 7,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
  },
  footerText: {
    maxWidth: '78%',
    fontSize: 7.5,
    lineHeight: 1.35,
    color: COLORS.muted,
  },
  footerPage: {
    fontSize: 7.5,
    color: COLORS.muted,
    textAlign: 'right',
  },
})

export interface InvoiceDocumentProps {
  readonly data: InvoicePdfData
}

/**
 * Clean, standard corporate A4 invoice PDF layout (`minimal`, `classic`,
 * `modern`, `executive`) modeled after production accounting & billing PDFs.
 */
export function InvoiceDocument({ data }: InvoiceDocumentProps) {
  const { agency, customer, rental, lineItems } = data
  const locale = agency.locale || 'en'
  const isRtl = isRtlLocale(locale)
  const pdfLocale = isWinAnsiLocale(locale) ? locale : 'en'
  const timeZone = agency.timeZone || 'UTC'

  const docTitle = data.documentType === 'credit_note' ? 'Credit note' : 'Invoice'
  const docTitleUpper = data.documentType === 'credit_note' ? 'CREDIT NOTE' : 'INVOICE'
  const agencyDisplayName = agency.legalName || agency.name
  const cash = (minor: number) => formatPdfMoney(minor, data.currency, locale)

  const issuedFormatted = formatPdfDate(data.issuedOn, timeZone, pdfLocale)
  const dueFormatted = data.dueOn ? formatPdfDate(data.dueOn, timeZone, pdfLocale) : null
  const contactItems = [agency.phone, agency.email, agency.website].filter((v): v is string =>
    Boolean(v && v.trim()),
  )

  // Stripe-style concise summary headline for Standard Minimal
  const minimalHeadline =
    data.documentType === 'credit_note'
      ? `Total credit ${cash(data.totalMinor)}`
      : data.status === 'paid' || data.balanceDueMinor === 0
        ? `${cash(data.totalMinor)} paid`
        : data.balanceDueMinor !== null
          ? `${cash(data.balanceDueMinor)}${dueFormatted ? ` due ${dueFormatted}` : ' due'}`
          : `${cash(data.totalMinor)}${dueFormatted ? ` due ${dueFormatted}` : ''}`

  const renderSellerDetails = () => (
    <View>
      <Text style={styles.partyName}>{agencyDisplayName}</Text>
      {agency.addressLines.map((line, i) => (
        <Text key={`ag-${i}`} style={styles.bodyLine}>
          {line}
        </Text>
      ))}
      {contactItems.length > 0 ? (
        <Text style={styles.bodyLine}>{contactItems.join(' · ')}</Text>
      ) : null}
      {agency.taxIdentifier ? (
        <Text style={styles.taxIdLine}>Tax ID: {agency.taxIdentifier}</Text>
      ) : null}
    </View>
  )

  const renderCustomerDetails = () => (
    <View>
      <Text style={styles.partyName}>{customer.displayName}</Text>
      {customer.taxIdentifier ? (
        <Text style={styles.taxIdLine}>GSTIN / Tax ID: {customer.taxIdentifier}</Text>
      ) : null}
      {customer.addressLines.map((line, i) => (
        <Text key={`cu-${i}`} style={styles.bodyLine}>
          {line}
        </Text>
      ))}
      {customer.email ? <Text style={styles.bodyLine}>{customer.email}</Text> : null}
      {customer.phone ? <Text style={styles.bodyLine}>{customer.phone}</Text> : null}
      {data.placeOfSupply ? (
        <Text style={styles.bodyLine}>Place of supply: {data.placeOfSupply}</Text>
      ) : null}
    </View>
  )

  const renderMetadataRows = () => (
    <View>
      <View style={styles.kvLine}>
        <Text style={styles.kvKey}>Invoice number</Text>
        <Text style={styles.kvVal}>{data.invoiceNumber}</Text>
      </View>
      <View style={styles.kvLine}>
        <Text style={styles.kvKey}>Date of issue</Text>
        <Text style={styles.kvVal}>{issuedFormatted}</Text>
      </View>
      {dueFormatted ? (
        <View style={styles.kvLine}>
          <Text style={styles.kvKey}>Date due</Text>
          <Text style={styles.kvVal}>{dueFormatted}</Text>
        </View>
      ) : null}
      {rental ? (
        <View style={styles.kvLine}>
          <Text style={styles.kvKey}>Contract</Text>
          <Text style={styles.kvVal}>{rental.reference}</Text>
        </View>
      ) : null}
      <View style={styles.kvLine}>
        <Text style={styles.kvKey}>Status</Text>
        <Text style={styles.kvVal}>{STATUS_TEXT[data.status]}</Text>
      </View>
    </View>
  )

  const renderTripStrip = () =>
    rental && (rental.vehicleLabel || rental.pickupAt || rental.returnAt) ? (
      <View style={styles.tripStrip}>
        {rental.vehicleLabel ? (
          <View style={styles.tripCol}>
            <Text style={styles.tripLabel}>Vehicle</Text>
            <Text style={styles.tripVal}>
              {rental.vehicleLabel}
              {rental.vehiclePlate ? ` · ${rental.vehiclePlate}` : ''}
            </Text>
          </View>
        ) : null}
        {rental.pickupAt ? (
          <View style={styles.tripCol}>
            <Text style={styles.tripLabel}>Pickup</Text>
            <Text style={styles.tripVal}>
              {formatPdfDateTime(rental.pickupAt, timeZone, pdfLocale)}
            </Text>
          </View>
        ) : null}
        {rental.returnAt ? (
          <View style={styles.tripCol}>
            <Text style={styles.tripLabel}>Return</Text>
            <Text style={styles.tripVal}>
              {formatPdfDateTime(rental.returnAt, timeZone, pdfLocale)}
            </Text>
          </View>
        ) : null}
      </View>
    ) : null

  const showRowNumbers = data.preset === 'executive'
  const thStyle =
    data.preset === 'executive'
      ? styles.thRowLedger
      : data.preset === 'classic'
        ? styles.thRowClassic
        : styles.thRowMinimal
  const tdStyle =
    data.preset === 'executive'
      ? styles.tdRowLedger
      : data.preset === 'classic'
        ? styles.tdRowClassic
        : styles.tdRow

  return (
    <Document
      title={`${docTitle} ${data.invoiceNumber}`}
      author={agencyDisplayName}
      subject={`${data.invoiceNumber} — ${customer.displayName}`}
    >
      <Page size="A4" style={styles.page}>
        {/* Preset-specific header & party arrangement */}
        {data.preset === 'minimal' ? (
          <>
            <View style={[styles.minHeader, isRtl ? { flexDirection: 'row-reverse' } : {}]}>
              <View>
                <Text style={styles.minTitle}>{docTitle}</Text>
                <View style={styles.minMetaGrid}>{renderMetadataRows()}</View>
              </View>
              {agency.logoUrl ? (
                <Image src={agency.logoUrl} style={styles.logoImage} />
              ) : (
                <Text
                  style={[styles.partyName, { fontSize: 12, textAlign: isRtl ? 'left' : 'right' }]}
                >
                  {agency.name}
                </Text>
              )}
            </View>

            <View style={[styles.minParties, isRtl ? { flexDirection: 'row-reverse' } : {}]}>
              <View style={styles.minPartyCol}>
                <Text style={styles.sectionLabel}>From</Text>
                {renderSellerDetails()}
              </View>
              <View style={styles.minPartyCol}>
                <Text style={styles.sectionLabel}>Bill to</Text>
                {renderCustomerDetails()}
              </View>
            </View>

            {renderTripStrip()}

            <Text style={styles.minHeadline}>{minimalHeadline}</Text>
          </>
        ) : data.preset === 'classic' ? (
          <>
            <View style={styles.clsHeader}>
              <View style={{ maxWidth: '56%' }}>
                {agency.logoUrl ? (
                  <Image src={agency.logoUrl} style={[styles.logoImage, { marginBottom: 6 }]} />
                ) : null}
                {renderSellerDetails()}
              </View>
              <View style={{ alignItems: 'flex-end', width: 215 }}>
                <Text style={styles.clsTitle}>{docTitleUpper}</Text>
                <View style={{ marginTop: 8, width: '100%' }}>{renderMetadataRows()}</View>
              </View>
            </View>

            <View style={styles.minParties}>
              <View style={styles.minPartyCol}>
                <Text style={styles.sectionLabel}>Bill to</Text>
                {renderCustomerDetails()}
              </View>
              {rental ? (
                <View style={styles.minPartyCol}>
                  <Text style={styles.sectionLabel}>Rental details</Text>
                  {rental.vehicleLabel ? (
                    <Text style={styles.bodyLine}>
                      {rental.vehicleLabel}
                      {rental.vehiclePlate ? ` · ${rental.vehiclePlate}` : ''}
                    </Text>
                  ) : null}
                  {rental.pickupAt ? (
                    <Text style={styles.bodyLine}>
                      Pickup: {formatPdfDateTime(rental.pickupAt, timeZone, pdfLocale)}
                    </Text>
                  ) : null}
                  {rental.returnAt ? (
                    <Text style={styles.bodyLine}>
                      Return: {formatPdfDateTime(rental.returnAt, timeZone, pdfLocale)}
                    </Text>
                  ) : null}
                </View>
              ) : null}
            </View>
          </>
        ) : data.preset === 'modern' ? (
          <>
            <View style={styles.modTopRule}>
              <View>
                {agency.logoUrl ? (
                  <Image src={agency.logoUrl} style={[styles.logoImage, { marginBottom: 6 }]} />
                ) : (
                  <Text style={[styles.partyName, { fontSize: 13 }]}>{agencyDisplayName}</Text>
                )}
                {agency.taxIdentifier ? (
                  <Text style={styles.bodyLine}>Tax ID: {agency.taxIdentifier}</Text>
                ) : null}
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={[styles.clsTitle, { fontSize: 18 }]}>{docTitleUpper}</Text>
                <Text style={[styles.partyName, { marginTop: 3 }]}>{data.invoiceNumber}</Text>
                <Text style={styles.bodyLine}>{STATUS_TEXT[data.status]}</Text>
              </View>
            </View>

            <View style={styles.modThreeCol}>
              <View style={{ flex: 1 }}>
                <Text style={styles.sectionLabel}>Issued by</Text>
                {renderSellerDetails()}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.sectionLabel}>Bill to</Text>
                {renderCustomerDetails()}
              </View>
              <View style={{ width: 170 }}>
                <Text style={styles.sectionLabel}>Details</Text>
                {renderMetadataRows()}
              </View>
            </View>

            {renderTripStrip()}
          </>
        ) : (
          /* Formal Tax Ledger ('executive') */
          <View style={styles.ledFrame}>
            <View style={styles.ledTopBar}>
              <Text style={styles.ledTitle}>{docTitleUpper}</Text>
              <Text style={styles.kvVal}>
                {data.invoiceNumber} · {STATUS_TEXT[data.status].toUpperCase()}
              </Text>
            </View>
            <View style={styles.ledSplitRow}>
              <View style={styles.ledCellLeft}>
                <Text style={styles.sectionLabel}>Seller</Text>
                {agency.logoUrl ? (
                  <Image src={agency.logoUrl} style={[styles.logoImage, { marginBottom: 5 }]} />
                ) : null}
                {renderSellerDetails()}
              </View>
              <View style={styles.ledCellRight}>
                <Text style={styles.sectionLabel}>Document metadata</Text>
                {renderMetadataRows()}
                <View style={styles.kvLine}>
                  <Text style={styles.kvKey}>Currency</Text>
                  <Text style={styles.kvVal}>{data.currency.toUpperCase()}</Text>
                </View>
              </View>
            </View>
            <View style={[styles.ledSplitRow, { borderBottomWidth: 0 }]}>
              <View style={styles.ledCellLeft}>
                <Text style={styles.sectionLabel}>Recipient / Billed to</Text>
                {renderCustomerDetails()}
              </View>
              <View style={styles.ledCellRight}>
                <Text style={styles.sectionLabel}>Vehicle & schedule</Text>
                {rental ? (
                  <>
                    {rental.vehicleLabel ? (
                      <Text style={styles.partyName}>
                        {rental.vehicleLabel}
                        {rental.vehiclePlate ? ` · ${rental.vehiclePlate}` : ''}
                      </Text>
                    ) : null}
                    {rental.pickupAt ? (
                      <Text style={styles.bodyLine}>
                        Pickup: {formatPdfDateTime(rental.pickupAt, timeZone, pdfLocale)}
                      </Text>
                    ) : null}
                    {rental.returnAt ? (
                      <Text style={styles.bodyLine}>
                        Return: {formatPdfDateTime(rental.returnAt, timeZone, pdfLocale)}
                      </Text>
                    ) : null}
                  </>
                ) : (
                  <Text style={styles.bodyLine}>General invoice</Text>
                )}
              </View>
            </View>
          </View>
        )}

        {/* Line items schedule */}
        <View style={styles.table}>
          <View style={thStyle}>
            {showRowNumbers ? <Text style={[styles.thText, styles.colIdx]}>#</Text> : null}
            <Text style={[styles.thText, styles.colDesc]}>Description</Text>
            <Text style={[styles.thText, styles.colQty]}>Qty</Text>
            <Text style={[styles.thText, styles.colUnit]}>Unit price</Text>
            <Text style={[styles.thText, styles.colAmt]}>Amount</Text>
          </View>

          {lineItems.map((line, index) => (
            <View key={`line-${index}`} style={tdStyle}>
              {showRowNumbers ? (
                <Text style={[styles.cellNum, styles.colIdx, { color: COLORS.muted }]}>
                  {index + 1}
                </Text>
              ) : null}
              <View style={styles.colDesc}>
                <Text style={styles.cellDescTitle}>{line.description}</Text>
                {line.kindLabel || line.sacCode || !line.isTaxable ? (
                  <Text style={styles.cellDescSub}>
                    {[
                      line.kindLabel,
                      line.sacCode ? `SAC ${line.sacCode}` : null,
                      line.isTaxable ? null : 'Non-taxable',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Text>
                ) : null}
              </View>
              <Text style={[styles.cellNum, styles.colQty]}>{line.quantity}</Text>
              <Text style={[styles.cellNum, styles.colUnit]}>{cash(line.unitAmountMinor)}</Text>
              <Text style={[styles.cellNumStrong, styles.colAmt]}>{cash(line.amountMinor)}</Text>
            </View>
          ))}
        </View>

        {/* Bottom split: Payment instructions / Notes + Totals */}
        <View style={styles.summarySplit}>
          <View style={styles.notesCol}>
            {data.paymentDetails ? (
              <View style={styles.noteBlock}>
                <Text style={styles.sectionLabel}>Payment instructions</Text>
                <Text style={styles.noteText}>{data.paymentDetails}</Text>
              </View>
            ) : null}
            {data.notes ? (
              <View style={styles.noteBlock}>
                <Text style={styles.sectionLabel}>Notes</Text>
                <Text style={styles.noteText}>{data.notes}</Text>
              </View>
            ) : null}
          </View>

          <View style={styles.totalsCol}>
            <View style={styles.totRow}>
              <Text style={styles.totLabel}>Subtotal</Text>
              <Text style={styles.totVal}>{cash(data.subtotalMinor)}</Text>
            </View>
            {data.taxRateBps > 0 || data.taxMinor > 0
              ? computeTaxBreakdown({
                  taxMinor: data.taxMinor,
                  taxRateBps: data.taxRateBps,
                  taxLabel: data.taxLabel,
                  countryCode: data.agency.countryCode,
                  gstMode: data.gstMode,
                }).map((line) => (
                  <View key={line.label} style={styles.totRow}>
                    <Text style={styles.totLabel}>
                      {line.label} ({line.rateText})
                    </Text>
                    <Text style={styles.totVal}>{cash(line.amountMinor)}</Text>
                  </View>
                ))
              : null}

            <View
              style={
                data.preset === 'classic' || data.preset === 'executive'
                  ? styles.grandRowDouble
                  : styles.grandRow
              }
            >
              <Text style={styles.grandLabel}>
                {data.documentType === 'credit_note' ? 'Total credit' : 'Total'}
              </Text>
              <Text style={styles.grandVal}>{cash(data.totalMinor)}</Text>
            </View>

            {data.paidMinor !== null ? (
              <View style={styles.totRow}>
                <Text style={styles.totLabel}>Amount paid</Text>
                <Text style={styles.totVal}>{cash(data.paidMinor)}</Text>
              </View>
            ) : null}

            {data.balanceDueMinor !== null ? (
              <View style={styles.dueRow}>
                <Text style={styles.dueLabel}>Amount due</Text>
                <Text style={styles.dueVal}>{cash(data.balanceDueMinor)}</Text>
              </View>
            ) : null}
          </View>
        </View>

        {agency.signatureUrl || agency.sealUrl ? (
          <View
            style={[styles.authSection, isRtl ? { alignItems: 'flex-start' } : {}]}
            break={false}
          >
            <Text style={styles.sectionLabel}>Authorised signatory</Text>
            <View style={[styles.authMediaRow, isRtl ? { justifyContent: 'flex-start' } : {}]}>
              {agency.signatureUrl ? (
                <Image src={agency.signatureUrl} style={styles.authSigImage} />
              ) : null}
              {agency.sealUrl ? <Image src={agency.sealUrl} style={styles.authSealImage} /> : null}
            </View>
            <Text style={[styles.authCaption, isRtl ? { textAlign: 'left' } : {}]}>
              For {agencyDisplayName}
            </Text>
          </View>
        ) : null}

        <View style={styles.footer} fixed>
          <Text style={styles.footerText}>
            {data.footer || `${agencyDisplayName} · ${docTitle} ${data.invoiceNumber}`}
          </Text>
          <Text
            style={styles.footerPage}
            render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`}
          />
        </View>
      </Page>
    </Document>
  )
}
