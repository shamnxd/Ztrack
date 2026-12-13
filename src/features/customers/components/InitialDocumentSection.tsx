import { FileText, Trash2, Upload } from 'lucide-react'
import { useMemo, useRef } from 'react'

import { Button, Card, CardBody, CardHeader, Field, Input, Select } from '@/components/ui'
import { useFieldControlProps } from '@/components/ui/field-context'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { listCountries } from '@/lib/i18n/regions'
import { toErrorMessage } from '@/lib/supabase/errors'

import { DOCUMENT_MIME_TYPES, safeFileName, validateDocumentFile } from '../documents'
import { DOCUMENT_TYPE_OPTIONS } from '../identity'
import type { InitialCustomerDocumentDraft } from '../schemas'

export interface InitialDocumentSectionProps {
  readonly draft: InitialCustomerDocumentDraft
  readonly onChange: (next: InitialCustomerDocumentDraft) => void
  readonly fieldError?: {
    readonly field: keyof InitialCustomerDocumentDraft
    readonly message: string
  } | null
  readonly fileError: string | null
  readonly onFileError: (message: string | null) => void
  readonly disabled?: boolean
  readonly compact?: boolean
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/**
 * Optional driving licence / identification capture + scan upload rendered while
 * creating a new customer (full card on CustomerNewPage, compact block in QuickCustomerDialog).
 */
export function InitialDocumentSection({
  draft,
  onChange,
  fieldError,
  fileError,
  onFileError,
  disabled = false,
  compact = false,
}: InitialDocumentSectionProps) {
  const { locale: activeLocale } = useAppTranslation()
  const countries = useMemo(() => listCountries(activeLocale), [activeLocale])
  const isLicence = draft.documentType === 'driver_license'
  const numberLabel = isLicence ? 'Driving licence number' : 'Document number'

  const errorFor = (field: keyof InitialCustomerDocumentDraft) =>
    fieldError?.field === field ? fieldError.message : undefined

  const handleFileChange = async (file: File | null) => {
    if (!file) return
    onFileError(null)
    try {
      await validateDocumentFile(file)
      onChange({ ...draft, file })
    } catch (cause) {
      onFileError(toErrorMessage(cause))
    }
  }

  const uploadControl = (
    <Field
      label="Upload document"
      hint="PDF, PNG, JPEG or WebP up to 10 MB."
      error={fileError ?? errorFor('file')}
    >
      <DocumentFilePicker
        file={draft.file}
        disabled={disabled}
        onPick={(picked) => void handleFileChange(picked)}
        onClear={() => {
          onFileError(null)
          onChange({ ...draft, file: null })
        }}
      />
    </Field>
  )

  if (compact) {
    return (
      <div className="border-line space-y-3 border-t pt-4">
        <div>
          <p className="text-ink text-[0.8125rem] font-semibold">
            Driving licence &amp; document upload
          </p>
          <p className="text-ink-subtle text-xs">
            Optional. Record the driving licence number and attach a scan right away.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Document type" error={errorFor('documentType')}>
            <Select
              disabled={disabled}
              value={draft.documentType}
              options={DOCUMENT_TYPE_OPTIONS}
              onChange={(event) =>
                onChange({
                  ...draft,
                  documentType: event.target.value as InitialCustomerDocumentDraft['documentType'],
                })
              }
            />
          </Field>

          <Field label={numberLabel} error={errorFor('documentNumber')}>
            <Input
              disabled={disabled}
              autoComplete="off"
              spellCheck={false}
              className="identifier"
              placeholder={isLicence ? 'e.g. DL-0420190012345' : 'Document number'}
              value={draft.documentNumber}
              onChange={(event) => onChange({ ...draft, documentNumber: event.target.value })}
            />
          </Field>

          <Field label="Expires on" error={errorFor('expiresOn')}>
            <Input
              type="date"
              disabled={disabled}
              value={draft.expiresOn}
              onChange={(event) => onChange({ ...draft, expiresOn: event.target.value })}
            />
          </Field>
        </div>

        {uploadControl}
      </div>
    )
  }

  return (
    <Card>
      <CardHeader
        title="Driving licence & identification"
        description="Optional. Enter a driving licence or ID number and upload a scan now, or add it later on the customer profile."
      />
      <CardBody className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Document type" error={errorFor('documentType')}>
            <Select
              disabled={disabled}
              value={draft.documentType}
              options={DOCUMENT_TYPE_OPTIONS}
              onChange={(event) =>
                onChange({
                  ...draft,
                  documentType: event.target.value as InitialCustomerDocumentDraft['documentType'],
                })
              }
            />
          </Field>

          <Field label={numberLabel} error={errorFor('documentNumber')}>
            <Input
              disabled={disabled}
              autoComplete="off"
              spellCheck={false}
              className="identifier"
              placeholder={isLicence ? 'e.g. DL-0420190012345' : 'Document number'}
              value={draft.documentNumber}
              onChange={(event) => onChange({ ...draft, documentNumber: event.target.value })}
            />
          </Field>

          <Field label="Issuing country" error={errorFor('issuingCountry')}>
            <Select
              disabled={disabled}
              value={draft.issuingCountry}
              options={[{ value: '', label: 'Not recorded' }, ...countries]}
              onChange={(event) => onChange({ ...draft, issuingCountry: event.target.value })}
            />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Issued on" error={errorFor('issuedOn')}>
            <Input
              type="date"
              disabled={disabled}
              value={draft.issuedOn}
              onChange={(event) => onChange({ ...draft, issuedOn: event.target.value })}
            />
          </Field>

          <Field label="Expires on" error={errorFor('expiresOn')}>
            <Input
              type="date"
              disabled={disabled}
              value={draft.expiresOn}
              onChange={(event) => onChange({ ...draft, expiresOn: event.target.value })}
            />
          </Field>

          {isLicence ? (
            <Field
              label="Vehicle classes"
              error={errorFor('licenseClasses')}
              hint="Comma separated — e.g. B, C1."
            >
              <Input
                disabled={disabled}
                placeholder="B, C1"
                value={draft.licenseClasses}
                onChange={(event) => onChange({ ...draft, licenseClasses: event.target.value })}
              />
            </Field>
          ) : null}
        </div>

        {uploadControl}
      </CardBody>
    </Card>
  )
}

function DocumentFilePicker({
  file,
  disabled,
  onPick,
  onClear,
}: {
  readonly file: File | null
  readonly disabled: boolean
  readonly onPick: (file: File | null) => void
  readonly onClear: () => void
}) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const { hasError: _hasError, ...controlProps } = useFieldControlProps()
  void _hasError

  return (
    <div>
      <input
        ref={fileInputRef}
        type="file"
        accept={DOCUMENT_MIME_TYPES.join(',')}
        className="sr-only"
        disabled={disabled}
        {...controlProps}
        onChange={(event) => {
          const picked = event.target.files?.[0] ?? null
          onPick(picked)
          event.target.value = ''
        }}
      />
      <div className="border-line bg-surface-muted/50 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed px-3.5 py-2.5">
        {file ? (
          <>
            <div className="flex min-w-0 items-center gap-2 text-[0.8125rem]">
              <FileText className="text-brand-700 size-4 shrink-0" aria-hidden="true" />
              <span className="text-ink truncate font-medium">{safeFileName(file.name)}</span>
              <span className="text-ink-subtle shrink-0 text-xs">
                ({formatFileSize(file.size)})
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={disabled}
                onClick={() => fileInputRef.current?.click()}
              >
                Replace
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={disabled}
                aria-label="Remove uploaded document"
                onClick={onClear}
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
                Remove
              </Button>
            </div>
          </>
        ) : (
          <>
            <span className="text-ink-subtle text-[0.8125rem]">
              No document attached — optional, or attach a scan now.
            </span>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={disabled}
              leadingIcon={<Upload />}
              onClick={() => fileInputRef.current?.click()}
            >
              Upload document
            </Button>
          </>
        )}
      </div>
    </div>
  )
}
