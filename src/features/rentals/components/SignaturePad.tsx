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

function applyPenStyle(ctx: CanvasRenderingContext2D) {
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.lineWidth = 2.4
  ctx.strokeStyle = SIGNATURE_PEN_COLOR
  ctx.fillStyle = SIGNATURE_PEN_COLOR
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
  const lastPointRef = useRef<{ x: number; y: number } | null>(null)
  const strokeCountRef = useRef(0)
  const generationRef = useRef(0)

  const syncCanvasDimensions = useCallback(() => {
    const canvas = canvasRef.current
    const container = containerRef.current
    if (!canvas || !container) return
    const width = Math.max(240, Math.floor(container.clientWidth))
    const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2)
    const targetW = Math.floor(width * dpr)
    const targetH = Math.floor(height * dpr)
    if (canvas.width === targetW && canvas.height === targetH) return

    let snapshot: HTMLCanvasElement | null = null
    if (strokeCountRef.current > 0 && canvas.width > 0 && canvas.height > 0) {
      snapshot = document.createElement('canvas')
      snapshot.width = canvas.width
      snapshot.height = canvas.height
      const sctx = snapshot.getContext('2d')
      sctx?.drawImage(canvas, 0, 0)
    }

    canvas.width = targetW
    canvas.height = targetH
    canvas.style.width = `${width}px`
    canvas.style.height = `${height}px`

    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    applyPenStyle(ctx)

    if (snapshot) {
      ctx.drawImage(snapshot, 0, 0, width, height)
    }
  }, [height])

  useEffect(() => {
    syncCanvasDimensions()
    const container = containerRef.current
    if (!container || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => syncCanvasDimensions())
    observer.observe(container)
    return () => observer.disconnect()
  }, [syncCanvasDimensions])

  const localPoint = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current
    if (!canvas) return { x: 0, y: 0 }
    const rect = canvas.getBoundingClientRect()
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    }
  }

  const exportBlob = () => {
    const canvas = canvasRef.current
    if (!canvas || strokeCountRef.current === 0) return
    const gen = generationRef.current
    canvas.toBlob((blob) => {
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
    const pt = localPoint(event)
    drawingRef.current = true
    lastPointRef.current = pt
    strokeCountRef.current += 1

    ctx.beginPath()
    applyPenStyle(ctx)
    ctx.arc(pt.x, pt.y, 1.2, 0, Math.PI * 2)
    ctx.fill()
    ctx.beginPath()
    ctx.moveTo(pt.x, pt.y)
  }

  const handlePointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return
    event.preventDefault()
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    const prev = lastPointRef.current
    if (!canvas || !ctx || !prev) return

    const pt = localPoint(event)
    const midX = (prev.x + pt.x) / 2
    const midY = (prev.y + pt.y) / 2
    ctx.quadraticCurveTo(prev.x, prev.y, midX, midY)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(midX, midY)
    lastPointRef.current = pt
  }

  const finishStroke = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return
    drawingRef.current = false
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    const prev = lastPointRef.current
    if (ctx && prev) {
      const pt = localPoint(event)
      ctx.lineTo(pt.x, pt.y)
      ctx.stroke()
    }
    lastPointRef.current = null
    if (canvas?.hasPointerCapture?.(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId)
    }
    exportBlob()
  }

  const clear = () => {
    generationRef.current += 1
    strokeCountRef.current = 0
    drawingRef.current = false
    lastPointRef.current = null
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
