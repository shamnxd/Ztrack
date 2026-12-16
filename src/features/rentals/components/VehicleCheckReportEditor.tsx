import { Check, Circle, Eraser, Minus, Undo2, X } from 'lucide-react'
import { useRef, useState } from 'react'

import { Button } from '@/components/ui'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { cn } from '@/lib/utils/cn'

import {
  CAR_DIAGRAM_HEIGHT,
  CAR_DIAGRAM_WIDTH,
  type VehicleCheckMark,
  type VehicleCheckPoint,
  type VehicleCheckReport,
  vehicleCheckPointsToSvgPath,
} from '../vehicle-check-report'

export type VehicleCheckTool = 'scratch' | 'dent' | 'missing'

export type VehicleCheckEditorMode = 'full' | 'pickup' | 'return' | 'readonly'

export interface VehicleCheckReportEditorProps {
  readonly value: VehicleCheckReport
  readonly onChange?: (next: VehicleCheckReport) => void
  readonly mode?: VehicleCheckEditorMode
  readonly disabled?: boolean
}

const OUTLINE_STROKE = '#4B5563'
const MARK_STROKE = '#DC2626'

function InteractiveCarDiagram({
  badge,
  ariaLabel,
  marks,
  tool,
  interactive,
  onChangeMarks,
}: {
  badge: string
  ariaLabel: string
  marks: ReadonlyArray<VehicleCheckMark>
  tool: VehicleCheckTool
  interactive: boolean
  onChangeMarks: (next: ReadonlyArray<VehicleCheckMark>) => void
}) {
  const { t } = useAppTranslation()
  const svgRef = useRef<SVGSVGElement | null>(null)
  const strokeRef = useRef<VehicleCheckPoint[]>([])
  const [activeStroke, setActiveStroke] = useState<ReadonlyArray<VehicleCheckPoint> | null>(null)

  const toDiagramPoint = (clientX: number, clientY: number): VehicleCheckPoint => {
    const svg = svgRef.current
    if (!svg) return { x: 50, y: 68 }
    const rect = svg.getBoundingClientRect()
    const width = rect.width || CAR_DIAGRAM_WIDTH
    const height = rect.height || CAR_DIAGRAM_HEIGHT
    const rawX = ((clientX - rect.left) / width) * CAR_DIAGRAM_WIDTH
    const rawY = ((clientY - rect.top) / height) * CAR_DIAGRAM_HEIGHT
    return {
      x: Math.round(Math.min(CAR_DIAGRAM_WIDTH, Math.max(0, rawX)) * 10) / 10,
      y: Math.round(Math.min(CAR_DIAGRAM_HEIGHT, Math.max(0, rawY)) * 10) / 10,
    }
  }

  return (
    <div className="border-line bg-surface flex flex-col items-center gap-2 rounded-lg border p-3">
      <div className="flex w-full items-center justify-between gap-2">
        <span className="border-line-strong text-ink rounded border px-2 py-0.5 text-[0.6875rem] font-bold tracking-wider uppercase">
          {badge}
        </span>
        {interactive ? (
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs"
              disabled={marks.length === 0}
              aria-label={`${t('workspace.extra.rentalOps.undoMark')} ${badge}`}
              onClick={() => onChangeMarks(marks.slice(0, -1))}
            >
              <Undo2 className="size-3.5" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs"
              disabled={marks.length === 0}
              aria-label={`${t('workspace.extra.rentalOps.clearMarks')} ${badge}`}
              onClick={() => onChangeMarks([])}
            >
              <Eraser className="size-3.5" aria-hidden="true" />
            </Button>
          </div>
        ) : null}
      </div>

      <svg
        ref={svgRef}
        viewBox={`0 0 ${CAR_DIAGRAM_WIDTH} ${CAR_DIAGRAM_HEIGHT}`}
        role="img"
        aria-label={ariaLabel}
        className={cn(
          'h-44 w-32 shrink-0 select-none sm:h-48 sm:w-36',
          interactive && 'cursor-crosshair touch-none',
        )}
        onPointerDown={(event) => {
          if (!interactive) return
          const point = toDiagramPoint(event.clientX, event.clientY)
          if (tool === 'dent' || tool === 'missing') {
            onChangeMarks([...marks, { kind: tool, x: point.x, y: point.y }])
            return
          }
          event.currentTarget.setPointerCapture?.(event.pointerId)
          strokeRef.current = [point]
          setActiveStroke([point])
        }}
        onPointerMove={(event) => {
          if (!interactive || strokeRef.current.length === 0) return
          const point = toDiagramPoint(event.clientX, event.clientY)
          const prev = strokeRef.current[strokeRef.current.length - 1]
          if (prev && Math.hypot(point.x - prev.x, point.y - prev.y) < 1.2) {
            return
          }
          strokeRef.current = [...strokeRef.current, point]
          setActiveStroke(strokeRef.current)
        }}
        onPointerUp={(event) => {
          if (!interactive || strokeRef.current.length === 0) return
          if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId)
          }
          const finished = strokeRef.current
          strokeRef.current = []
          setActiveStroke(null)
          onChangeMarks([...marks, { kind: 'scratch', points: finished }])
        }}
        onPointerCancel={() => {
          if (strokeRef.current.length === 0) return
          strokeRef.current = []
          setActiveStroke(null)
        }}
      >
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

        {marks.map((mark, index) => {
          if (mark.kind === 'dent') {
            return (
              <g key={`mark-${index}`} stroke={MARK_STROKE} strokeWidth={1.8} strokeLinecap="round">
                <line x1={mark.x - 3.4} y1={mark.y - 3.4} x2={mark.x + 3.4} y2={mark.y + 3.4} />
                <line x1={mark.x + 3.4} y1={mark.y - 3.4} x2={mark.x - 3.4} y2={mark.y + 3.4} />
              </g>
            )
          }
          if (mark.kind === 'missing') {
            return (
              <circle
                key={`mark-${index}`}
                cx={mark.x}
                cy={mark.y}
                r={3.8}
                stroke={MARK_STROKE}
                strokeWidth={1.7}
                fill="none"
              />
            )
          }
          if (mark.kind === 'scratch') {
            return (
              <path
                key={`mark-${index}`}
                d={vehicleCheckPointsToSvgPath(mark.points)}
                stroke={MARK_STROKE}
                strokeWidth={1.8}
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
            )
          }
          return null
        })}

        {activeStroke && activeStroke.length > 0 ? (
          <path
            d={vehicleCheckPointsToSvgPath(activeStroke)}
            stroke={MARK_STROKE}
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        ) : null}
      </svg>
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

  const isReadonly = disabled || mode === 'readonly' || !onChange
  const outInteractive = !isReadonly && (mode === 'full' || mode === 'pickup')
  const inInteractive = !isReadonly && (mode === 'full' || mode === 'return')
  const checklistInteractive = !isReadonly

  const toggleChecklist = (index: number) => {
    if (!onChange || !checklistInteractive) return
    const next = [...value.checklist] as [boolean, boolean, boolean, boolean, boolean]
    next[index] = !next[index]
    onChange({ ...value, checklist: next })
  }

  return (
    <div className="space-y-3">
      {!isReadonly ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            className="flex flex-wrap items-center gap-1.5"
            role="group"
            aria-label="Marking tool"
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
          </div>
          <p className="text-ink-subtle text-xs">{t('workspace.extra.rentalOps.markDrawHint')}</p>
        </div>
      ) : null}

      <div className="grid grid-cols-1 items-center gap-3 sm:grid-cols-[1fr_auto_1fr]">
        <InteractiveCarDiagram
          badge="OUT"
          ariaLabel={t('workspace.extra.rentalOps.outDiagramAria')}
          marks={value.out_marks}
          tool={tool}
          interactive={outInteractive}
          onChangeMarks={(out_marks) => onChange?.({ ...value, out_marks })}
        />

        {/* 5 checkboxes matching the center column on the bilingual Vehicle Check Report */}
        <div
          className="flex flex-row items-center justify-center gap-2.5 py-1 sm:flex-col"
          role="group"
          aria-label={t('workspace.extra.rentalOps.vehicleChecklistAria')}
        >
          {value.checklist.map((checked, idx) => (
            <button
              key={`check-${idx}`}
              type="button"
              role="checkbox"
              aria-checked={checked}
              aria-label={t('workspace.extra.rentalOps.vehicleCheckBoxAria', { index: idx + 1 })}
              disabled={!checklistInteractive}
              onClick={() => toggleChecklist(idx)}
              className={cn(
                'flex size-8 items-center justify-center rounded border transition-colors sm:size-7',
                checked
                  ? 'border-brand-600 bg-brand-600 text-white'
                  : 'border-line-strong bg-surface text-transparent hover:border-ink-muted',
                !checklistInteractive && 'cursor-default opacity-90',
              )}
            >
              <Check className="size-4 stroke-[2.5]" aria-hidden="true" />
            </button>
          ))}
        </div>

        <InteractiveCarDiagram
          badge="IN"
          ariaLabel={t('workspace.extra.rentalOps.inDiagramAria')}
          marks={value.in_marks}
          tool={tool}
          interactive={inInteractive}
          onChangeMarks={(in_marks) => onChange?.({ ...value, in_marks })}
        />
      </div>

      <div className="border-line bg-surface-muted text-ink-muted flex flex-wrap items-center justify-around gap-2 rounded-md border px-3 py-1.5 text-[0.75rem] font-semibold">
        <span>X = DENT</span>
        <span>— = SCRATCH</span>
        <span>0 = MISSING</span>
      </div>
    </div>
  )
}
