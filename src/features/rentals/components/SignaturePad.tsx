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
const SIGNATURE_PEN_WIDTH = 3.5

interface SignaturePoint {
  readonly x: number
  readonly y: number
}

function applyPenStyle(ctx: CanvasRenderingContext2D) {
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.lineWidth = SIGNATURE_PEN_WIDTH
  ctx.strokeStyle = SIGNATURE_PEN_COLOR
  ctx.fillStyle = SIGNATURE_PEN_COLOR
}

function drawSmoothStroke(ctx: CanvasRenderingContext2D, points: ReadonlyArray<SignaturePoint>) {
  if (points.length === 0) return
  applyPenStyle(ctx)
  const first = points[0]!
  if (points.length === 1) {
    ctx.beginPath()
    ctx.arc(first.x, first.y, SIGNATURE_PEN_WIDTH / 2, 0, Math.PI * 2)
    ctx.fill()
    return
  }

  ctx.beginPath()
  ctx.moveTo(first.x, first.y)
  if (points.length === 2) {
    const second = points[1]!
    ctx.lineTo(second.x, second.y)
    ctx.stroke()
    return
  }

  for (let i = 1; i < points.length - 1; i += 1) {
    const curr = points[i]!
    const next = points[i + 1]!
    const midX = (curr.x + next.x) / 2
    const midY = (curr.y + next.y) / 2
    ctx.quadraticCurveTo(curr.x, curr.y, midX, midY)
  }
  const last = points[points.length - 1]!
  ctx.lineTo(last.x, last.y)
  ctx.stroke()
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
  height = 160,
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

  const localPointFromClient = (clientX: number, clientY: number): SignaturePoint => {
    const canvas = canvasRef.current
    if (!canvas) return { x: 0, y: 0 }
    const rect = canvas.getBoundingClientRect()
    return {
      x: clientX - rect.left,
      y: clientY - rect.top,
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
    const pad = 10 + SIGNATURE_PEN_WIDTH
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
        cctx.drawImage(
          canvas,
          cropX * dpr,
          cropY * dpr,
          targetW * dpr,
          targetH * dpr,
          0,
          0,
          cropped.width,
          cropped.height,
        )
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
    const pt = localPointFromClient(event.clientX, event.clientY)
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
    const samples: ReadonlyArray<{ clientX: number; clientY: number }> =
      coalesced.length > 0 ? coalesced : [event]

    let added = false
    for (const sample of samples) {
      const prev = stroke[stroke.length - 1]
      if (!prev) continue
      const raw = localPointFromClient(sample.clientX, sample.clientY)
      if (Math.hypot(raw.x - prev.x, raw.y - prev.y) < 1.5) continue
      stroke.push({
        x: prev.x * 0.25 + raw.x * 0.75,
        y: prev.y * 0.25 + raw.y * 0.75,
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
      const pt = localPointFromClient(event.clientX, event.clientY)
      const prev = stroke[stroke.length - 1]
      if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) >= 0.5) {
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
        <div className="flex items-center gap-2">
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
        {!hasSignature ? (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1.5 px-4 text-center">
            <PenLine className="text-ink-subtle size-5 opacity-60" aria-hidden="true" />
            <span className="text-ink-subtle text-xs">{placeholderLabel}</span>
          </div>
        ) : null}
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
