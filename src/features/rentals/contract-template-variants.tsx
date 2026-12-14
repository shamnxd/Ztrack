import { Document, Image, Page, StyleSheet, Text, View } from '@react-pdf/renderer'

import { formatDate, formatDateTime, formatIsoDate } from '@/lib/datetime/format'
import { isWinAnsiLocale } from '@/lib/i18n/regions'
import { formatPdfMoney } from '@/lib/money/money'
import { computeTaxBreakdown } from '@/lib/money/tax'
import {
  PDF_MIXED_BOLD_FONT,
  PDF_MIXED_FONT,
  ensureArabicPdfFontsRegistered,
} from '@/lib/pdf/arabic-font'
import type { ContractSnapshot } from '@/types/database'

import { CHARGE_KIND_LABELS, RENTAL_RATE_PLAN_LABELS } from './pricing'

ensureArabicPdfFontsRegistered()

function joinAddress(parts: ReadonlyArray<string | null | undefined>): string {
  return parts.filter((part): part is string => Boolean(part && part.trim())).join(', ')
}

function vehicleName(vehicle: ContractSnapshot['vehicle']): string {
  return [vehicle.make, vehicle.model, vehicle.model_year ? `(${vehicle.model_year})` : null]
    .filter(Boolean)
    .join(' ')
}

function collectPolicies(terms: ContractSnapshot['terms']): Array<[string, string]> {
  const entries: ReadonlyArray<[string, string | null]> = [
    ['Fuel', terms.fuel_policy],
    ['Mileage', terms.mileage_policy],
    ['Late return', terms.late_return_policy],
    ['Damage', terms.damage_policy],
    ['Deposit', terms.deposit_policy],
  ]
  return entries.filter((entry): entry is [string, string] => Boolean(entry[1]))
}

function computeTotalDriven(snapshot: ContractSnapshot): number | null {
  const { handover } = snapshot
  if (handover.total_driven_km !== undefined && handover.total_driven_km !== null) {
    return handover.total_driven_km
  }
  if (handover.pickup_odometer !== null && handover.return_odometer !== null) {
    return Math.max(0, handover.return_odometer - handover.pickup_odometer)
  }
  return null
}

// -----------------------------------------------------------------------------
// Template 2: Classic Executive (Formal Bordered Corporate Agreement)
// -----------------------------------------------------------------------------

const classicStyles = StyleSheet.create({
  page: {
    paddingTop: 34,
    paddingBottom: 48,
    paddingHorizontal: 38,
    fontSize: 8.5,
    fontFamily: PDF_MIXED_FONT as unknown as string,
    color: '#111827',
    lineHeight: 1.4,
  },
  headerWrap: {
    alignItems: 'center',
    borderBottomWidth: 2,
    borderBottomColor: '#111827',
    paddingBottom: 10,
    marginBottom: 10,
  },
  logo: {
    maxWidth: 110,
    maxHeight: 34,
    objectFit: 'contain',
    marginBottom: 4,
  },
  agencyTitle: {
    fontSize: 14,
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    letterSpacing: 0.4,
    textAlign: 'center',
  },
  agencyMeta: {
    fontSize: 7.5,
    color: '#4B5563',
    textAlign: 'center',
    marginTop: 2,
  },
  metaStrip: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: '#111827',
    backgroundColor: '#F3F4F6',
    paddingVertical: 5,
    paddingHorizontal: 8,
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  metaCell: {
    flex: 1,
  },
  metaLabel: {
    fontSize: 6.8,
    color: '#6B7280',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  metaValue: {
    fontSize: 8.5,
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
  },
  twoCol: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 10,
  },
  box: {
    flex: 1,
    borderWidth: 0.75,
    borderColor: '#9CA3AF',
    padding: 8,
  },
  boxHeading: {
    fontSize: 7.2,
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: '#111827',
    borderBottomWidth: 0.5,
    borderBottomColor: '#D1D5DB',
    paddingBottom: 3,
    marginBottom: 5,
  },
  kvRow: {
    flexDirection: 'row',
    marginBottom: 2.5,
  },
  kvLabel: {
    width: 78,
    fontSize: 7.6,
    color: '#4B5563',
  },
  kvValue: {
    flex: 1,
    fontSize: 8,
  },
  kvStrong: {
    flex: 1,
    fontSize: 8,
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
  },
  sectionTitle: {
    fontSize: 7.5,
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    letterSpacing: 0.9,
    textTransform: 'uppercase',
    color: '#111827',
    marginTop: 8,
    marginBottom: 4,
  },
  tableWrap: {
    borderWidth: 0.75,
    borderColor: '#9CA3AF',
  },
  tableHead: {
    flexDirection: 'row',
    backgroundColor: '#F3F4F6',
    borderBottomWidth: 0.75,
    borderBottomColor: '#9CA3AF',
    paddingVertical: 4,
    paddingHorizontal: 6,
  },
  tableRow: {
    flexDirection: 'row',
    borderBottomWidth: 0.5,
    borderBottomColor: '#E5E7EB',
    paddingVertical: 3.5,
    paddingHorizontal: 6,
  },
  headText: {
    fontSize: 7.2,
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    color: '#374151',
    textTransform: 'uppercase',
  },
  colDesc: { flex: 1, fontSize: 8 },
  colKind: { width: 82, fontSize: 7.6, color: '#4B5563' },
  colQty: { width: 32, fontSize: 8, textAlign: 'right' },
  colAmt: { width: 72, fontSize: 8, textAlign: 'right' },
  totalsBox: {
    alignSelf: 'flex-end',
    width: 220,
    borderWidth: 0.75,
    borderColor: '#9CA3AF',
    padding: 7,
    marginTop: 8,
  },
  totRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 1.5,
  },
  totGrand: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: '#111827',
    marginTop: 3,
    paddingTop: 3,
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    fontSize: 9.2,
  },
  termsText: {
    fontSize: 7.4,
    color: '#374151',
    lineHeight: 1.45,
    textAlign: 'justify',
  },
  sigGrid: {
    flexDirection: 'row',
    gap: 14,
    marginTop: 14,
  },
  sigCard: {
    flex: 1,
    borderWidth: 0.75,
    borderColor: '#9CA3AF',
    padding: 8,
    minHeight: 62,
    justifyContent: 'flex-end',
  },
  sigMediaRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    minHeight: 34,
    marginBottom: 4,
  },
  sigImage: {
    maxHeight: 32,
    maxWidth: 110,
    objectFit: 'contain',
  },
  sealImage: {
    height: 34,
    width: 34,
    objectFit: 'contain',
  },
  sigLine: {
    borderTopWidth: 0.6,
    borderTopColor: '#4B5563',
    paddingTop: 3,
    fontSize: 7.4,
    color: '#4B5563',
  },
  footer: {
    position: 'absolute',
    bottom: 20,
    left: 38,
    right: 38,
    borderTopWidth: 0.5,
    borderTopColor: '#D1D5DB',
    paddingTop: 4,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  footerText: { fontSize: 6.8, color: '#6B7280' },
})

export function ClassicCorporateContractDocument({
  snapshot,
  logoUrl = null,
  renterSignatureUrl = null,
  agencySignatureUrl = null,
  agencySealUrl = null,
}: {
  snapshot: ContractSnapshot
  logoUrl?: string | null
  renterSignatureUrl?: string | null
  agencySignatureUrl?: string | null
  agencySealUrl?: string | null
}) {
  const {
    agency,
    vehicle,
    renter,
    drivers,
    rental,
    pricing,
    handover,
    terms,
    units,
    vehicle_assignments: vehicleAssignments,
  } = snapshot
  const locale = agency.locale || 'en'
  const pdfLocale = isWinAnsiLocale(locale) ? locale : 'en'
  const zone = { locale: pdfLocale, timeZone: agency.time_zone || 'UTC' }
  const cash = (minor: number) => formatPdfMoney(minor, pricing.currency, locale)
  const statedPolicies = collectPolicies(terms)
  const totalDriven = computeTotalDriven(snapshot)

  return (
    <Document
      title={`Rental agreement ${snapshot.contract_number}`}
      author={agency.name}
      subject={`${vehicleName(vehicle)} — ${renter.display_name}`}
    >
      <Page size="A4" style={classicStyles.page}>
        <View style={classicStyles.headerWrap}>
          {logoUrl ? <Image src={logoUrl} style={classicStyles.logo} /> : null}
          <Text style={classicStyles.agencyTitle}>{agency.legal_name || agency.name}</Text>
          <Text style={classicStyles.agencyMeta}>
            {joinAddress([
              agency.address_line1,
              agency.address_line2,
              agency.city,
              agency.region,
              agency.postal_code,
              agency.country_code,
            ])}
          </Text>
          <Text style={classicStyles.agencyMeta}>
            {[
              agency.phone,
              agency.email,
              agency.website,
              agency.tax_identifier ? `Tax ID: ${agency.tax_identifier}` : null,
            ]
              .filter(Boolean)
              .join('  ·  ')}
          </Text>
        </View>

        <View style={classicStyles.metaStrip}>
          <View style={classicStyles.metaCell}>
            <Text style={classicStyles.metaLabel}>Agreement No.</Text>
            <Text style={classicStyles.metaValue}>{snapshot.contract_number}</Text>
          </View>
          <View style={classicStyles.metaCell}>
            <Text style={classicStyles.metaLabel}>Issued</Text>
            <Text style={classicStyles.metaValue}>
              {formatDateTime(new Date(snapshot.issued_at), zone)}
            </Text>
          </View>
          <View style={classicStyles.metaCell}>
            <Text style={classicStyles.metaLabel}>Plan / Days</Text>
            <Text style={classicStyles.metaValue}>
              {rental.rate_plan ? RENTAL_RATE_PLAN_LABELS[rental.rate_plan] : 'Standard'} ·{' '}
              {rental.billable_days ?? 1}d
            </Text>
          </View>
          <View style={classicStyles.metaCell}>
            <Text style={classicStyles.metaLabel}>Version</Text>
            <Text style={classicStyles.metaValue}>v{snapshot.version}</Text>
          </View>
        </View>

        <View style={classicStyles.twoCol}>
          <View style={classicStyles.box}>
            <Text style={classicStyles.boxHeading}>Renter &amp; Authorised Drivers</Text>
            <View style={classicStyles.kvRow}>
              <Text style={classicStyles.kvLabel}>Renter</Text>
              <Text style={classicStyles.kvStrong}>{renter.display_name}</Text>
            </View>
            {renter.phone ? (
              <View style={classicStyles.kvRow}>
                <Text style={classicStyles.kvLabel}>Phone</Text>
                <Text style={classicStyles.kvValue}>{renter.phone}</Text>
              </View>
            ) : null}
            {renter.email ? (
              <View style={classicStyles.kvRow}>
                <Text style={classicStyles.kvLabel}>Email</Text>
                <Text style={classicStyles.kvValue}>{renter.email}</Text>
              </View>
            ) : null}
            <View style={classicStyles.kvRow}>
              <Text style={classicStyles.kvLabel}>Address</Text>
              <Text style={classicStyles.kvValue}>
                {joinAddress([
                  renter.address_line1,
                  renter.address_line2,
                  renter.city,
                  renter.country_code,
                ]) || '—'}
              </Text>
            </View>
            {renter.identity_documents.map((doc) => (
              <View key={`${doc.document_type}-${doc.document_number}`} style={classicStyles.kvRow}>
                <Text style={classicStyles.kvLabel}>
                  {doc.document_type === 'passport' ? 'Passport' : 'ID'}
                </Text>
                <Text style={classicStyles.kvValue}>
                  {[
                    doc.document_number,
                    doc.expires_on ? `exp ${formatIsoDate(doc.expires_on)}` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </View>
            ))}
            {drivers.map((d) => (
              <View key={d.customer_id} style={classicStyles.kvRow}>
                <Text style={classicStyles.kvLabel}>
                  {d.role === 'primary' ? 'Driver' : 'Addl. driver'}
                </Text>
                <Text style={classicStyles.kvValue}>
                  {[d.display_name, d.license_number ? `Lic ${d.license_number}` : null]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </View>
            ))}
          </View>

          <View style={classicStyles.box}>
            <Text style={classicStyles.boxHeading}>Vehicle, Period &amp; Allowance</Text>
            <View style={classicStyles.kvRow}>
              <Text style={classicStyles.kvLabel}>Vehicle</Text>
              <Text style={classicStyles.kvStrong}>{vehicleName(vehicle)}</Text>
            </View>
            <View style={classicStyles.kvRow}>
              <Text style={classicStyles.kvLabel}>Plate / VIN</Text>
              <Text style={classicStyles.kvValue}>
                {[vehicle.registration_plate, vehicle.vin].filter(Boolean).join(' · ')}
              </Text>
            </View>
            <View style={classicStyles.kvRow}>
              <Text style={classicStyles.kvLabel}>Collection</Text>
              <Text style={classicStyles.kvValue}>
                {formatDateTime(new Date(rental.starts_at), zone)}
                {rental.pickup_location ? ` (${rental.pickup_location})` : ''}
              </Text>
            </View>
            <View style={classicStyles.kvRow}>
              <Text style={classicStyles.kvLabel}>Return</Text>
              <Text style={classicStyles.kvValue}>
                {formatDateTime(new Date(rental.ends_at), zone)}
                {rental.return_location ? ` (${rental.return_location})` : ''}
              </Text>
            </View>
            {rental.kms_allowed !== null && rental.kms_allowed !== undefined ? (
              <View style={classicStyles.kvRow}>
                <Text style={classicStyles.kvLabel}>Allowed {units.distance}</Text>
                <Text style={classicStyles.kvValue}>
                  {rental.kms_allowed.toLocaleString(locale)} {units.distance}
                  {(rental.excess_km_rate_minor ?? 0) > 0
                    ? ` (${cash(rental.excess_km_rate_minor ?? 0)}/${units.distance} excess)`
                    : ''}
                </Text>
              </View>
            ) : null}
            {handover.pickup_odometer !== null || handover.return_odometer !== null ? (
              <View style={classicStyles.kvRow}>
                <Text style={classicStyles.kvLabel}>Odometer</Text>
                <Text style={classicStyles.kvValue}>
                  Out {handover.pickup_odometer ?? '—'} · In {handover.return_odometer ?? '—'}
                  {totalDriven !== null ? ` · Driven ${totalDriven} ${units.distance}` : ''}
                </Text>
              </View>
            ) : null}
          </View>
        </View>

        <Text style={classicStyles.sectionTitle}>Schedule of Charges</Text>
        <View style={classicStyles.tableWrap}>
          <View style={classicStyles.tableHead}>
            <Text style={[classicStyles.colKind, classicStyles.headText]}>Category</Text>
            <Text style={[classicStyles.colDesc, classicStyles.headText]}>Description</Text>
            <Text style={[classicStyles.colQty, classicStyles.headText]}>Qty</Text>
            <Text style={[classicStyles.colAmt, classicStyles.headText]}>Amount</Text>
          </View>
          {pricing.line_items.map((line, index) => (
            <View key={`${line.kind}-${index}`} style={classicStyles.tableRow}>
              <Text style={classicStyles.colKind}>{CHARGE_KIND_LABELS[line.kind]}</Text>
              <Text style={classicStyles.colDesc}>{line.description}</Text>
              <Text style={classicStyles.colQty}>{line.quantity}</Text>
              <Text style={classicStyles.colAmt}>{cash(line.amount_minor)}</Text>
            </View>
          ))}
        </View>

        <View style={classicStyles.totalsBox}>
          <View style={classicStyles.totRow}>
            <Text style={{ fontSize: 8, color: '#4B5563' }}>Subtotal</Text>
            <Text style={{ fontSize: 8 }}>{cash(pricing.subtotal_minor)}</Text>
          </View>
          {pricing.discount_minor > 0 ? (
            <View style={classicStyles.totRow}>
              <Text style={{ fontSize: 8, color: '#4B5563' }}>Discount</Text>
              <Text style={{ fontSize: 8 }}>−{cash(pricing.discount_minor)}</Text>
            </View>
          ) : null}
          {pricing.tax_rate_bps > 0 || pricing.tax_minor > 0
            ? computeTaxBreakdown({
                taxMinor: pricing.tax_minor,
                taxRateBps: pricing.tax_rate_bps,
                taxLabel: pricing.tax_label,
                countryCode: agency.country_code,
              }).map((line) => (
                <View key={line.label} style={classicStyles.totRow}>
                  <Text style={{ fontSize: 8, color: '#4B5563' }}>
                    {line.label} ({line.rateText})
                  </Text>
                  <Text style={{ fontSize: 8 }}>{cash(line.amountMinor)}</Text>
                </View>
              ))
            : null}
          <View style={classicStyles.totGrand}>
            <Text>Total</Text>
            <Text>{cash(pricing.total_minor)}</Text>
          </View>
          {pricing.deposit_minor > 0 ? (
            <Text style={{ fontSize: 7, color: '#6B7280', marginTop: 3 }}>
              Refundable security deposit: {cash(pricing.deposit_minor)}
            </Text>
          ) : null}
        </View>

        {vehicleAssignments && vehicleAssignments.length > 1 ? (
          <View break={false}>
            <Text style={classicStyles.sectionTitle}>Vehicle Swap Record</Text>
            <View style={classicStyles.tableWrap}>
              {vehicleAssignments.map((leg) => (
                <View key={leg.sequence_no} style={classicStyles.tableRow}>
                  <Text style={classicStyles.colDesc}>
                    #{leg.sequence_no} {leg.make} {leg.model} · {leg.registration_plate} (
                    {leg.swap_reason})
                  </Text>
                  <Text style={classicStyles.colKind}>
                    {leg.odometer_out} → {leg.odometer_in ?? 'Out'}
                  </Text>
                  <Text style={classicStyles.colAmt}>
                    {leg.driven_km !== null ? `${leg.driven_km} ${units.distance}` : '—'}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        {terms.contract_terms || statedPolicies.length > 0 ? (
          <View break={false}>
            <Text style={classicStyles.sectionTitle}>Terms &amp; Policies</Text>
            {statedPolicies.map(([label, text]) => (
              <Text key={label} style={[classicStyles.termsText, { marginBottom: 2 }]}>
                <Text style={{ fontFamily: PDF_MIXED_BOLD_FONT as unknown as string }}>
                  {label}:{' '}
                </Text>
                {text}
              </Text>
            ))}
            {terms.contract_terms ? (
              <Text style={[classicStyles.termsText, { marginTop: 3 }]}>
                {terms.contract_terms}
              </Text>
            ) : null}
          </View>
        ) : null}

        <View style={classicStyles.sigGrid} break={false}>
          <View style={classicStyles.sigCard}>
            {renterSignatureUrl ? (
              <View style={classicStyles.sigMediaRow}>
                <Image src={renterSignatureUrl} style={classicStyles.sigImage} />
              </View>
            ) : null}
            <Text style={classicStyles.sigLine}>
              Renter signature ({renter.display_name}) · Date
            </Text>
          </View>
          <View style={classicStyles.sigCard}>
            {agencySignatureUrl || agencySealUrl ? (
              <View style={classicStyles.sigMediaRow}>
                {agencySignatureUrl ? (
                  <Image src={agencySignatureUrl} style={classicStyles.sigImage} />
                ) : null}
                {agencySealUrl ? (
                  <Image src={agencySealUrl} style={classicStyles.sealImage} />
                ) : null}
              </View>
            ) : null}
            <Text style={classicStyles.sigLine}>Authorised representative ({agency.name})</Text>
          </View>
        </View>

        <View style={classicStyles.footer} fixed>
          <Text style={classicStyles.footerText}>
            {terms.footer || `${agency.name} · Rental agreement ${snapshot.contract_number}`}
          </Text>
          <Text
            style={classicStyles.footerText}
            render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`}
          />
        </View>
      </Page>
    </Document>
  )
}

// -----------------------------------------------------------------------------
// Template 3: Compact Desk (High-Density Counter Print)
// -----------------------------------------------------------------------------

const compactStyles = StyleSheet.create({
  page: {
    paddingTop: 26,
    paddingBottom: 38,
    paddingHorizontal: 28,
    fontSize: 7.8,
    fontFamily: PDF_MIXED_FONT as unknown as string,
    color: '#0F172A',
    lineHeight: 1.35,
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1.2,
    borderBottomColor: '#0F172A',
    paddingBottom: 6,
    marginBottom: 8,
  },
  titleRight: {
    alignItems: 'flex-end',
  },
  agencyName: {
    fontSize: 12,
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
  },
  subLine: {
    fontSize: 7,
    color: '#475569',
  },
  contractBadge: {
    fontSize: 10.5,
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
  },
  triGrid: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
  },
  card: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    borderWidth: 0.6,
    borderColor: '#CBD5E1',
    borderRadius: 2,
    padding: 6,
  },
  cardTitle: {
    fontSize: 6.8,
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    color: '#475569',
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    marginBottom: 3,
  },
  line: {
    fontSize: 7.4,
    marginBottom: 1.5,
  },
  bold: {
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
  },
  midRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 8,
  },
  chargesCol: {
    flex: 1.45,
    borderWidth: 0.6,
    borderColor: '#CBD5E1',
  },
  summaryCol: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    borderWidth: 0.6,
    borderColor: '#CBD5E1',
    padding: 6,
    justifyContent: 'space-between',
  },
  cHead: {
    flexDirection: 'row',
    backgroundColor: '#E2E8F0',
    paddingHorizontal: 5,
    paddingVertical: 3,
  },
  cRow: {
    flexDirection: 'row',
    borderTopWidth: 0.5,
    borderTopColor: '#E2E8F0',
    paddingHorizontal: 5,
    paddingVertical: 2.5,
  },
  totLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  grandLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: '#0F172A',
    paddingTop: 3,
    marginTop: 3,
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    fontSize: 9,
  },
  compactTerms: {
    borderTopWidth: 0.6,
    borderTopColor: '#CBD5E1',
    paddingTop: 5,
    marginTop: 4,
  },
  sigRow: {
    flexDirection: 'row',
    gap: 20,
    marginTop: 14,
  },
  sigSlot: {
    flex: 1,
  },
  sigBox: {
    borderTopWidth: 0.7,
    borderTopColor: '#0F172A',
    paddingTop: 3,
    fontSize: 7,
    color: '#475569',
  },
  footer: {
    position: 'absolute',
    bottom: 16,
    left: 28,
    right: 28,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  footerText: { fontSize: 6.5, color: '#64748B' },
})

export function CompactDeskContractDocument({
  snapshot,
  logoUrl = null,
  renterSignatureUrl = null,
  agencySignatureUrl = null,
  agencySealUrl = null,
}: {
  snapshot: ContractSnapshot
  logoUrl?: string | null
  renterSignatureUrl?: string | null
  agencySignatureUrl?: string | null
  agencySealUrl?: string | null
}) {
  const {
    agency,
    vehicle,
    renter,
    drivers,
    rental,
    pricing,
    handover,
    terms,
    units,
    vehicle_assignments: vehicleAssignments,
  } = snapshot
  const locale = agency.locale || 'en'
  const pdfLocale = isWinAnsiLocale(locale) ? locale : 'en'
  const zone = { locale: pdfLocale, timeZone: agency.time_zone || 'UTC' }
  const cash = (minor: number) => formatPdfMoney(minor, pricing.currency, locale)
  const statedPolicies = collectPolicies(terms)
  const totalDriven = computeTotalDriven(snapshot)
  const primaryDriver = drivers.find((d) => d.role === 'primary') ?? drivers[0] ?? null

  return (
    <Document
      title={`Rental agreement ${snapshot.contract_number}`}
      author={agency.name}
      subject={`${vehicleName(vehicle)} — ${renter.display_name}`}
    >
      <Page size="A4" style={compactStyles.page}>
        <View style={compactStyles.topBar}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            {logoUrl ? (
              <Image src={logoUrl} style={{ maxWidth: 80, maxHeight: 26, objectFit: 'contain' }} />
            ) : null}
            <View>
              <Text style={compactStyles.agencyName}>{agency.legal_name || agency.name}</Text>
              <Text style={compactStyles.subLine}>
                {[agency.phone, agency.email, agency.city].filter(Boolean).join(' · ')}
              </Text>
            </View>
          </View>
          <View style={compactStyles.titleRight}>
            <Text style={compactStyles.contractBadge}>{snapshot.contract_number}</Text>
            <Text style={compactStyles.subLine}>
              Issued {formatDate(new Date(snapshot.issued_at), zone)} · v{snapshot.version}
            </Text>
          </View>
        </View>

        <View style={compactStyles.triGrid}>
          <View style={compactStyles.card}>
            <Text style={compactStyles.cardTitle}>Renter &amp; Driver</Text>
            <Text style={[compactStyles.line, compactStyles.bold]}>{renter.display_name}</Text>
            {renter.phone ? <Text style={compactStyles.line}>{renter.phone}</Text> : null}
            {renter.identity_documents[0] ? (
              <Text style={compactStyles.line}>
                ID: {renter.identity_documents[0].document_number}
              </Text>
            ) : null}
            {primaryDriver?.license_number ? (
              <Text style={compactStyles.line}>Lic: {primaryDriver.license_number}</Text>
            ) : null}
          </View>

          <View style={compactStyles.card}>
            <Text style={compactStyles.cardTitle}>Vehicle &amp; Mileage</Text>
            <Text style={[compactStyles.line, compactStyles.bold]}>{vehicleName(vehicle)}</Text>
            <Text style={compactStyles.line}>Plate: {vehicle.registration_plate}</Text>
            {rental.kms_allowed !== null && rental.kms_allowed !== undefined ? (
              <Text style={compactStyles.line}>
                Limit: {rental.kms_allowed.toLocaleString(locale)} {units.distance}
                {(rental.excess_km_rate_minor ?? 0) > 0
                  ? ` (+${cash(rental.excess_km_rate_minor ?? 0)}/${units.distance})`
                  : ''}
              </Text>
            ) : null}
            {totalDriven !== null ? (
              <Text style={compactStyles.line}>
                Driven: {totalDriven.toLocaleString(locale)} {units.distance}
              </Text>
            ) : null}
          </View>

          <View style={compactStyles.card}>
            <Text style={compactStyles.cardTitle}>Period</Text>
            <Text style={compactStyles.line}>
              <Text style={compactStyles.bold}>Out: </Text>
              {formatDateTime(new Date(rental.starts_at), zone)}
            </Text>
            <Text style={compactStyles.line}>
              <Text style={compactStyles.bold}>In: </Text>
              {formatDateTime(new Date(rental.ends_at), zone)}
            </Text>
            <Text style={compactStyles.line}>
              {rental.rate_plan ? RENTAL_RATE_PLAN_LABELS[rental.rate_plan] : 'Daily'} ·{' '}
              {rental.billable_days ?? 1} days
            </Text>
            {rental.pickup_location ? (
              <Text style={compactStyles.line}>Loc: {rental.pickup_location}</Text>
            ) : null}
          </View>
        </View>

        <View style={compactStyles.midRow}>
          <View style={compactStyles.chargesCol}>
            <View style={compactStyles.cHead}>
              <Text style={[{ flex: 1, fontSize: 7 }, compactStyles.bold]}>DESCRIPTION</Text>
              <Text style={[{ width: 28, textAlign: 'right', fontSize: 7 }, compactStyles.bold]}>
                QTY
              </Text>
              <Text style={[{ width: 64, textAlign: 'right', fontSize: 7 }, compactStyles.bold]}>
                AMOUNT
              </Text>
            </View>
            {pricing.line_items.map((line, i) => (
              <View key={`${line.kind}-${i}`} style={compactStyles.cRow}>
                <Text style={{ flex: 1, fontSize: 7.3 }}>{line.description}</Text>
                <Text style={{ width: 28, textAlign: 'right', fontSize: 7.3 }}>
                  {line.quantity}
                </Text>
                <Text style={{ width: 64, textAlign: 'right', fontSize: 7.3 }}>
                  {cash(line.amount_minor)}
                </Text>
              </View>
            ))}
          </View>

          <View style={compactStyles.summaryCol}>
            <View>
              <Text style={compactStyles.cardTitle}>Summary</Text>
              <View style={compactStyles.totLine}>
                <Text style={{ fontSize: 7.4, color: '#475569' }}>Subtotal</Text>
                <Text style={{ fontSize: 7.4 }}>{cash(pricing.subtotal_minor)}</Text>
              </View>
              {pricing.discount_minor > 0 ? (
                <View style={compactStyles.totLine}>
                  <Text style={{ fontSize: 7.4, color: '#475569' }}>Discount</Text>
                  <Text style={{ fontSize: 7.4 }}>−{cash(pricing.discount_minor)}</Text>
                </View>
              ) : null}
              {pricing.tax_rate_bps > 0 || pricing.tax_minor > 0
                ? computeTaxBreakdown({
                    taxMinor: pricing.tax_minor,
                    taxRateBps: pricing.tax_rate_bps,
                    taxLabel: pricing.tax_label,
                    countryCode: agency.country_code,
                  }).map((t) => (
                    <View key={t.label} style={compactStyles.totLine}>
                      <Text style={{ fontSize: 7.4, color: '#475569' }}>
                        {t.label} ({t.rateText})
                      </Text>
                      <Text style={{ fontSize: 7.4 }}>{cash(t.amountMinor)}</Text>
                    </View>
                  ))
                : null}
              <View style={compactStyles.grandLine}>
                <Text>Total</Text>
                <Text>{cash(pricing.total_minor)}</Text>
              </View>
            </View>
            {pricing.deposit_minor > 0 ? (
              <Text style={{ fontSize: 6.8, color: '#64748B', marginTop: 4 }}>
                Deposit held separately: {cash(pricing.deposit_minor)}
              </Text>
            ) : null}
          </View>
        </View>

        {handover.picked_up_at || handover.returned_at || (vehicleAssignments?.length ?? 0) > 1 ? (
          <View style={[compactStyles.card, { flex: 0, marginBottom: 6 }]}>
            <Text style={compactStyles.cardTitle}>Handover &amp; Vehicle Movement</Text>
            <Text style={compactStyles.line}>
              Out: {handover.pickup_odometer ?? '—'} {units.distance} · Fuel{' '}
              {handover.pickup_fuel_percent ?? '—'}% | In: {handover.return_odometer ?? '—'}{' '}
              {units.distance} · Fuel {handover.return_fuel_percent ?? '—'}%
            </Text>
            {vehicleAssignments && vehicleAssignments.length > 1 ? (
              <Text style={compactStyles.line}>
                Swaps:{' '}
                {vehicleAssignments
                  .map(
                    (leg) =>
                      `#${leg.sequence_no} ${leg.registration_plate} (${leg.odometer_out}→${leg.odometer_in ?? 'Out'})`,
                  )
                  .join(' · ')}
              </Text>
            ) : null}
          </View>
        ) : null}

        {terms.contract_terms || statedPolicies.length > 0 ? (
          <View style={compactStyles.compactTerms} break={false}>
            <Text style={compactStyles.cardTitle}>Terms &amp; Policies</Text>
            {statedPolicies.map(([label, text]) => (
              <Text key={label} style={{ fontSize: 6.9, color: '#334155', marginBottom: 1.5 }}>
                <Text style={compactStyles.bold}>{label}: </Text>
                {text}
              </Text>
            ))}
            {terms.contract_terms ? (
              <Text style={{ fontSize: 6.8, color: '#334155', marginTop: 2 }}>
                {terms.contract_terms}
              </Text>
            ) : null}
          </View>
        ) : null}

        <View style={compactStyles.sigRow} break={false}>
          <View style={compactStyles.sigSlot}>
            <View style={classicStyles.sigMediaRow}>
              {renterSignatureUrl ? (
                <Image src={renterSignatureUrl} style={classicStyles.sigImage} />
              ) : null}
            </View>
            <View style={compactStyles.sigBox}>
              <Text>Renter: {renter.display_name}</Text>
            </View>
          </View>
          <View style={compactStyles.sigSlot}>
            <View style={classicStyles.sigMediaRow}>
              {agencySignatureUrl ? (
                <Image src={agencySignatureUrl} style={classicStyles.sigImage} />
              ) : null}
              {agencySealUrl ? <Image src={agencySealUrl} style={classicStyles.sealImage} /> : null}
            </View>
            <View style={compactStyles.sigBox}>
              <Text>Agency: {agency.name}</Text>
            </View>
          </View>
        </View>

        <View style={compactStyles.footer} fixed>
          <Text style={compactStyles.footerText}>
            {terms.footer || `${agency.name} · ${snapshot.contract_number}`}
          </Text>
          <Text
            style={compactStyles.footerText}
            render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`}
          />
        </View>
      </Page>
    </Document>
  )
}
