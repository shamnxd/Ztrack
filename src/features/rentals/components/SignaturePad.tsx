import { useQuery } from '@tanstack/react-query'
import { ImageUp, PenLine, RotateCcw, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'

import { Button } from '@/components/ui'
import { LOGO_ACCEPTED_TYPES } from '@/features/workspace/api'
import { cn } from '@/lib/utils/cn'

import { signContractImageUrl } from '../storage'

export type SignatureAssetChoice =
  | { readonly mode: 'reuse'; readonly path: string }
  | { readonly mode: 'upload'; readonly file: File }
  | { readonly mode: 'none' }

export interface SignatureImageUploaderProps {
  readonly organizationId: string
  readonly label: string
  readonly hint?: string
  readonly savedPath: string | null
  readonly value: SignatureAssetChoice
  readonly onChange: (choice: SignatureAssetChoice) => void
  readonly reuseLabel: string
  readonly uploadNewLabel: string
  readonly uploadLabel: string
  readonly replaceLabel: string
  readonly noneLabel: string
  readonly savedBadgeLabel: string
  readonly saveAsDefault?: boolean
  readonly onSaveAsDefaultChange?: (value: boolean) => void
  readonly saveAsDefaultLabel?: string
  readonly emptyText?: string
}

/**
 * Reusable signature / seal image picker.
 *
 * Replaces freehand canvas drawing: agencies and returning renters can reuse an
 * existing uploaded image or upload a new transparent PNG/JPEG/WebP file.
 */
export function SignatureImageUploader({
  organizationId,
  label,
  hint,
  savedPath,
  value,
  onChange,
  reuseLabel,
  uploadNewLabel,
  uploadLabel,
  replaceLabel,
  noneLabel,
  savedBadgeLabel,
  saveAsDefault,
  onSaveAsDefaultChange,
  saveAsDefaultLabel,
  emptyText,
}: SignatureImageUploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const checkboxId = useId()
  const [localError, setLocalError] = useState<string | null>(null)

  const savedPreviewQuery = useQuery({
    queryKey: ['organization', organizationId, 'signature-preview', savedPath],
    queryFn: () => signContractImageUrl(savedPath!, 3600),
    enabled: Boolean(savedPath),
    staleTime: 45 * 60_000,
    retry: 1,
  })

  const uploadedFile = value.mode === 'upload' ? value.file : null
  const localPreviewUrl = useMemo(() => {
    if (!uploadedFile || typeof URL.createObjectURL !== 'function') return null
    return URL.createObjectURL(uploadedFile)
  }, [uploadedFile])

  useEffect(() => {
    return () => {
      if (localPreviewUrl && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(localPreviewUrl)
      }
    }
  }, [localPreviewUrl])

  const previewUrl =
    value.mode === 'reuse'
      ? (savedPreviewQuery.data ?? null)
      : value.mode === 'upload'
        ? localPreviewUrl
        : null

  const handleFileSelected = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    if (!LOGO_ACCEPTED_TYPES.includes(file.type as (typeof LOGO_ACCEPTED_TYPES)[number])) {
      setLocalError('Choose a PNG, JPEG or WebP image.')
      return
    }
    setLocalError(null)
    onChange({ mode: 'upload', file })
  }

  return (
    <div className="border-line bg-surface-muted space-y-3 rounded-lg border p-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-ink text-[0.8125rem] font-medium">{label}</p>
          {hint ? <p className="text-ink-subtle mt-0.5 text-[0.75rem]">{hint}</p> : null}
        </div>

        {savedPath ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setLocalError(null)
                onChange({ mode: 'reuse', path: savedPath })
              }}
              className={cn(
                'rounded-md border px-2.5 py-1 text-[0.75rem] font-medium transition-colors',
                value.mode === 'reuse'
                  ? 'border-brand-600 bg-brand-50 text-brand-700'
                  : 'border-line bg-surface text-ink-muted hover:text-ink',
              )}
            >
              <span className="inline-flex items-center gap-1">
                <RotateCcw className="size-3" aria-hidden="true" />
                {reuseLabel}
              </span>
            </button>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className={cn(
                'rounded-md border px-2.5 py-1 text-[0.75rem] font-medium transition-colors',
                value.mode === 'upload'
                  ? 'border-brand-600 bg-brand-50 text-brand-700'
                  : 'border-line bg-surface text-ink-muted hover:text-ink',
              )}
            >
              <span className="inline-flex items-center gap-1">
                <ImageUp className="size-3" aria-hidden="true" />
                {uploadNewLabel}
              </span>
            </button>
            {value.mode !== 'none' ? (
              <button
                type="button"
                onClick={() => {
                  setLocalError(null)
                  onChange({ mode: 'none' })
                }}
                className="border-line bg-surface text-ink-subtle hover:text-ink rounded-md border px-2 py-1 text-[0.75rem]"
              >
                {noneLabel}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept={LOGO_ACCEPTED_TYPES.join(',')}
        className="sr-only"
        aria-label={label}
        onChange={handleFileSelected}
      />

      {previewUrl ? (
        <div className="flex flex-wrap items-center gap-3">
          <div className="border-line flex h-20 min-w-[9rem] items-center justify-center rounded-md border bg-white p-2">
            <img src={previewUrl} alt={label} className="max-h-16 max-w-[10rem] object-contain" />
          </div>
          <div className="flex flex-col items-start gap-1.5">
            {value.mode === 'reuse' ? (
              <span className="bg-positive-50 text-positive-700 rounded-full px-2 py-0.5 text-[0.6875rem] font-medium">
                {savedBadgeLabel}
              </span>
            ) : value.mode === 'upload' ? (
              <span className="text-ink-muted max-w-[14rem] truncate text-[0.75rem]">
                {value.file.name}
              </span>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                leadingIcon={<ImageUp />}
                onClick={() => inputRef.current?.click()}
              >
                {replaceLabel}
              </Button>
              {!savedPath || value.mode === 'upload' ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  leadingIcon={<Trash2 />}
                  onClick={() => {
                    setLocalError(null)
                    onChange(savedPath ? { mode: 'reuse', path: savedPath } : { mode: 'none' })
                  }}
                >
                  {savedPath ? reuseLabel : noneLabel}
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-dashed border-line bg-surface px-3.5 py-3">
          <p className="text-ink-subtle text-[0.75rem]">{emptyText ?? noneLabel}</p>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            leadingIcon={<ImageUp />}
            onClick={() => inputRef.current?.click()}
          >
            {uploadLabel}
          </Button>
        </div>
      )}

      {value.mode === 'upload' && saveAsDefaultLabel && onSaveAsDefaultChange ? (
        <label
          htmlFor={checkboxId}
          className="text-ink-muted flex cursor-pointer items-center gap-2 text-[0.75rem]"
        >
          <input
            id={checkboxId}
            type="checkbox"
            checked={Boolean(saveAsDefault)}
            onChange={(event) => onSaveAsDefaultChange(event.target.checked)}
            className="border-line-strong text-brand-600 focus:ring-brand-500 size-3.5 rounded"
          />
          <span>{saveAsDefaultLabel}</span>
        </label>
      ) : null}

      {localError ? (
        <p className="text-critical-600 text-[0.75rem] font-medium">{localError}</p>
      ) : null}
    </div>
  )
}

const SIGNATURE_PEN_COLOR = '#1D4ED8'
const SIGNATURE_STROKE_WIDTH = 5
const SIGNATURE_CONTRACT_EXPORT_WIDTH = 7
const SIGNATURE_SMOOTHING = 0.55
const SIGNATURE_THINNING = 0.2
const SIGNATURE_STREAMLINE = 0.45
const SIGNATURE_PEN_ANGLE_DEG = 0
const MIN_POINT_DISTANCE = 2.5
const SUBDIVIDE_STEP_PX = 3

interface SignaturePoint {
  readonly x: number
  readonly y: number
  readonly t: number
}

interface Point2D {
  readonly x: number
  readonly y: number
}

interface StrokeSegment {
  readonly p0: Point2D
  readonly ctrl: Point2D
  readonly p1: Point2D
  readonly w0: number
  readonly w1: number
}

function applyPenStyle(ctx: CanvasRenderingContext2D, lineWidth = SIGNATURE_STROKE_WIDTH) {
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.lineWidth = lineWidth
  ctx.strokeStyle = SIGNATURE_PEN_COLOR
  ctx.fillStyle = SIGNATURE_PEN_COLOR
}

function midpoint(a: Point2D, b: Point2D): Point2D {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}

function smoothInteriorPass(points: ReadonlyArray<SignaturePoint>): ReadonlyArray<SignaturePoint> {
  if (points.length < 3) return points
  const smoothed: Array<SignaturePoint> = [points[0]!]
  for (let i = 1; i < points.length - 1; i += 1) {
    const prev = points[i - 1]!
    const curr = points[i]!
    const next = points[i + 1]!
    const neighborMid = midpoint(prev, next)
    smoothed.push({
      x: curr.x * (1 - SIGNATURE_SMOOTHING) + neighborMid.x * SIGNATURE_SMOOTHING,
      y: curr.y * (1 - SIGNATURE_SMOOTHING) + neighborMid.y * SIGNATURE_SMOOTHING,
      t: curr.t,
    })
  }
  smoothed.push(points[points.length - 1]!)
  return smoothed
}

function smoothInteriorPoints(
  points: ReadonlyArray<SignaturePoint>,
): ReadonlyArray<SignaturePoint> {
  return smoothInteriorPass(smoothInteriorPass(points))
}

function computePointWidths(
  points: ReadonlyArray<SignaturePoint>,
  baseWidth: number,
): ReadonlyArray<number> {
  if (points.length === 0) return []
  const minWidth = baseWidth * (1 - SIGNATURE_THINNING)
  const angleRad = (SIGNATURE_PEN_ANGLE_DEG * Math.PI) / 180
  const widths: Array<number> = [baseWidth]
  let currentWidth = baseWidth
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1]!
    const curr = points[i]!
    const dx = curr.x - prev.x
    const dy = curr.y - prev.y
    const dist = Math.hypot(dx, dy)
    const dt = Math.max(8, curr.t - prev.t)
    const speed = dist / dt
    // Slow curves retain full base width; faster sweeps apply 0.20 thinning.
    const speedFactor = Math.max(0, Math.min(1, (speed - 0.15) / 1.85))
    const directionalFactor =
      angleRad === 0 ? 1 : 1 - 0.1 * Math.abs(Math.sin(Math.atan2(dy, dx) - angleRad))
    const target = (baseWidth - speedFactor * (baseWidth - minWidth)) * directionalFactor
    currentWidth = currentWidth * (1 - SIGNATURE_STREAMLINE) + target * SIGNATURE_STREAMLINE
    widths.push(currentWidth)
  }
  return widths
}

function splitQuadraticSubcurve(
  p0: Point2D,
  ctrl: Point2D,
  p1: Point2D,
  t0: number,
  t1: number,
): { p0: Point2D; ctrl: Point2D; p1: Point2D } {
  const evalQuad = (t: number): Point2D => {
    const mt = 1 - t
    return {
      x: mt * mt * p0.x + 2 * mt * t * ctrl.x + t * t * p1.x,
      y: mt * mt * p0.y + 2 * mt * t * ctrl.y + t * t * p1.y,
    }
  }
  const subP0 = evalQuad(t0)
  const subP1 = evalQuad(t1)
  // De Casteljau control point for [t0, t1] is the intersection of tangents / blossom B(t0, t1).
  const mt0 = 1 - t0
  const mt1 = 1 - t1
  const subCtrl: Point2D = {
    x: mt0 * mt1 * p0.x + (mt0 * t1 + mt1 * t0) * ctrl.x + t0 * t1 * p1.x,
    y: mt0 * mt1 * p0.y + (mt0 * t1 + mt1 * t0) * ctrl.y + t0 * t1 * p1.y,
  }
  return { p0: subP0, ctrl: subCtrl, p1: subP1 }
}

function drawTaperedQuadraticSegment(ctx: CanvasRenderingContext2D, seg: StrokeSegment) {
  const approxLength =
    Math.hypot(seg.ctrl.x - seg.p0.x, seg.ctrl.y - seg.p0.y) +
    Math.hypot(seg.p1.x - seg.ctrl.x, seg.p1.y - seg.ctrl.y)
  const steps = Math.max(1, Math.min(24, Math.ceil(approxLength / SUBDIVIDE_STEP_PX)))

  if (steps === 1 || Math.abs(seg.w1 - seg.w0) < 0.08) {
    ctx.lineWidth = (seg.w0 + seg.w1) / 2
    ctx.beginPath()
    ctx.moveTo(seg.p0.x, seg.p0.y)
    ctx.quadraticCurveTo(seg.ctrl.x, seg.ctrl.y, seg.p1.x, seg.p1.y)
    ctx.stroke()
    return
  }

  for (let s = 0; s < steps; s += 1) {
    const t0 = s / steps
    const t1 = (s + 1) / steps
    const sub = splitQuadraticSubcurve(seg.p0, seg.ctrl, seg.p1, t0, t1)
    const tMid = (t0 + t1) / 2
    ctx.lineWidth = seg.w0 + (seg.w1 - seg.w0) * tMid
    ctx.beginPath()
    ctx.moveTo(sub.p0.x, sub.p0.y)
    ctx.quadraticCurveTo(sub.ctrl.x, sub.ctrl.y, sub.p1.x, sub.p1.y)
    ctx.stroke()
  }
}

function drawSmoothStroke(
  ctx: CanvasRenderingContext2D,
  rawPoints: ReadonlyArray<SignaturePoint>,
  baseWidth = SIGNATURE_STROKE_WIDTH,
) {
  if (rawPoints.length === 0) return
  const points = smoothInteriorPoints(rawPoints)
  const widths = computePointWidths(points, baseWidth)
  applyPenStyle(ctx, widths[0] ?? baseWidth)

  const first = points[0]!
  if (points.length === 1) {
    ctx.beginPath()
    ctx.arc(first.x, first.y, (widths[0] ?? baseWidth) / 2, 0, Math.PI * 2)
    ctx.fill()
    return
  }

  if (points.length === 2) {
    const second = points[1]!
    const w0 = widths[0] ?? baseWidth
    const w1 = widths[1] ?? baseWidth
    drawTaperedQuadraticSegment(ctx, {
      p0: first,
      ctrl: midpoint(first, second),
      p1: second,
      w0,
      w1,
    })
    return
  }

  if (points.length === 3) {
    const second = points[1]!
    const third = points[2]!
    drawTaperedQuadraticSegment(ctx, {
      p0: first,
      ctrl: second,
      p1: third,
      w0: widths[0] ?? baseWidth,
      w1: widths[2] ?? baseWidth,
    })
    return
  }

  // Build C1-continuous midpoint quadratic B-spline segments from start to end.
  let segStart: Point2D = first
  let segStartW = widths[0] ?? baseWidth

  for (let i = 1; i < points.length - 2; i += 1) {
    const curr = points[i]!
    const next = points[i + 1]!
    const mid = midpoint(curr, next)
    const midW = ((widths[i] ?? baseWidth) + (widths[i + 1] ?? baseWidth)) / 2
    drawTaperedQuadraticSegment(ctx, {
      p0: segStart,
      ctrl: curr,
      p1: mid,
      w0: segStartW,
      w1: midW,
    })
    segStart = mid
    segStartW = midW
  }

  const penultimate = points[points.length - 2]!
  const last = points[points.length - 1]!
  const lastW = widths[points.length - 1] ?? baseWidth
  drawTaperedQuadraticSegment(ctx, {
    p0: segStart,
    ctrl: penultimate,
    p1: last,
    w0: segStartW,
    w1: lastW,
  })
}

export interface RenterSignaturePadProps {
  readonly label: string
  readonly hint?: string
  readonly clearLabel?: string
  readonly placeholderLabel?: string
  readonly signedBadgeLabel?: string
  readonly hasSignature: boolean
  readonly onChange: (blob: Blob | null) => void
  readonly height?: number
  readonly className?: string
}

/**
 * Finger- and pointer-friendly signature canvas for in-person mobile handover
 * and remote customer contract signing links. Exports a transparent PNG Blob.
 */
export function RenterSignaturePad({
  label,
  hint,
  clearLabel = 'Clear',
  placeholderLabel = 'Sign here with your finger or mouse',
  signedBadgeLabel = 'Signature captured',
  hasSignature,
  onChange,
  height = 220,
  className,
}: RenterSignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const drawingRef = useRef(false)
  const strokesRef = useRef<Array<Array<SignaturePoint>>>([])
  const activeStrokeRef = useRef<Array<SignaturePoint> | null>(null)
  const dprRef = useRef(1)
  const generationRef = useRef(0)

  const redrawCanvas = useCallback(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const dpr = dprRef.current
    ctx.save()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.restore()
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    for (const stroke of strokesRef.current) {
      drawSmoothStroke(ctx, stroke)
    }
  }, [])

  const syncCanvasDimensions = useCallback(() => {
    const canvas = canvasRef.current
    const container = containerRef.current
    if (!canvas || !container) return
    const width = Math.max(240, Math.floor(container.clientWidth))
    const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2)
    dprRef.current = dpr
    const targetW = Math.floor(width * dpr)
    const targetH = Math.floor(height * dpr)
    if (canvas.width === targetW && canvas.height === targetH) return

    canvas.width = targetW
    canvas.height = targetH
    canvas.style.width = `${width}px`
    canvas.style.height = `${height}px`

    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    applyPenStyle(ctx)

    if (strokesRef.current.length > 0) {
      redrawCanvas()
    }
  }, [height, redrawCanvas])

  useEffect(() => {
    syncCanvasDimensions()
    const container = containerRef.current
    if (!container || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => syncCanvasDimensions())
    observer.observe(container)
    return () => observer.disconnect()
  }, [syncCanvasDimensions])

  const localPointFromClient = (clientX: number, clientY: number, t: number): SignaturePoint => {
    const canvas = canvasRef.current
    if (!canvas) return { x: 0, y: 0, t }
    const rect = canvas.getBoundingClientRect()
    return {
      x: clientX - rect.left,
      y: clientY - rect.top,
      t,
    }
  }

  const exportBlob = () => {
    const canvas = canvasRef.current
    if (!canvas || strokesRef.current.length === 0) return
    const gen = generationRef.current
    const dpr = dprRef.current

    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    for (const stroke of strokesRef.current) {
      for (const pt of stroke) {
        if (pt.x < minX) minX = pt.x
        if (pt.y < minY) minY = pt.y
        if (pt.x > maxX) maxX = pt.x
        if (pt.y > maxY) maxY = pt.y
      }
    }

    const cssWidth = canvas.width / dpr
    const cssHeight = canvas.height / dpr
    const pad = 12 + SIGNATURE_CONTRACT_EXPORT_WIDTH
    const rawW = Math.max(0, maxX - minX) + pad * 2
    const rawH = Math.max(0, maxY - minY) + pad * 2
    const targetW = Math.min(cssWidth, Math.max(rawW, 180))
    const targetH = Math.min(cssHeight, Math.max(rawH, 70))
    const centerX = (minX + maxX) / 2
    const centerY = (minY + maxY) / 2
    const cropX = Math.max(0, Math.min(cssWidth - targetW, centerX - targetW / 2))
    const cropY = Math.max(0, Math.min(cssHeight - targetH, centerY - targetH / 2))

    let exportSource: HTMLCanvasElement = canvas
    if (targetW > 0 && targetH > 0 && canvas.width > 0 && canvas.height > 0) {
      const cropped = document.createElement('canvas')
      cropped.width = Math.max(1, Math.round(targetW * dpr))
      cropped.height = Math.max(1, Math.round(targetH * dpr))
      const cctx = cropped.getContext('2d')
      if (cctx) {
        cctx.imageSmoothingEnabled = true
        cctx.imageSmoothingQuality = 'high'
        // Re-render vector strokes slightly bolder for the printed contract PNG
        // while keeping the interactive writing stroke lighter (6px).
        cctx.setTransform(dpr, 0, 0, dpr, -cropX * dpr, -cropY * dpr)
        for (const stroke of strokesRef.current) {
          drawSmoothStroke(cctx, stroke, SIGNATURE_CONTRACT_EXPORT_WIDTH)
        }
        exportSource = cropped
      }
    }

    exportSource.toBlob((blob) => {
      if (gen !== generationRef.current) return
      onChange(blob ?? null)
    }, 'image/png')
  }

  const handlePointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return
    event.preventDefault()
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return

    canvas.setPointerCapture?.(event.pointerId)
    const pt = localPointFromClient(event.clientX, event.clientY, event.timeStamp || Date.now())
    const stroke: Array<SignaturePoint> = [pt]
    strokesRef.current.push(stroke)
    activeStrokeRef.current = stroke
    drawingRef.current = true

    redrawCanvas()
  }

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const stroke = activeStrokeRef.current
    if (!drawingRef.current || !stroke) return
    event.preventDefault()

    const native = event.nativeEvent as PointerEvent | undefined
    const coalesced =
      typeof native?.getCoalescedEvents === 'function' ? native.getCoalescedEvents() : []
    const samples: ReadonlyArray<{ clientX: number; clientY: number; timeStamp?: number }> =
      coalesced.length > 0 ? coalesced : [event]

    let added = false
    for (const sample of samples) {
      const prev = stroke[stroke.length - 1]
      if (!prev) continue
      const sampleTime = sample.timeStamp || event.timeStamp || Date.now()
      const raw = localPointFromClient(sample.clientX, sample.clientY, sampleTime)
      if (Math.hypot(raw.x - prev.x, raw.y - prev.y) < MIN_POINT_DISTANCE) continue
      stroke.push({
        x: prev.x * SIGNATURE_STREAMLINE + raw.x * (1 - SIGNATURE_STREAMLINE),
        y: prev.y * SIGNATURE_STREAMLINE + raw.y * (1 - SIGNATURE_STREAMLINE),
        t: sampleTime,
      })
      added = true
    }

    if (added) {
      redrawCanvas()
    }
  }

  const finishStroke = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return
    drawingRef.current = false
    const canvas = canvasRef.current
    const stroke = activeStrokeRef.current
    if (stroke) {
      const pt = localPointFromClient(event.clientX, event.clientY, event.timeStamp || Date.now())
      const prev = stroke[stroke.length - 1]
      if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) >= 1) {
        stroke.push(pt)
      }
      redrawCanvas()
    }
    activeStrokeRef.current = null
    if (canvas?.hasPointerCapture?.(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId)
    }
    exportBlob()
  }

  const clear = () => {
    generationRef.current += 1
    strokesRef.current = []
    activeStrokeRef.current = null
    drawingRef.current = false
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (canvas && ctx) {
      ctx.save()
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.restore()
    }
    onChange(null)
  }

  return (
    <div className={cn('space-y-2', className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-ink text-[0.8125rem] font-medium">{label}</p>
          {hint ? <p className="text-ink-subtle mt-0.5 text-[0.75rem]">{hint}</p> : null}
        </div>
        <div className="flex min-h-8 items-center gap-2">
          {hasSignature ? (
            <span className="bg-positive-50 text-positive-700 rounded-full px-2 py-0.5 text-[0.6875rem] font-medium">
              {signedBadgeLabel}
            </span>
          ) : null}
          {hasSignature ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              leadingIcon={<Trash2 />}
              onClick={clear}
            >
              {clearLabel}
            </Button>
          ) : null}
        </div>
      </div>

      <div
        ref={containerRef}
        className="border-line-strong relative w-full overflow-hidden rounded-lg border-2 border-dashed bg-white"
        style={{ height }}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1.5 px-4 text-center select-none opacity-45"
        >
          <PenLine className="text-ink-subtle size-5 opacity-60" aria-hidden="true" />
          <span className="text-ink-subtle text-xs">{placeholderLabel}</span>
        </div>
        <div
          aria-hidden="true"
          className="border-line pointer-events-none absolute inset-x-6 bottom-6 border-b"
        />
        <canvas
          ref={canvasRef}
          aria-label={label}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          className="relative z-10 block h-full w-full touch-none select-none cursor-crosshair"
        />
      </div>
    </div>
  )
}
