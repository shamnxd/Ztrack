import {
  Circle,
  Document,
  G,
  Image,
  Line,
  Page,
  Path,
  Rect,
  StyleSheet,
  Svg,
  Text,
  View,
} from '@react-pdf/renderer'

import { formatDate, formatIsoDate, formatTime } from '@/lib/datetime/format'
import { hasArabicScript } from '@/lib/i18n/arabic'
import { getCountryName, isWinAnsiLocale } from '@/lib/i18n/regions'
import { formatPdfMoney } from '@/lib/money/money'
import {
  PDF_ARABIC_BOLD_FONT,
  PDF_ARABIC_FONT,
  PDF_ARABIC_MEDIUM_FONT,
  PDF_MIXED_BOLD_FONT,
  PDF_MIXED_FONT,
  ensureArabicPdfFontsRegistered,
} from '@/lib/pdf/arabic-font'
import type { ContractSnapshot } from '@/types/database'

import { resolveBilingualClauses } from './bilingual-terms'
import { resolveActiveHandover } from './contract-templates'
import {
  type VehicleCheckMark,
  normalizeVehicleCheckReport,
  vehicleCheckPointsToSvgPath,
} from './vehicle-check-report'

ensureArabicPdfFontsRegistered()

const BORDER = '#262B28'
const RULE = '#9CA3AF'
const WASH = '#F3F4F6'
const INK = '#111827'
const MUTED = '#374151'

function valueFontFamily(value: string): string {
  return (hasArabicScript(value) ? PDF_ARABIC_BOLD_FONT : PDF_MIXED_BOLD_FONT) as unknown as string
}

const styles = StyleSheet.create({
  page: {
    paddingTop: 14,
    paddingBottom: 12,
    paddingHorizontal: 20,
    fontFamily: PDF_MIXED_FONT as unknown as string,
    fontSize: 8.3,
    color: INK,
    lineHeight: 1.28,
    backgroundColor: '#FFFFFF',
  },
  masthead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1.2,
    borderBottomColor: BORDER,
    paddingBottom: 3.5,
    marginBottom: 3,
    gap: 10,
  },
  mastheadLeft: {
    width: '34%',
    gap: 1.2,
  },
  mastheadCenter: {
    width: '32%',
    alignItems: 'center',
    justifyContent: 'center',
    textAlign: 'center',
  },
  mastheadRight: {
    width: '34%',
    alignItems: 'flex-end',
    textAlign: 'right',
    gap: 1.5,
  },
  mastheadArCrRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'baseline',
    gap: 4,
  },
  logo: {
    maxWidth: 120,
    maxHeight: 30,
    objectFit: 'contain',
    marginBottom: 2,
  },
  agencyEnTitle: {
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    fontSize: 10.6,
    lineHeight: 1.22,
    color: '#000000',
    marginBottom: 1.5,
  },
  agencyArTitle: {
    fontFamily: PDF_ARABIC_BOLD_FONT as unknown as string,
    fontSize: 11.2,
    lineHeight: 1.36,
    marginBottom: 2,
    paddingHorizontal: 1.5,
    color: '#000000',
    textAlign: 'right',
  },
  mastheadDetailEn: {
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    fontSize: 8.1,
    lineHeight: 1.24,
    color: '#000000',
  },
  mastheadDetailAr: {
    fontFamily: PDF_ARABIC_BOLD_FONT as unknown as string,
    fontSize: 8.5,
    lineHeight: 1.34,
    paddingHorizontal: 1.5,
    color: '#000000',
    textAlign: 'right',
  },
  smallText: {
    fontSize: 7.8,
    lineHeight: 1.28,
    color: MUTED,
  },
  smallArText: {
    fontFamily: PDF_ARABIC_MEDIUM_FONT as unknown as string,
    fontSize: 8.2,
    lineHeight: 1.4,
    paddingHorizontal: 1.5,
    color: MUTED,
    textAlign: 'right',
  },
  agreementHeading: {
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    fontSize: 10.2,
    lineHeight: 1.25,
    color: INK,
  },
  agreementHeadingAr: {
    fontFamily: PDF_ARABIC_BOLD_FONT as unknown as string,
    fontSize: 10.8,
    lineHeight: 1.4,
    paddingHorizontal: 1.5,
    color: INK,
    textAlign: 'center',
  },
  agreementNoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 2.5,
    paddingHorizontal: 2,
  },
  agreementNoText: {
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    fontSize: 9.0,
  },
  mainGrid: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: BORDER,
  },
  leftCol: {
    width: '50.5%',
    borderRightWidth: 1,
    borderRightColor: BORDER,
    justifyContent: 'space-between',
  },
  rightCol: {
    width: '49.5%',
    justifyContent: 'space-between',
  },
  box: {
    borderBottomWidth: 0.7,
    borderBottomColor: BORDER,
    paddingHorizontal: 5,
    paddingVertical: 2.2,
  },
  splitRow: {
    flexDirection: 'row',
    borderBottomWidth: 0.7,
    borderBottomColor: BORDER,
  },
  halfCellLeft: {
    width: '50%',
    borderRightWidth: 0.7,
    borderRightColor: BORDER,
    paddingHorizontal: 5,
    paddingVertical: 2.2,
  },
  halfCellRight: {
    width: '50%',
    paddingHorizontal: 5,
    paddingVertical: 2.2,
  },
  bilingualLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 4,
    marginBottom: 0.5,
  },
  enLabel: {
    fontSize: 7.2,
    lineHeight: 1.2,
    color: MUTED,
  },
  arLabel: {
    fontFamily: PDF_ARABIC_MEDIUM_FONT as unknown as string,
    fontSize: 7.5,
    lineHeight: 1.32,
    paddingHorizontal: 1.5,
    color: MUTED,
    textAlign: 'right',
  },
  valueStrong: {
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    fontSize: 8.4,
    lineHeight: 1.28,
    color: INK,
  },
  bilingualNameRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 6,
  },
  bilingualNameStack: {
    flexDirection: 'column',
    gap: 0.5,
  },
  nameValueLeft: {
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    fontSize: 8.4,
    lineHeight: 1.28,
    color: INK,
    textAlign: 'left',
    flexShrink: 1,
  },
  nameValueLeftStacked: {
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    fontSize: 8.0,
    lineHeight: 1.22,
    color: INK,
    textAlign: 'left',
    width: '100%',
  },
  nameValueRight: {
    fontFamily: PDF_ARABIC_BOLD_FONT as unknown as string,
    fontSize: 8.6,
    lineHeight: 1.34,
    paddingHorizontal: 1.5,
    color: INK,
    textAlign: 'right',
    flexShrink: 1,
  },
  nameValueRightStacked: {
    fontFamily: PDF_ARABIC_BOLD_FONT as unknown as string,
    fontSize: 8.2,
    lineHeight: 1.28,
    paddingHorizontal: 1.5,
    color: INK,
    textAlign: 'right',
    width: '100%',
  },
  valueNormal: {
    fontSize: 8.2,
    lineHeight: 1.26,
    color: INK,
  },
  bandHeader: {
    backgroundColor: WASH,
    borderBottomWidth: 0.7,
    borderBottomColor: BORDER,
    paddingHorizontal: 5,
    paddingVertical: 1.8,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  bandHeaderText: {
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    fontSize: 7.8,
    lineHeight: 1.2,
    color: INK,
  },
  bandHeaderArText: {
    fontFamily: PDF_ARABIC_BOLD_FONT as unknown as string,
    fontSize: 8.2,
    lineHeight: 1.32,
    paddingHorizontal: 1.5,
    color: INK,
    textAlign: 'right',
  },
  excessBox: {
    borderBottomWidth: 0.7,
    borderBottomColor: BORDER,
    paddingHorizontal: 5,
    paddingVertical: 2.6,
    gap: 1.2,
  },
  excessAr: {
    fontFamily: PDF_ARABIC_MEDIUM_FONT as unknown as string,
    fontSize: 7.3,
    textAlign: 'right',
    lineHeight: 1.32,
    paddingHorizontal: 1.5,
    color: INK,
  },
  excessEn: {
    fontSize: 7.1,
    lineHeight: 1.22,
    color: INK,
  },
  inspectionWrap: {
    borderBottomWidth: 0.7,
    borderBottomColor: BORDER,
    paddingHorizontal: 5,
    paddingVertical: 2.8,
  },
  diagramGrid: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 5,
    marginTop: 2,
  },
  diagramBox: {
    width: '41%',
    borderWidth: 0.6,
    borderColor: RULE,
    padding: 2,
    alignItems: 'center',
  },
  diagramBadge: {
    alignSelf: 'flex-start',
    borderWidth: 0.7,
    borderColor: BORDER,
    paddingHorizontal: 3.5,
    paddingVertical: 0.5,
    fontSize: 7.0,
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    marginBottom: 1,
  },
  checklistCenter: {
    width: '14%',
    alignItems: 'center',
    gap: 3.5,
  },
  tickSquare: {
    width: 9,
    height: 9,
    borderWidth: 0.7,
    borderColor: BORDER,
    alignItems: 'center',
    justifyContent: 'center',
  },
  legendBox: {
    marginTop: 2.5,
    borderWidth: 0.8,
    borderColor: BORDER,
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingVertical: 1.6,
  },
  legendItem: {
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    fontSize: 7.1,
  },
  remarksBox: {
    borderBottomWidth: 0.7,
    borderBottomColor: BORDER,
    paddingHorizontal: 5,
    paddingVertical: 2.2,
    minHeight: 22,
  },
  signaturesBox: {
    flexDirection: 'row',
    paddingHorizontal: 7,
    paddingTop: 4,
    paddingBottom: 4,
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    gap: 14,
  },
  sigSlot: {
    width: '48%',
  },
  sigMediaRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'flex-start',
    gap: 7,
    minHeight: 28,
    paddingBottom: 2,
  },
  sigSpacer: {
    height: 16,
  },
  sigImage: {
    maxHeight: 27,
    maxWidth: 112,
    objectFit: 'contain',
  },
  sealImage: {
    height: 40,
    width: 40,
    objectFit: 'contain',
  },
  sigCol: {
    borderTopWidth: 0.6,
    borderTopColor: RULE,
    paddingTop: 3,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  table3Row: {
    flexDirection: 'row',
    borderBottomWidth: 0.7,
    borderBottomColor: BORDER,
  },
  table3Cell: {
    width: '33.33%',
    borderRightWidth: 0.7,
    borderRightColor: BORDER,
    paddingHorizontal: 4,
    paddingVertical: 1.9,
  },
  table3CellLast: {
    width: '33.34%',
    paddingHorizontal: 4,
    paddingVertical: 1.9,
  },
  fuelNoteRow: {
    borderBottomWidth: 0.7,
    borderBottomColor: BORDER,
    paddingHorizontal: 5,
    paddingVertical: 1.9,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 4,
  },
  fuelRow: {
    flexDirection: 'row',
    borderBottomWidth: 0.7,
    borderBottomColor: BORDER,
    alignItems: 'stretch',
  },
  fuelTitle: {
    width: '22%',
    borderRightWidth: 0.7,
    borderRightColor: BORDER,
    paddingHorizontal: 4,
    paddingVertical: 1.9,
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    fontSize: 7.5,
  },
  fuelQuarter: {
    width: '10.5%',
    borderRightWidth: 0.7,
    borderRightColor: BORDER,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 1.9,
    fontSize: 7.5,
  },
  fuelQuarterActive: {
    backgroundColor: '#E5E7EB',
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
  },
  excessKmsCell: {
    width: '36%',
    paddingHorizontal: 4,
    paddingVertical: 1.9,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  chargeRow: {
    flexDirection: 'row',
    borderBottomWidth: 0.6,
    borderBottomColor: BORDER,
    alignItems: 'stretch',
  },
  chargeDesc: {
    width: '67%',
    borderRightWidth: 0.7,
    borderRightColor: BORDER,
    paddingHorizontal: 4,
    paddingVertical: 1.7,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 4,
  },
  chargeAmt: {
    width: '33%',
    paddingHorizontal: 5,
    paddingVertical: 1.7,
    textAlign: 'right',
    fontSize: 8.1,
  },
  chargeDescTitle: {
    fontSize: 7.4,
    lineHeight: 1.22,
    color: INK,
  },
  chargeDescAr: {
    fontFamily: PDF_ARABIC_MEDIUM_FONT as unknown as string,
    fontSize: 7.6,
    lineHeight: 1.32,
    paddingHorizontal: 1.5,
    color: MUTED,
    textAlign: 'right',
  },
  hireTypeBadge: {
    borderWidth: 0.6,
    borderColor: BORDER,
    paddingHorizontal: 3.5,
    paddingVertical: 0.8,
    fontSize: 7.4,
    marginLeft: 2,
  },
  hireTypeActive: {
    backgroundColor: INK,
    color: '#FFFFFF',
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
  },
  paymentGrid: {
    flexDirection: 'row',
    borderBottomWidth: 0.7,
    borderBottomColor: BORDER,
  },
  declBox: {
    paddingHorizontal: 5,
    paddingVertical: 2.5,
    gap: 1.4,
  },
  declAr: {
    fontFamily: PDF_ARABIC_MEDIUM_FONT as unknown as string,
    fontSize: 7.2,
    textAlign: 'right',
    lineHeight: 1.32,
    paddingHorizontal: 1.5,
  },
  declEn: {
    fontSize: 7.1,
    lineHeight: 1.22,
  },
  // Page 2 - Bilingual Terms
  termsPage: {
    paddingTop: 14,
    paddingBottom: 62,
    paddingHorizontal: 24,
    fontFamily: PDF_MIXED_FONT as unknown as string,
    fontSize: 8.2,
    color: INK,
    lineHeight: 1.3,
    backgroundColor: '#FFFFFF',
  },
  termsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: BORDER,
    paddingBottom: 5,
    marginBottom: 6,
  },
  termsHeaderTitle: {
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    fontSize: 12.0,
  },
  termsHeaderTitleAr: {
    fontFamily: PDF_ARABIC_BOLD_FONT as unknown as string,
    fontSize: 12.4,
    lineHeight: 1.38,
    paddingHorizontal: 2,
    paddingBottom: 2,
  },
  clauseRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 14,
    marginBottom: 3.4,
  },
  clauseEn: {
    width: '49%',
    fontSize: 7.8,
    lineHeight: 1.26,
    textAlign: 'left',
  },
  clauseAr: {
    fontFamily: PDF_ARABIC_FONT as unknown as string,
    width: '49%',
    fontSize: 8.2,
    lineHeight: 1.34,
    paddingHorizontal: 1.5,
    paddingBottom: 1,
    textAlign: 'right',
  },
  termsFooterSig: {
    position: 'absolute',
    bottom: 14,
    left: 24,
    right: 24,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    borderTopWidth: 0.7,
    borderTopColor: RULE,
    paddingTop: 6,
    gap: 20,
    backgroundColor: '#FFFFFF',
  },
  termsFooterPair: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  termsSigSlot: {
    width: '44%',
  },
  termsDateSlot: {
    width: '36%',
  },
  termsSigMediaRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'flex-start',
    minHeight: 30,
    paddingBottom: 2,
  },
  termsSigImage: {
    maxHeight: 28,
    maxWidth: 112,
    objectFit: 'contain',
  },
  termsSigLine: {
    borderTopWidth: 0.6,
    borderTopColor: RULE,
    paddingTop: 2.5,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  termsDateValue: {
    fontFamily: PDF_MIXED_BOLD_FONT as unknown as string,
    fontSize: 8.2,
    color: INK,
    paddingBottom: 3,
  },
})

function BilingualLabel({ en, ar }: { en: string; ar: string }) {
  return (
    <View style={styles.bilingualLabelRow}>
      <Text style={[styles.enLabel, { flexShrink: 1 }]}>{en}</Text>
      <Text style={styles.arLabel}>{ar}</Text>
    </View>
  )
}

const CHECK_MARK_COLOR = '#DC2626'

function CarCheckDiagramSvg({ marks = [] }: { readonly marks?: ReadonlyArray<VehicleCheckMark> }) {
  return (
    <Svg width={66} height={84} viewBox="0 0 100 136">
      {/* Top & bottom labels */}
      {/* Car body outer silhouette */}
      <Rect
        x={20}
        y={14}
        width={60}
        height={108}
        rx={12}
        stroke={BORDER}
        strokeWidth={1.2}
        fill="none"
      />
      {/* Front & rear bumpers */}
      <Line x1={24} y1={24} x2={76} y2={24} stroke={BORDER} strokeWidth={0.9} />
      <Line x1={24} y1={112} x2={76} y2={112} stroke={BORDER} strokeWidth={0.9} />
      {/* Hood & Trunk */}
      <Path d="M 24 24 L 30 44 L 70 44 L 76 24" stroke={BORDER} strokeWidth={0.8} fill="none" />
      <Path d="M 24 112 L 30 92 L 70 92 L 76 112" stroke={BORDER} strokeWidth={0.8} fill="none" />
      {/* Windshield & rear glass */}
      <Rect x={30} y={44} width={40} height={12} stroke={BORDER} strokeWidth={0.8} fill="#F9FAFB" />
      <Rect x={30} y={80} width={40} height={12} stroke={BORDER} strokeWidth={0.8} fill="#F9FAFB" />
      {/* Roof */}
      <Rect x={30} y={56} width={40} height={24} stroke={BORDER} strokeWidth={0.8} fill="none" />
      {/* Side doors */}
      <Line x1={20} y1={68} x2={30} y2={68} stroke={BORDER} strokeWidth={0.8} />
      <Line x1={70} y1={68} x2={80} y2={68} stroke={BORDER} strokeWidth={0.8} />
      {/* Mirrors */}
      <Rect
        x={14}
        y={44}
        width={6}
        height={8}
        rx={1.5}
        stroke={BORDER}
        strokeWidth={0.8}
        fill="none"
      />
      <Rect
        x={80}
        y={44}
        width={6}
        height={8}
        rx={1.5}
        stroke={BORDER}
        strokeWidth={0.8}
        fill="none"
      />
      {/* Wheels / fenders */}
      <Circle cx={20} cy={32} r={4.2} stroke={BORDER} strokeWidth={0.8} fill="#FFFFFF" />
      <Circle cx={80} cy={32} r={4.2} stroke={BORDER} strokeWidth={0.8} fill="#FFFFFF" />
      <Circle cx={20} cy={104} r={4.2} stroke={BORDER} strokeWidth={0.8} fill="#FFFFFF" />
      <Circle cx={80} cy={104} r={4.2} stroke={BORDER} strokeWidth={0.8} fill="#FFFFFF" />

      {marks.map((mark, index) => {
        if (mark.kind === 'dent') {
          return (
            <G key={`mark-${index}`}>
              <Line
                x1={mark.x - 3.4}
                y1={mark.y - 3.4}
                x2={mark.x + 3.4}
                y2={mark.y + 3.4}
                stroke={CHECK_MARK_COLOR}
                strokeWidth={1.6}
                strokeLinecap="round"
              />
              <Line
                x1={mark.x + 3.4}
                y1={mark.y - 3.4}
                x2={mark.x - 3.4}
                y2={mark.y + 3.4}
                stroke={CHECK_MARK_COLOR}
                strokeWidth={1.6}
                strokeLinecap="round"
              />
            </G>
          )
        }
        if (mark.kind === 'missing') {
          return (
            <Circle
              key={`mark-${index}`}
              cx={mark.x}
              cy={mark.y}
              r={3.8}
              stroke={CHECK_MARK_COLOR}
              strokeWidth={1.6}
              fill="none"
            />
          )
        }
        if (mark.kind === 'scratch') {
          return (
            <Path
              key={`mark-${index}`}
              d={vehicleCheckPointsToSvgPath(mark.points)}
              stroke={CHECK_MARK_COLOR}
              strokeWidth={1.6}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          )
        }
        return null
      })}
    </Svg>
  )
}

function fuelBucket(percent: number | null | undefined): 'E' | '1/4' | '1/2' | 'F' | null {
  if (percent === null || percent === undefined) return null
  if (percent <= 15) return 'E'
  if (percent <= 40) return '1/4'
  if (percent <= 75) return '1/2'
  return 'F'
}

export interface BilingualContractDocumentProps {
  readonly snapshot: ContractSnapshot
  readonly logoUrl?: string | null
  readonly renterSignatureUrl?: string | null
  readonly signedAt?: string | null
}

export function BilingualContractDocument({
  snapshot,
  logoUrl = null,
  renterSignatureUrl = null,
  signedAt = null,
}: BilingualContractDocumentProps) {
  const {
    agency,
    vehicle,
    renter,
    drivers,
    rental,
    pricing,
    handover,
    terms,
    vehicle_assignments: vehicleAssignments,
  } = snapshot
  const locale = agency.locale || 'en'
  const pdfLocale = isWinAnsiLocale(locale) ? locale : 'en'
  const zone = { locale: pdfLocale, timeZone: agency.time_zone || 'UTC' }
  const cash = (minor: number) => formatPdfMoney(minor, pricing.currency, locale)

  const primaryDriver = drivers.find((d) => d.role === 'primary') ?? drivers[0] ?? null
  const additionalDriver =
    drivers.find((d) => d.role !== 'primary') ?? (drivers.length > 1 ? drivers[1] : null) ?? null

  const licenceSource = primaryDriver
  const identityDoc = renter.identity_documents[0] ?? null

  const activeHandover = resolveActiveHandover(snapshot)
  const checkReport = normalizeVehicleCheckReport(handover.vehicle_check_report)
  const outFuel = fuelBucket(activeHandover.pickupFuelPercent)
  const inFuel = fuelBucket(activeHandover.returnFuelPercent)

  const pickupDt = handover.picked_up_at ?? rental.starts_at
  const returnDt = handover.returned_at ?? rental.ends_at
  const dateOut = formatDate(new Date(pickupDt), zone)
  const timeOut = formatTime(new Date(pickupDt), zone)
  const dateIn = handover.returned_at ? formatDate(new Date(returnDt), zone) : ''
  const timeIn = handover.returned_at ? formatTime(new Date(returnDt), zone) : ''
  const agreedReturn = `${formatDate(new Date(rental.ends_at), zone)} ${formatTime(new Date(rental.ends_at), zone)}`
  const signedDateText =
    signedAt && !Number.isNaN(new Date(signedAt).getTime())
      ? formatDate(new Date(signedAt), zone)
      : null

  const kmsDriven = activeHandover.totalDrivenKm
  const excessKmsCount =
    kmsDriven !== null && rental.kms_allowed !== null && rental.kms_allowed !== undefined
      ? Math.max(0, kmsDriven - rental.kms_allowed)
      : null

  const billableDays = rental.billable_days ?? 1
  const hireBucket: 'D' | 'W' | 'M' =
    rental.rate_plan === 'monthly'
      ? 'M'
      : rental.rate_plan === 'weekly'
        ? 'W'
        : rental.rate_plan === 'daily'
          ? 'D'
          : billableDays >= 28
            ? 'M'
            : billableDays >= 7
              ? 'W'
              : 'D'

  const sumKinds = (kinds: ReadonlyArray<string>) =>
    pricing.line_items
      .filter((item) => kinds.includes(item.kind))
      .reduce((acc, item) => acc + item.amount_minor, 0)

  const baseAndDriver = Math.max(
    0,
    sumKinds(['base_rental', 'driver_charge', 'additional_driver']) - (pricing.discount_minor ?? 0),
  )
  const excessKmMinor = sumKinds(['excess_mileage'])
  const deliveryMinor = sumKinds(['delivery'])
  const collectionMinor = sumKinds(['collection'])
  const fuelMinor = sumKinds(['fuel'])
  const cdwInsuranceMinor = sumKinds(['insurance'])
  const damageMinor = sumKinds(['damage'])
  const otherChargesMinor =
    sumKinds(['child_seat', 'cleaning', 'late_return', 'adjustment', 'other']) +
    (pricing.tax_minor ?? 0)

  const depositOrPaidMinor = Math.max(pricing.deposit_minor, pricing.amount_paid_minor ?? 0)
  const refundsMinor = pricing.refunded_minor ?? 0
  const balanceDueMinor =
    pricing.balance_due_minor ?? Math.max(0, pricing.total_minor - (pricing.amount_paid_minor ?? 0))

  const excessTextAmount = cash(terms.accident_excess_minor ?? 150_000)
  const clauses = resolveBilingualClauses(terms.contract_terms, terms.contract_terms_ar)

  const agencyAddress = [
    agency.address_line1,
    agency.address_line2,
    agency.city,
    agency.country_code ? getCountryName(agency.country_code, pdfLocale) : null,
  ]
    .filter((v): v is string => Boolean(v && v.trim()))
    .join(', ')

  const arabicAgencyTitle =
    agency.name_ar?.trim() || (hasArabicScript(agency.name) ? agency.name.trim() : null)

  const renterAddress = [
    renter.address_line1,
    renter.address_line2,
    renter.city,
    renter.region,
    renter.postal_code,
    renter.country_code ? getCountryName(renter.country_code, pdfLocale) : null,
  ]
    .filter((v): v is string => Boolean(v && v.trim()))
    .join(', ')

  const licenceCountryCode = licenceSource?.license_country || identityDoc?.issuing_country

  const vehicleModelText = vehicle.model
  const colourText = vehicle.color ?? '—'
  const remarksText =
    [
      handover.pickup_condition_notes,
      handover.return_condition_notes,
      rental.notes,
      vehicleAssignments && vehicleAssignments.length > 1
        ? `Vehicles: ${vehicleAssignments
            .map(
              (leg) =>
                `#${leg.sequence_no} ${leg.registration_plate} (${leg.odometer_out}-${leg.odometer_in ?? 'Out'})`,
            )
            .join(' -> ')}`
        : null,
    ]
      .filter((v): v is string => Boolean(v && v.trim()))
      .join(' · ') || ' '

  return (
    <Document
      title={`Car Rental Agreement ${snapshot.contract_number}`}
      author={agency.name}
      subject={`${vehicle.make} ${vehicle.model} — ${renter.display_name}`}
      creator="Ztrack"
      producer="Ztrack"
    >
      <Page size="A4" style={styles.page}>
        {/* Masthead */}
        <View style={styles.masthead}>
          <View style={styles.mastheadLeft}>
            <Text style={styles.agencyEnTitle}>{agency.legal_name || agency.name}</Text>
            {agency.commercial_registration_no ? (
              <Text style={styles.mastheadDetailEn}>
                C.R. No.: {agency.commercial_registration_no}
              </Text>
            ) : null}
            {agencyAddress ? <Text style={styles.mastheadDetailEn}>{agencyAddress}</Text> : null}
            {agency.phone ? <Text style={styles.mastheadDetailEn}>{agency.phone}</Text> : null}
            {agency.email || agency.website ? (
              <Text style={styles.mastheadDetailEn}>
                {[agency.email, agency.website].filter(Boolean).join(' · ')}
              </Text>
            ) : null}
          </View>

          <View style={styles.mastheadCenter}>
            {logoUrl ? <Image src={logoUrl} style={styles.logo} /> : null}
            <Text style={styles.agreementHeading}>Car Rental Agreement</Text>
            <Text style={styles.agreementHeadingAr}>عقد تأجير سيارة</Text>
          </View>

          <View style={styles.mastheadRight}>
            {arabicAgencyTitle ? (
              <Text style={styles.agencyArTitle}>{arabicAgencyTitle}</Text>
            ) : null}
            {agency.commercial_registration_no ? (
              <View style={styles.mastheadArCrRow}>
                <Text style={styles.mastheadDetailEn}>{agency.commercial_registration_no}</Text>
                <Text style={styles.mastheadDetailAr}>س.ت:</Text>
              </View>
            ) : null}
            {agency.address_ar ? (
              <Text style={styles.mastheadDetailAr}>{agency.address_ar}</Text>
            ) : null}
            {agency.phone ? <Text style={styles.mastheadDetailEn}>{agency.phone}</Text> : null}
          </View>
        </View>

        <View style={styles.agreementNoRow}>
          <Text style={styles.agreementNoText}>AGREEMENT NO.: {snapshot.contract_number}</Text>
          <Text style={styles.smallText}>v{snapshot.version}</Text>
        </View>

        {/* Main Form Box */}
        <View style={styles.mainGrid}>
          {/* Left Side */}
          <View style={styles.leftCol}>
            <View style={styles.box}>
              <BilingualLabel en="Renter's Name" ar="إسم المستأجر" />
              <BilingualNameValue primary={renter.display_name} arabic={renter.name_ar} />
            </View>

            <View style={styles.box}>
              <BilingualLabel en="User's Name" ar="إسم المستخدم" />
              {primaryDriver ? (
                <BilingualNameValue
                  primary={primaryDriver.display_name}
                  arabic={primaryDriver.name_ar}
                />
              ) : (
                <Text style={styles.valueStrong}>—</Text>
              )}
            </View>

            <View style={styles.splitRow}>
              <View style={styles.halfCellLeft}>
                <BilingualLabel en="Driving Licence No" ar="رقم الرخصة" />
                <Text style={styles.valueStrong}>{licenceSource?.license_number ?? '—'}</Text>
              </View>
              <View style={styles.halfCellRight}>
                <BilingualLabel en="Issued at" ar="صادرة في" />
                <Text style={styles.valueStrong}>
                  {licenceCountryCode ? getCountryName(licenceCountryCode, pdfLocale) : '—'}
                </Text>
              </View>
            </View>

            <View style={styles.splitRow}>
              <View style={styles.halfCellLeft}>
                <BilingualLabel en="Issued on" ar="تاريخ الإصدار" />
                <Text style={styles.valueStrong}>
                  {formatIsoDate(licenceSource?.license_issued_on || identityDoc?.issued_on)}
                </Text>
              </View>
              <View style={styles.halfCellRight}>
                <BilingualLabel en="Valid Upto" ar="تاريخ الإنتهاء" />
                <Text style={styles.valueStrong}>
                  {formatIsoDate(licenceSource?.license_expires_on || identityDoc?.expires_on)}
                </Text>
              </View>
            </View>

            <View style={styles.splitRow}>
              <View style={styles.halfCellLeft}>
                <BilingualLabel en="Nationality" ar="الجنسية" />
                <Text style={styles.valueStrong}>
                  {renter.nationality_country_code
                    ? getCountryName(renter.nationality_country_code, pdfLocale)
                    : '—'}
                </Text>
              </View>
              <View style={styles.halfCellRight}>
                <BilingualLabel en="Date of Birth" ar="تاريخ الميلاد" />
                <Text style={styles.valueStrong}>{formatIsoDate(renter.date_of_birth)}</Text>
              </View>
            </View>

            <View style={styles.box}>
              <BilingualLabel en="ADDRESS" ar="العنوان" />
              <Text style={styles.valueStrong}>{renterAddress || '—'}</Text>
            </View>

            <View style={styles.splitRow}>
              <View style={styles.halfCellLeft}>
                <BilingualLabel en="Mobile" ar="هاتف" />
                <Text style={styles.valueStrong}>{renter.phone ?? '—'}</Text>
              </View>
              <View style={styles.halfCellRight}>
                <BilingualLabel en="E-mail ID" ar="بريد إلكتروني" />
                <Text style={styles.valueStrong}>{renter.email ?? '—'}</Text>
              </View>
            </View>

            <View style={styles.bandHeader}>
              <Text style={styles.bandHeaderText}>ADDITIONAL DRIVER</Text>
              <Text style={styles.bandHeaderArText}>المستخدم الآخر</Text>
            </View>

            <View style={styles.splitRow}>
              <View style={styles.halfCellLeft}>
                <BilingualLabel en="Name" ar="الإسم" />
                {additionalDriver ? (
                  <BilingualNameValue
                    primary={additionalDriver.display_name}
                    arabic={additionalDriver.name_ar}
                    halfWidth
                  />
                ) : (
                  <Text style={styles.valueStrong}> </Text>
                )}
              </View>
              <View style={styles.halfCellRight}>
                <BilingualLabel en="Nationality" ar="الجنسية" />
                <Text style={styles.valueStrong}>
                  {additionalDriver?.nationality_country_code
                    ? getCountryName(additionalDriver.nationality_country_code, pdfLocale)
                    : ' '}
                </Text>
              </View>
            </View>

            <View style={styles.box}>
              <BilingualLabel en="Driving Licence No" ar="رقم الرخصة" />
              <Text style={styles.valueStrong}>{additionalDriver?.license_number ?? ' '}</Text>
            </View>

            {/* Accident excess clause */}
            <View style={styles.excessBox}>
              <Text style={styles.excessAr}>
                أوافق على دفع مبلغ {excessTextAmount} معفى كتكلفة تأمين ذاتية لكل حادث يواجهني أو أي
                مستأجر إضافي أقترحه ويقبله المؤجر كما هو مذكور في هذه الاتفاقية.
              </Text>
              <Text style={styles.excessEn}>
                I agree to pay an accident excess of {excessTextAmount} for each accident
                encountered by me or any additional renter proposed by me and accepted by the
                lessor, as mentioned in this agreement.
              </Text>
            </View>

            {/* Vehicle Check Report OUT / IN */}
            <View style={styles.inspectionWrap}>
              <View style={styles.bilingualLabelRow}>
                <Text style={styles.bandHeaderText}>Vehicle Check Report</Text>
                <Text style={styles.bandHeaderArText}>تقرير تفتيش للمركبة</Text>
              </View>

              <View style={styles.diagramGrid}>
                <View style={styles.diagramBox}>
                  <Text style={styles.diagramBadge}>OUT</Text>
                  <CarCheckDiagramSvg marks={checkReport.out_marks} />
                </View>

                <View style={styles.checklistCenter}>
                  {[0, 1, 2, 3, 4].map((idx) => (
                    <View key={idx} style={styles.tickSquare}>
                      {checkReport.checklist[idx] ? (
                        <Svg width={7} height={7} viewBox="0 0 10 10">
                          <Path
                            d="M 1.8 5.2 L 4.2 7.6 L 8.4 2.4"
                            stroke={INK}
                            strokeWidth={1.6}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            fill="none"
                          />
                        </Svg>
                      ) : null}
                    </View>
                  ))}
                </View>

                <View style={styles.diagramBox}>
                  <Text style={styles.diagramBadge}>IN</Text>
                  <CarCheckDiagramSvg marks={checkReport.in_marks} />
                </View>
              </View>

              <View style={styles.legendBox}>
                <Text style={styles.legendItem}>X = DENT</Text>
                <Text style={styles.legendItem}>— = SCRATCH</Text>
                <Text style={styles.legendItem}>0 = MISSING</Text>
              </View>
            </View>

            <View style={styles.remarksBox}>
              <BilingualLabel en="REMARKS" ar="ملاحظات" />
              <Text style={[styles.valueStrong, { fontFamily: valueFontFamily(remarksText) }]}>
                {remarksText}
              </Text>
            </View>

            <View style={styles.splitRow}>
              <View style={styles.halfCellLeft}>
                <BilingualLabel en="Delivery by" ar="التسليم بمعرفة" />
                <Text style={styles.valueStrong}>{rental.delivered_by ?? ' '}</Text>
              </View>
              <View style={styles.halfCellRight}>
                <BilingualLabel en="Collected by" ar="التي جمعتها" />
                <Text style={styles.valueStrong}>{rental.collected_by ?? ' '}</Text>
              </View>
            </View>

            <View style={styles.signaturesBox}>
              <View style={styles.sigSlot}>
                <View style={styles.sigSpacer} />
                <View style={styles.sigCol}>
                  <Text style={styles.enLabel}>Manager Signature</Text>
                  <Text style={styles.arLabel}>توقيع المدير</Text>
                </View>
              </View>
              <View style={styles.sigSlot}>
                {renterSignatureUrl ? (
                  <View style={styles.sigMediaRow}>
                    <Image src={renterSignatureUrl} style={styles.sigImage} />
                  </View>
                ) : (
                  <View style={styles.sigSpacer} />
                )}
                <View style={styles.sigCol}>
                  <Text style={styles.enLabel}>Sig. Of Renter</Text>
                  <Text style={styles.arLabel}>توقيع المستأجر</Text>
                </View>
              </View>
            </View>
          </View>

          {/* Right Side */}
          <View style={styles.rightCol}>
            <View style={styles.splitRow}>
              <View style={styles.halfCellLeft}>
                <BilingualLabel en="Checked out LOC" ar="موقع الخروج" />
                <Text style={styles.valueStrong}>{rental.pickup_location ?? '—'}</Text>
              </View>
              <View style={styles.halfCellRight}>
                <BilingualLabel en="Checked In LOC" ar="موقع إرجاع السيارة" />
                <Text style={styles.valueStrong}>{rental.return_location ?? '—'}</Text>
              </View>
            </View>

            <View style={styles.box}>
              <BilingualLabel en="Agreed Return Date & Time" ar="تاريخ ووقت الإرجاع المتفق عليه" />
              <Text style={styles.valueStrong}>{agreedReturn}</Text>
            </View>

            <View style={styles.bandHeader}>
              <Text style={styles.bandHeaderText}>VEHICLE DETAILS</Text>
              <Text style={styles.bandHeaderArText}>تفاصيل المركبة</Text>
            </View>

            <View style={styles.table3Row}>
              <View style={styles.table3Cell}>
                <BilingualLabel en="Make" ar="نوع" />
                <Text style={[styles.valueStrong, { fontFamily: valueFontFamily(vehicle.make) }]}>
                  {vehicle.make}
                </Text>
              </View>
              <View style={styles.table3Cell}>
                <BilingualLabel en="Model" ar="الطراز" />
                <Text
                  style={[styles.valueStrong, { fontFamily: valueFontFamily(vehicleModelText) }]}
                >
                  {vehicleModelText}
                </Text>
              </View>
              <View style={styles.table3CellLast}>
                <BilingualLabel en="Kms Out" ar="كم عند الخروج" />
                <Text style={styles.valueStrong}>
                  {activeHandover.pickupOdometer !== null
                    ? String(activeHandover.pickupOdometer)
                    : ' '}
                </Text>
              </View>
            </View>

            <View style={styles.table3Row}>
              <View style={styles.table3Cell}>
                <BilingualLabel en="Reg No" ar="رقم التسجيل" />
                <Text
                  style={[
                    styles.valueStrong,
                    { fontFamily: valueFontFamily(vehicle.registration_plate) },
                  ]}
                >
                  {vehicle.registration_plate}
                </Text>
              </View>
              <View style={styles.table3Cell}>
                <BilingualLabel en="Colour" ar="اللون" />
                <Text style={[styles.valueStrong, { fontFamily: valueFontFamily(colourText) }]}>
                  {colourText}
                </Text>
              </View>
              <View style={styles.table3CellLast}>
                <BilingualLabel en="Kms In" ar="كم عند الدخول" />
                <Text style={styles.valueStrong}>
                  {handover.return_odometer !== null ? String(handover.return_odometer) : ' '}
                </Text>
              </View>
            </View>

            <View style={styles.table3Row}>
              <View style={styles.table3Cell}>
                <BilingualLabel en="Date out" ar="تاريخ الخروج" />
                <Text style={styles.valueStrong}>{dateOut}</Text>
              </View>
              <View style={styles.table3Cell}>
                <BilingualLabel en="Time out" ar="وقت الخروج" />
                <Text style={styles.valueStrong}>{timeOut}</Text>
              </View>
              <View style={styles.table3CellLast}>
                <BilingualLabel en="Kms Allowed" ar="كم للمسموح" />
                <Text style={styles.valueStrong}>
                  {rental.kms_allowed !== null && rental.kms_allowed !== undefined
                    ? String(rental.kms_allowed)
                    : ' '}
                </Text>
              </View>
            </View>

            <View style={styles.table3Row}>
              <View style={styles.table3Cell}>
                <BilingualLabel en="Date in" ar="تاريخ الدخول" />
                <Text style={styles.valueStrong}>{dateIn || ' '}</Text>
              </View>
              <View style={styles.table3Cell}>
                <BilingualLabel en="Time in" ar="وقت الدخول" />
                <Text style={styles.valueStrong}>{timeIn || ' '}</Text>
              </View>
              <View style={styles.table3CellLast}>
                <BilingualLabel en="Kms Driven" ar="كم الفعلي" />
                <Text style={styles.valueStrong}>
                  {kmsDriven !== null ? String(kmsDriven) : ' '}
                </Text>
              </View>
            </View>

            <View style={styles.fuelNoteRow}>
              <Text style={[styles.smallText, { fontSize: 7.0, flexShrink: 1 }]}>
                Rates do not include fuel. Return fuel level as received.
              </Text>
              <Text style={[styles.smallArText, { fontSize: 7.5 }]}>أجرة لا تشمل قيمة الوقود</Text>
            </View>

            {(['Out', 'In'] as const).map((phase) => {
              const activeFuel = phase === 'Out' ? outFuel : inFuel
              return (
                <View key={phase} style={styles.fuelRow}>
                  <Text style={styles.fuelTitle}>Fuel {phase}</Text>
                  {(['E', '1/4', '1/2', 'F'] as const).map((mark) => (
                    <View
                      key={mark}
                      style={[
                        styles.fuelQuarter,
                        activeFuel === mark ? styles.fuelQuarterActive : {},
                      ]}
                    >
                      <Text>{mark}</Text>
                    </View>
                  ))}
                  <View style={styles.excessKmsCell}>
                    <Text style={styles.enLabel}>{phase === 'Out' ? 'Excess Kms' : ' '}</Text>
                    <Text style={styles.arLabel}>{phase === 'Out' ? 'كم زائد' : ' '}</Text>
                    {phase === 'In' && excessKmsCount !== null ? (
                      <Text style={styles.valueStrong}>{String(excessKmsCount)}</Text>
                    ) : null}
                  </View>
                </View>
              )
            })}

            {/* Hire type & Charges */}
            <View style={styles.chargeRow}>
              <View style={styles.chargeDesc}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                  <Text style={styles.chargeDescTitle}>Type of Hire</Text>
                  <Text style={styles.chargeDescAr}>/ نوع الإيجار</Text>
                </View>
                <View style={{ flexDirection: 'row' }}>
                  {(['D', 'W', 'M'] as const).map((tier) => (
                    <Text
                      key={tier}
                      style={[
                        styles.hireTypeBadge,
                        hireBucket === tier ? styles.hireTypeActive : {},
                      ]}
                    >
                      {tier}
                    </Text>
                  ))}
                </View>
              </View>
              <Text style={[styles.chargeAmt, styles.valueStrong]}>
                AMOUNT IN {pricing.currency}
              </Text>
            </View>

            <ChargeLine
              en="Rental Charge (Min 24 Hrs)"
              ar="أجرة التأجير"
              amount={cash(baseAndDriver)}
            />
            <ChargeLine
              en="Excess Kms Charges"
              ar="قيمة كم زائد"
              amount={excessKmMinor > 0 ? cash(excessKmMinor) : ' '}
            />
            <ChargeLine
              en="Delivery charges"
              ar="أجرة تسليم المركبة"
              amount={deliveryMinor > 0 ? cash(deliveryMinor) : ' '}
            />
            <ChargeLine
              en="Collection charges"
              ar="أجرة إستلام"
              amount={collectionMinor > 0 ? cash(collectionMinor) : ' '}
            />
            <ChargeLine
              en="Fuel Charges"
              ar="أجرة البترول"
              amount={fuelMinor > 0 ? cash(fuelMinor) : ' '}
            />
            <ChargeLine
              en={`CDW Charges · ${rental.cdw_accepted === true ? 'Agreed' : rental.cdw_accepted === false ? 'Declined' : 'Agreed / Declined'}`}
              ar="قيمة تأمين شامل"
              amount={cdwInsuranceMinor > 0 ? cash(cdwInsuranceMinor) : ' '}
            />
            <ChargeLine
              en={`PAI Charges · ${rental.pai_accepted === true ? 'Agreed' : rental.pai_accepted === false ? 'Declined' : 'Agreed / Declined'}`}
              ar="قيمة تأمين شخصي"
              amount=" "
            />
            <ChargeLine
              en="Vehicle Damage/Accident"
              ar="مساهمة الحادث / أضرار"
              amount={damageMinor > 0 ? cash(damageMinor) : ' '}
            />
            <ChargeLine
              en={pricing.tax_minor > 0 ? `Other Charges & Tax` : 'Other Charges'}
              ar="مصروفات أخرى"
              amount={otherChargesMinor > 0 ? cash(otherChargesMinor) : ' '}
            />
            <ChargeLine en="TOTAL" ar="المجموع" amount={cash(pricing.total_minor)} strong />
            <ChargeLine
              en="Deposit / Paid"
              ar="مقدماً"
              amount={depositOrPaidMinor > 0 ? cash(depositOrPaidMinor) : ' '}
            />
            <ChargeLine
              en="Refunds"
              ar="إعادة"
              amount={refundsMinor > 0 ? cash(refundsMinor) : ' '}
            />
            <ChargeLine
              en="TOTAL AMOUNT DUE"
              ar="مجموع المبلغ المطلوب"
              amount={cash(balanceDueMinor)}
              strong
            />

            {/* Payment & Documents Deposited */}
            <View style={styles.splitRow}>
              <View style={styles.halfCellLeft}>
                <BilingualLabel en="PAYMENT BY" ar="نوعية الدفع" />
                <Text style={styles.valueStrong}>
                  {pricing.last_payment_method
                    ? pricing.last_payment_method.toUpperCase()
                    : 'Cash / Card'}
                </Text>
              </View>
              <View style={styles.halfCellRight}>
                <BilingualLabel en="Receipt / Memo No" ar="رقم الفاتورة" />
                <Text style={styles.valueStrong}>
                  {pricing.last_payment_receipt_number || pricing.last_payment_reference || ' '}
                </Text>
              </View>
            </View>

            <View style={styles.splitRow}>
              <View style={styles.halfCellLeft}>
                <BilingualLabel en="Docs (PP/ID/L.Card)" ar="إيداع المستندات" />
                <Text style={styles.valueStrong}>{rental.documents_deposited ?? ' '}</Text>
              </View>
              <View style={styles.halfCellRight}>
                <BilingualLabel en="Expiry Date" ar="تاريخ الإنتهاء" />
                <Text style={styles.valueStrong}>
                  {formatIsoDate(rental.documents_deposited_expiry, ' ')}
                </Text>
              </View>
            </View>

            <View style={styles.declBox}>
              <Text style={styles.declAr}>
                ١. أقر بالسماح للشركة بتحصيل أي مستحقات متخلفة عن هذا العقد.
              </Text>
              <Text style={styles.declEn}>
                1. I authorize {agency.name} to charge any outstanding dues under this agreement.
              </Text>
              <Text style={styles.declAr}>
                ٢. أوافق على تحمل كامل المسؤولية القانونية حتى بعد انتهاء تاريخ الإرجاع المتفق عليه.
              </Text>
              <Text style={styles.declEn}>
                2. I agree to bear all legal responsibilities even if the vehicle is not returned on
                the agreed date.
              </Text>
              <Text style={styles.declAr}>
                ٣. تم الاتفاق على الشروط والأحكام المدونة في صفحتي العقد الأمامية والخلفية.
              </Text>
              <Text style={styles.declEn}>
                3. I/We have read and agree to the terms and conditions on both sides of this
                agreement and certify that all details given are true and correct.
              </Text>
              <View style={[styles.bilingualLabelRow, { marginTop: 3 }]}>
                <Text style={styles.valueStrong}>REF: {snapshot.contract_number}</Text>
                <View style={styles.termsFooterPair}>
                  <Text style={styles.enLabel}>Signature</Text>
                  <Text style={styles.arLabel}>توقيع</Text>
                </View>
                <View style={styles.termsFooterPair}>
                  <Text style={styles.enLabel}>Date</Text>
                  <Text style={styles.arLabel}>التاريخ</Text>
                </View>
              </View>
            </View>
          </View>
        </View>
      </Page>

      {/* Page 2: Bilingual 16 Terms & Conditions */}
      <Page size="A4" style={styles.termsPage}>
        <View style={styles.termsHeader}>
          <Text style={styles.termsHeaderTitle}>Terms &amp; Conditions</Text>
          <Text style={styles.smallText}>
            {agency.name} · {snapshot.contract_number}
          </Text>
          <Text style={styles.termsHeaderTitleAr}>الشروط والأحكام</Text>
        </View>

        {clauses.map((clause) => (
          <View key={clause.number} style={styles.clauseRow} wrap={false}>
            <Text style={styles.clauseEn}>
              {clause.number}. {clause.en}
            </Text>
            <Text style={styles.clauseAr}>{clause.ar}</Text>
          </View>
        ))}

        <View style={styles.clauseRow}>
          <Text style={[styles.clauseEn, { fontFamily: PDF_MIXED_BOLD_FONT as unknown as string }]}>
            I hereby confirm that I have read and agreed to the above-mentioned terms and
            conditions.
          </Text>
          <Text
            style={[styles.clauseAr, { fontFamily: PDF_ARABIC_BOLD_FONT as unknown as string }]}
          >
            أنا بموجب هذا أؤكد أنني قد قرأت ووافقت على الشروط والأحكام المذكورة أعلاه.
          </Text>
        </View>

        <View style={styles.termsFooterSig} fixed>
          {renterSignatureUrl ? (
            <View style={styles.termsSigSlot}>
              <View style={styles.termsSigMediaRow}>
                <Image src={renterSignatureUrl} style={styles.termsSigImage} />
              </View>
              <View style={styles.termsSigLine}>
                <Text style={styles.smallText}>Signature</Text>
                <Text style={styles.smallArText}>توقيع</Text>
              </View>
            </View>
          ) : (
            <View style={styles.termsFooterPair}>
              <Text style={styles.smallText}>Signature ________________________</Text>
              <Text style={styles.smallArText}>توقيع</Text>
            </View>
          )}
          {signedDateText ? (
            <View style={styles.termsDateSlot}>
              <Text style={styles.termsDateValue}>{signedDateText}</Text>
              <View style={styles.termsSigLine}>
                <Text style={styles.smallText}>Date</Text>
                <Text style={styles.smallArText}>تاريخ</Text>
              </View>
            </View>
          ) : (
            <View style={styles.termsFooterPair}>
              <Text style={styles.smallText}>Date ________________________</Text>
              <Text style={styles.smallArText}>تاريخ</Text>
            </View>
          )}
        </View>
      </Page>
    </Document>
  )
}

function resolveLeftRightNames(
  primary: string | null | undefined,
  arabic: string | null | undefined,
): { left: string | null; right: string | null } {
  const enTrimmed = (primary ?? '').trim()
  const arTrimmed = (arabic ?? '').trim()
  if (!enTrimmed && !arTrimmed) return { left: null, right: null }
  if (enTrimmed && arTrimmed) {
    if (enTrimmed === arTrimmed) {
      return hasArabicScript(enTrimmed)
        ? { left: null, right: arTrimmed }
        : { left: enTrimmed, right: null }
    }
    if (hasArabicScript(enTrimmed) && !hasArabicScript(arTrimmed)) {
      return { left: arTrimmed, right: enTrimmed }
    }
    return { left: enTrimmed, right: arTrimmed }
  }
  if (arTrimmed) return { left: null, right: arTrimmed }
  return hasArabicScript(enTrimmed)
    ? { left: null, right: enTrimmed }
    : { left: enTrimmed, right: null }
}

function BilingualNameValue({
  primary,
  arabic,
  halfWidth = false,
}: {
  primary: string | null | undefined
  arabic: string | null | undefined
  halfWidth?: boolean
}) {
  const { left, right } = resolveLeftRightNames(primary, arabic)
  const needsLineBreak = Boolean(
    left &&
    right &&
    (halfWidth
      ? left.length + right.length > 14
      : left.length + right.length > 28 || left.length > 18 || right.length > 18),
  )

  if (needsLineBreak) {
    return (
      <View style={styles.bilingualNameStack}>
        <Text style={styles.nameValueLeftStacked}>{left}</Text>
        <Text style={styles.nameValueRightStacked}>{right}</Text>
      </View>
    )
  }

  return (
    <View style={styles.bilingualNameRow}>
      <Text style={styles.nameValueLeft}>{left ?? (right ? '' : '—')}</Text>
      {right ? <Text style={styles.nameValueRight}>{right}</Text> : null}
    </View>
  )
}

function ChargeLine({
  en,
  ar,
  amount,
  strong = false,
}: {
  en: string
  ar: string
  amount: string
  strong?: boolean
}) {
  return (
    <View style={styles.chargeRow}>
      <View style={styles.chargeDesc}>
        <Text style={[styles.chargeDescTitle, strong ? styles.valueStrong : {}]}>{en}</Text>
        <Text style={styles.chargeDescAr}>{ar}</Text>
      </View>
      <Text style={[styles.chargeAmt, styles.valueStrong]}>{amount}</Text>
    </View>
  )
}
