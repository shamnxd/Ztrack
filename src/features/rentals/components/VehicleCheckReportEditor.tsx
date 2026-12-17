import { Circle, Copy, Eraser, Minus, RotateCcw, Undo2, X } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { cn } from '@/lib/utils/cn'

import {
  applyPointVehicleCheckMark,
  applyZoneVehicleCheckMark,
  CAR_DIAGRAM_HEIGHT,
  CAR_DIAGRAM_WIDTH,
  createPointVehicleCheckMark,
  findZoneForVehicleCheckPoint,
  getVehicleCheckMarkAnchor,
  getVehicleCheckPointSide,
  type VehicleCheckMark,
  type VehicleCheckMarkKind,
  type VehicleCheckPoint,
  type VehicleCheckReport,
  type VehicleCheckZoneId,
  vehicleCheckPointsToSvgPath,
} from '../vehicle-check-report'

export type VehicleCheckTool = VehicleCheckMarkKind | 'clear'

export type VehicleCheckEditorMode = 'full' | 'pickup' | 'return' | 'readonly'

export interface VehicleCheckReportEditorProps {
  readonly value: VehicleCheckReport
  readonly onChange?: (next: VehicleCheckReport) => void
  readonly mode?: VehicleCheckEditorMode
  readonly disabled?: boolean
}

const OUTLINE_STROKE = '#4B5563'
const MARK_STROKE = '#DC2626'

type ZoneHitGeometry =
  | {
      readonly shape: 'rect'
      readonly x: number
      readonly y: number
      readonly width: number
      readonly height: number
      readonly rx?: number
    }
  | { readonly shape: 'polygon'; readonly points: string }
  | { readonly shape: 'circle'; readonly cx: number; readonly cy: number; readonly r: number }

interface ZoneDefinition {
  readonly id: VehicleCheckZoneId
  readonly labelKey: string
  readonly geometry: ZoneHitGeometry
}

// Accessible keyboard targets aligned with the car panels (strictly transparent — no area shading).
const ZONE_HOTSPOTS: readonly ZoneDefinition[] = [
  {
    id: 'front_bumper',
    labelKey: 'zoneFrontBumper',
    geometry: { shape: 'rect', x: 20, y: 13, width: 60, height: 11, rx: 6 },
  },
  {
    id: 'hood',
    labelKey: 'zoneHood',
    geometry: { shape: 'polygon', points: '24,24 76,24 70,44 30,44' },
  },
  {
    id: 'windshield',
    labelKey: 'zoneWindshield',
    geometry: { shape: 'rect', x: 30, y: 44, width: 40, height: 12 },
  },
  {
    id: 'roof',
    labelKey: 'zoneRoof',
    geometry: { shape: 'rect', x: 30, y: 56, width: 40, height: 24 },
  },
  {
    id: 'rear_glass',
    labelKey: 'zoneRearGlass',
    geometry: { shape: 'rect', x: 30, y: 80, width: 40, height: 12 },
  },
  {
    id: 'trunk',
    labelKey: 'zoneTrunk',
    geometry: { shape: 'polygon', points: '30,92 70,92 76,112 24,112' },
  },
  {
    id: 'rear_bumper',
    labelKey: 'zoneRearBumper',
    geometry: { shape: 'rect', x: 20, y: 112, width: 60, height: 11, rx: 6 },
  },
  {
    id: 'left_front',
    labelKey: 'zoneLeftFront',
    geometry: { shape: 'rect', x: 18, y: 38, width: 12, height: 30 },
  },
  {
    id: 'left_rear',
    labelKey: 'zoneLeftRear',
    geometry: { shape: 'rect', x: 18, y: 68, width: 12, height: 30 },
  },
  {
    id: 'right_front',
    labelKey: 'zoneRightFront',
    geometry: { shape: 'rect', x: 70, y: 38, width: 12, height: 30 },
  },
  {
    id: 'right_rear',
    labelKey: 'zoneRightRear',
    geometry: { shape: 'rect', x: 70, y: 68, width: 12, height: 30 },
  },
  {
    id: 'left_mirror',
    labelKey: 'zoneLeftMirror',
    geometry: { shape: 'rect', x: 11, y: 41, width: 9, height: 14, rx: 3 },
  },
  {
    id: 'right_mirror',
    labelKey: 'zoneRightMirror',
    geometry: { shape: 'rect', x: 80, y: 41, width: 9, height: 14, rx: 3 },
  },
  {
    id: 'wheel_fl',
    labelKey: 'zoneWheelFrontLeft',
    geometry: { shape: 'circle', cx: 20, cy: 32, r: 6.5 },
  },
  {
    id: 'wheel_fr',
    labelKey: 'zoneWheelFrontRight',
    geometry: { shape: 'circle', cx: 80, cy: 32, r: 6.5 },
  },
  {
    id: 'wheel_rl',
    labelKey: 'zoneWheelRearLeft',
    geometry: { shape: 'circle', cx: 20, cy: 104, r: 6.5 },
  },
  {
    id: 'wheel_rr',
    labelKey: 'zoneWheelRearRight',
    geometry: { shape: 'circle', cx: 80, cy: 104, r: 6.5 },
  },
]

const ZONE_LABEL_KEYS = new Map<VehicleCheckZoneId, string>(
  ZONE_HOTSPOTS.map((zone) => [zone.id, zone.labelKey]),
)

function renderSingleMark(mark: VehicleCheckMark, key: string, opacity = 1) {
  if (mark.kind === 'dent') {
    return (
      <g
        key={key}
        stroke={MARK_STROKE}
        strokeWidth={2}
        strokeLinecap="round"
        opacity={opacity}
        className="pointer-events-none"
      >
        <line x1={mark.x - 3.6} y1={mark.y - 3.6} x2={mark.x + 3.6} y2={mark.y + 3.6} />
        <line x1={mark.x + 3.6} y1={mark.y - 3.6} x2={mark.x - 3.6} y2={mark.y + 3.6} />
      </g>
    )
  }
  if (mark.kind === 'missing') {
    return (
      <circle
        key={key}
        cx={mark.x}
        cy={mark.y}
        r={4}
        stroke={MARK_STROKE}
        strokeWidth={1.9}
        fill="none"
        opacity={opacity}
        className="pointer-events-none"
      />
    )
  }
  if (mark.kind === 'scratch') {
    return (
      <path
        key={key}
        d={vehicleCheckPointsToSvgPath(mark.points)}
        stroke={MARK_STROKE}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
        opacity={opacity}
        className="pointer-events-none"
      />
    )
  }
  return null
}

function CarOutlineBase() {
  return (
    <g className="pointer-events-none">
      <rect
        x={20}
        y={14}
        width={60}
        height={108}
        rx={12}
        stroke={OUTLINE_STROKE}
        strokeWidth={1.3}
        fill="#FFFFFF"
      />
      <line x1={24} y1={24} x2={76} y2={24} stroke={OUTLINE_STROKE} strokeWidth={1} />
      <line x1={24} y1={112} x2={76} y2={112} stroke={OUTLINE_STROKE} strokeWidth={1} />
      <path
        d="M 24 24 L 30 44 L 70 44 L 76 24"
        stroke={OUTLINE_STROKE}
        strokeWidth={0.9}
        fill="none"
      />
      <path
        d="M 24 112 L 30 92 L 70 92 L 76 112"
        stroke={OUTLINE_STROKE}
        strokeWidth={0.9}
        fill="none"
      />
      <rect
        x={30}
        y={44}
        width={40}
        height={12}
        stroke={OUTLINE_STROKE}
        strokeWidth={0.9}
        fill="#F3F4F6"
      />
      <rect
        x={30}
        y={80}
        width={40}
        height={12}
        stroke={OUTLINE_STROKE}
        strokeWidth={0.9}
        fill="#F3F4F6"
      />
      <rect
        x={30}
        y={56}
        width={40}
        height={24}
        stroke={OUTLINE_STROKE}
        strokeWidth={0.9}
        fill="none"
      />
      <line x1={20} y1={68} x2={30} y2={68} stroke={OUTLINE_STROKE} strokeWidth={0.9} />
      <line x1={70} y1={68} x2={80} y2={68} stroke={OUTLINE_STROKE} strokeWidth={0.9} />
      <rect
        x={14}
        y={44}
        width={6}
        height={8}
        rx={1.5}
        stroke={OUTLINE_STROKE}
        strokeWidth={0.9}
        fill="#FFFFFF"
      />
      <rect
        x={80}
        y={44}
        width={6}
        height={8}
        rx={1.5}
        stroke={OUTLINE_STROKE}
        strokeWidth={0.9}
        fill="#FFFFFF"
      />
      <circle cx={20} cy={32} r={4.2} stroke={OUTLINE_STROKE} strokeWidth={0.9} fill="#FFFFFF" />
      <circle cx={80} cy={32} r={4.2} stroke={OUTLINE_STROKE} strokeWidth={0.9} fill="#FFFFFF" />
      <circle cx={20} cy={104} r={4.2} stroke={OUTLINE_STROKE} strokeWidth={0.9} fill="#FFFFFF" />
      <circle cx={80} cy={104} r={4.2} stroke={OUTLINE_STROKE} strokeWidth={0.9} fill="#FFFFFF" />
    </g>
  )
}

function ZoneHotspotElement({
  zone,
  label,
  onKeyboardSelect,
}: {
  zone: ZoneDefinition
  label: string
  onKeyboardSelect: () => void
}) {
  const commonProps = {
    role: 'button' as const,
    tabIndex: 0,
    'data-zone-id': zone.id,
    'aria-label': label,
    className: 'fill-transparent focus:outline-none touch-manipulation',
    onKeyDown: (event: React.KeyboardEvent<SVGElement>) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        onKeyboardSelect()
      }
    },
  }

  if (zone.geometry.shape === 'rect') {
    return (
      <rect
        {...commonProps}
        x={zone.geometry.x}
        y={zone.geometry.y}
        width={zone.geometry.width}
        height={zone.geometry.height}
        rx={zone.geometry.rx}
      >
        <title>{label}</title>
      </rect>
    )
  }
  if (zone.geometry.shape === 'polygon') {
    return (
      <polygon {...commonProps} points={zone.geometry.points}>
        <title>{label}</title>
      </polygon>
    )
  }
  return (
    <circle {...commonProps} cx={zone.geometry.cx} cy={zone.geometry.cy} r={zone.geometry.r}>
      <title>{label}</title>
    </circle>
  )
}

function markKindSymbol(kind: VehicleCheckMarkKind): string {
  if (kind === 'dent') return 'X'
  if (kind === 'missing') return '0'
  return '—'
}

function svgPointFromPointerEvent(
  svg: SVGSVGElement,
  clientX: number,
  clientY: number,
): VehicleCheckPoint | null {
  const rect = svg.getBoundingClientRect()
  if (!rect || rect.width <= 0 || rect.height <= 0) return null
  const rawX = ((clientX - rect.left) / rect.width) * CAR_DIAGRAM_WIDTH
  const rawY = ((clientY - rect.top) / rect.height) * CAR_DIAGRAM_HEIGHT
  if (!Number.isFinite(rawX) || !Number.isFinite(rawY)) return null
  return {
    x: Math.round(Math.min(CAR_DIAGRAM_WIDTH, Math.max(0, rawX)) * 10) / 10,
    y: Math.round(Math.min(CAR_DIAGRAM_HEIGHT, Math.max(0, rawY)) * 10) / 10,
  }
}

function CarInspectionCard({
  badge,
  subtitle,
  ariaLabel,
  marks,
  tool,
  interactive,
  compact = false,
  onChangeMarks,
}: {
  badge: 'OUT' | 'IN'
  subtitle: string
  ariaLabel: string
  marks: ReadonlyArray<VehicleCheckMark>
  tool: VehicleCheckTool
  interactive: boolean
  compact?: boolean
  onChangeMarks?: (next: ReadonlyArray<VehicleCheckMark>) => void
}) {
  const { t } = useAppTranslation()
  const [hoverPoint, setHoverPoint] = useState<VehicleCheckPoint | null>(null)

  const describePointLocation = (point: VehicleCheckPoint): string => {
    const zoneId = findZoneForVehicleCheckPoint(point)
    if (!zoneId) return t('workspace.extra.rentalOps.customMarkLabel')
    const key = ZONE_LABEL_KEYS.get(zoneId)
    const baseLabel = key ? t(`workspace.extra.rentalOps.${key}`) : zoneId
    const side = getVehicleCheckPointSide(zoneId, point)
    if (!side) return baseLabel
    const sideLabel =
      side === 'left'
        ? t('workspace.extra.rentalOps.zoneSideLeft')
        : t('workspace.extra.rentalOps.zoneSideRight')
    return `${baseLabel} (${sideLabel})`
  }

  const kindLabel = (kind: VehicleCheckMarkKind) => {
    if (kind === 'dent') return t('workspace.extra.rentalOps.markDent')
    if (kind === 'missing') return t('workspace.extra.rentalOps.markMissing')
    return t('workspace.extra.rentalOps.markScratch')
  }

  const handleSvgClick = (event: React.MouseEvent<SVGSVGElement>) => {
    if (!interactive || !onChangeMarks) return
    const point = svgPointFromPointerEvent(event.currentTarget, event.clientX, event.clientY)
    if (point) {
      onChangeMarks(applyPointVehicleCheckMark(marks, point, tool))
      return
    }
    const targetZoneAttr =
      event.target instanceof Element
        ? event.target.closest('[data-zone-id]')?.getAttribute('data-zone-id')
        : null
    if (targetZoneAttr) {
      onChangeMarks(applyZoneVehicleCheckMark(marks, targetZoneAttr as VehicleCheckZoneId, tool))
    }
  }

  const hoverLabel = hoverPoint ? describePointLocation(hoverPoint) : null
  const previewMark =
    interactive && hoverPoint && tool !== 'clear'
      ? createPointVehicleCheckMark(hoverPoint, tool)
      : null

  return (
    <div className="border-line bg-surface flex flex-col gap-3 rounded-lg border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className={cn(
              'rounded border px-2 py-0.5 text-[0.6875rem] font-bold tracking-wider uppercase',
              badge === 'OUT'
                ? 'border-line-strong bg-surface-muted text-ink'
                : 'border-brand-300 bg-brand-50 text-brand-700',
            )}
          >
            {badge}
          </span>
          <span className="text-ink-subtle text-xs font-medium">{subtitle}</span>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {interactive && onChangeMarks ? (
            <>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs"
                disabled={marks.length === 0}
                aria-label={`${t('workspace.extra.rentalOps.undoMark')} ${badge}`}
                leadingIcon={<Undo2 className="size-3" aria-hidden="true" />}
                onClick={() => onChangeMarks(marks.slice(0, -1))}
              >
                {t('workspace.extra.rentalOps.undoMark')}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs"
                disabled={marks.length === 0}
                aria-label={`${t('workspace.extra.rentalOps.clearMarks')} ${badge}`}
                leadingIcon={<RotateCcw className="size-3" aria-hidden="true" />}
                onClick={() => onChangeMarks([])}
              >
                {t('workspace.extra.rentalOps.clearMarks')}
              </Button>
            </>
          ) : null}
        </div>
      </div>

      <div className="flex flex-col items-center gap-1.5">
        <span className="text-ink-subtle text-[0.625rem] font-semibold tracking-widest uppercase">
          {t('workspace.extra.rentalOps.vehicleFrontLabel')}
        </span>

        <div className="relative flex items-center justify-center">
          <svg
            viewBox={`0 0 ${CAR_DIAGRAM_WIDTH} ${CAR_DIAGRAM_HEIGHT}`}
            role="img"
            aria-label={ariaLabel}
            onClick={handleSvgClick}
            onMouseMove={(event) => {
              if (!interactive) return
              setHoverPoint(
                svgPointFromPointerEvent(event.currentTarget, event.clientX, event.clientY),
              )
            }}
            onMouseLeave={() => setHoverPoint(null)}
            className={cn(
              'shrink-0 select-none touch-manipulation',
              interactive ? (tool === 'clear' ? 'cursor-pointer' : 'cursor-crosshair') : '',
              compact ? 'h-40 w-28 sm:h-44 sm:w-32' : 'h-60 w-44 sm:h-64 sm:w-48',
            )}
          >
            <CarOutlineBase />
            {interactive && onChangeMarks
              ? ZONE_HOTSPOTS.map((zone) => {
                  const key = ZONE_LABEL_KEYS.get(zone.id)
                  const label = key ? t(`workspace.extra.rentalOps.${key}`) : zone.id
                  return (
                    <ZoneHotspotElement
                      key={zone.id}
                      zone={zone}
                      label={label}
                      onKeyboardSelect={() =>
                        onChangeMarks(applyZoneVehicleCheckMark(marks, zone.id, tool))
                      }
                    />
                  )
                })
              : null}
            {previewMark ? renderSingleMark(previewMark, 'preview-mark', 0.45) : null}
            {marks.map((mark, index) => renderSingleMark(mark, `mark-${index}`))}
          </svg>
        </div>

        <span className="text-ink-subtle text-[0.625rem] font-semibold tracking-widest uppercase">
          {t('workspace.extra.rentalOps.vehicleRearLabel')}
        </span>

        {interactive ? (
          <p className="text-ink-muted min-h-[1rem] text-center text-[0.75rem]">
            {hoverLabel
              ? tool === 'clear'
                ? `${t('workspace.extra.rentalOps.clearZoneAction')}: ${hoverLabel}`
                : `${kindLabel(tool)}: ${hoverLabel}`
              : tool === 'clear'
                ? t('workspace.extra.rentalOps.clearZoneAction')
                : t('workspace.extra.rentalOps.tapZonePrompt')}
          </p>
        ) : null}
      </div>

      <div className="border-line border-t pt-2.5">
        {marks.length === 0 ? (
          <p className="text-ink-subtle text-center text-xs">
            {t('workspace.extra.rentalOps.noVehicleMarks')}
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {marks.map((mark, idx) => {
              const label = describePointLocation(getVehicleCheckMarkAnchor(mark))
              return (
                <span
                  key={`${mark.kind}-${idx}`}
                  className="border-line bg-surface-muted text-ink inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[0.75rem] font-medium"
                >
                  <span className="font-bold text-rose-600">{markKindSymbol(mark.kind)}</span>
                  <span>{label}</span>
                  {interactive && onChangeMarks ? (
                    <button
                      type="button"
                      aria-label={`${t('workspace.extra.rentalOps.removeMarkAria')} ${label}`}
                      onClick={() => onChangeMarks(marks.filter((_, i) => i !== idx))}
                      className="text-ink-subtle hover:text-ink ms-0.5 rounded-full p-0.5 transition-colors"
                    >
                      <X className="size-3" aria-hidden="true" />
                    </button>
                  ) : null}
                </span>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}

export function VehicleCheckReportEditor({
  value,
  onChange,
  mode = 'full',
  disabled = false,
}: VehicleCheckReportEditorProps) {
  const { t } = useAppTranslation()
  const [tool, setTool] = useState<VehicleCheckTool>('scratch')
  const [activeTab, setActiveTab] = useState<'out' | 'in'>(mode === 'return' ? 'in' : 'out')

  const isReadonly = disabled || mode === 'readonly' || !onChange

  const outReferenceBar =
    !isReadonly && (mode === 'return' || (mode === 'full' && activeTab === 'in')) ? (
      <div className="border-line bg-surface-muted flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="border-line-strong bg-surface text-ink rounded border px-1.5 py-0.5 text-[0.625rem] font-bold tracking-wider uppercase">
            OUT
          </span>
          {value.out_marks.length === 0 ? (
            <span className="text-ink-subtle">
              {t('workspace.extra.rentalOps.outCleanSummary')}
            </span>
          ) : (
            <span className="text-ink font-medium">
              {t('workspace.extra.rentalOps.outMarksCountSummary', {
                count: value.out_marks.length,
              })}
            </span>
          )}
        </div>
        {value.out_marks.length > 0 ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="h-7 px-2 text-xs"
            leadingIcon={<Copy className="size-3" aria-hidden="true" />}
            onClick={() => onChange?.({ ...value, in_marks: [...value.out_marks] })}
          >
            {t('workspace.extra.rentalOps.copyOutToIn')}
          </Button>
        ) : null}
      </div>
    ) : null

  const toolbar = !isReadonly ? (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label={t('workspace.extra.rentalOps.markToolGroupAria')}
        >
          <Button
            type="button"
            size="sm"
            variant={tool === 'scratch' ? 'primary' : 'secondary'}
            leadingIcon={<Minus className="size-3.5" aria-hidden="true" />}
            onClick={() => setTool('scratch')}
          >
            {t('workspace.extra.rentalOps.markScratch')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={tool === 'dent' ? 'primary' : 'secondary'}
            leadingIcon={<X className="size-3.5" aria-hidden="true" />}
            onClick={() => setTool('dent')}
          >
            {t('workspace.extra.rentalOps.markDent')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={tool === 'missing' ? 'primary' : 'secondary'}
            leadingIcon={<Circle className="size-3.5" aria-hidden="true" />}
            onClick={() => setTool('missing')}
          >
            {t('workspace.extra.rentalOps.markMissing')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant={tool === 'clear' ? 'primary' : 'secondary'}
            leadingIcon={<Eraser className="size-3.5" aria-hidden="true" />}
            onClick={() => setTool('clear')}
          >
            {t('workspace.extra.rentalOps.clearMarks')}
          </Button>
        </div>
      </div>
      <p className="text-ink-subtle text-xs">{t('workspace.extra.rentalOps.markDrawHint')}</p>
    </div>
  ) : null

  return (
    <div className="space-y-3">
      {!isReadonly && mode === 'full' ? (
        <div
          className="border-line bg-surface-muted grid grid-cols-2 gap-1 rounded-lg border p-1"
          role="tablist"
          aria-label={t('workspace.extra.rentalOps.inspectionPhaseTabAria')}
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'out'}
            onClick={() => setActiveTab('out')}
            className={cn(
              'rounded-md px-3 py-1.5 text-xs font-semibold transition-colors',
              activeTab === 'out'
                ? 'bg-surface text-ink shadow-xs'
                : 'text-ink-muted hover:text-ink',
            )}
          >
            {t('workspace.extra.rentalOps.phaseOutTab')}
            {value.out_marks.length > 0 ? ` (${value.out_marks.length})` : ''}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'in'}
            onClick={() => setActiveTab('in')}
            className={cn(
              'rounded-md px-3 py-1.5 text-xs font-semibold transition-colors',
              activeTab === 'in'
                ? 'bg-surface text-ink shadow-xs'
                : 'text-ink-muted hover:text-ink',
            )}
          >
            {t('workspace.extra.rentalOps.phaseInTab')}
            {value.in_marks.length > 0 ? ` (${value.in_marks.length})` : ''}
          </button>
        </div>
      ) : null}

      {outReferenceBar}
      {toolbar}

      {isReadonly ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <CarInspectionCard
            badge="OUT"
            subtitle={t('workspace.extra.rentalOps.phaseOutSubtitle')}
            ariaLabel={t('workspace.extra.rentalOps.outDiagramAria')}
            marks={value.out_marks}
            tool={tool}
            interactive={false}
            compact
          />
          <CarInspectionCard
            badge="IN"
            subtitle={t('workspace.extra.rentalOps.phaseInSubtitle')}
            ariaLabel={t('workspace.extra.rentalOps.inDiagramAria')}
            marks={value.in_marks}
            tool={tool}
            interactive={false}
            compact
          />
        </div>
      ) : mode === 'pickup' || (mode === 'full' && activeTab === 'out') ? (
        <CarInspectionCard
          badge="OUT"
          subtitle={t('workspace.extra.rentalOps.phaseOutSubtitle')}
          ariaLabel={t('workspace.extra.rentalOps.outDiagramAria')}
          marks={value.out_marks}
          tool={tool}
          interactive
          onChangeMarks={(out_marks) => onChange?.({ ...value, out_marks })}
        />
      ) : (
        <CarInspectionCard
          badge="IN"
          subtitle={t('workspace.extra.rentalOps.phaseInSubtitle')}
          ariaLabel={t('workspace.extra.rentalOps.inDiagramAria')}
          marks={value.in_marks}
          tool={tool}
          interactive
          onChangeMarks={(in_marks) => onChange?.({ ...value, in_marks })}
        />
      )}

      <div className="border-line bg-surface-muted text-ink-muted flex flex-wrap items-center justify-around gap-2 rounded-md border px-3 py-1.5 text-[0.75rem] font-semibold">
        <span>X = DENT</span>
        <span>— = SCRATCH</span>
        <span>0 = MISSING</span>
      </div>
    </div>
  )
}
