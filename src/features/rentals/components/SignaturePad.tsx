import { useQuery } from '@tanstack/react-query'
import { ImageUp, RotateCcw, Trash2 } from 'lucide-react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'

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
