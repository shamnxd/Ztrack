import { FileText, Trash2, Upload } from 'lucide-react'
import { useMemo, useRef } from 'react'

import { Button, Card, CardBody, CardHeader, Field, Input, Select } from '@/components/ui'
import { useFieldControlProps } from '@/components/ui/field-context'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { listCountries } from '@/lib/i18n/regions'
import { toErrorMessage } from '@/lib/supabase/errors'

import type { CustomerDocumentType } from '@/types/database'

import { DOCUMENT_MIME_TYPES, safeFileName, validateDocumentFile } from '../documents'
import {
  documentHasIssuingCountry,
  documentHasValidityDates,
  getDocumentTypeLabel,
  getDocumentTypeOptions,
} from '../identity'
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
  readonly title?: string
  readonly description?: string
  readonly numberLabel?: string
  readonly numberPlaceholder?: string
  readonly documentTypeOptions?: ReadonlyArray<{ value: CustomerDocumentType; label: string }>
  readonly hideTypeSelect?: boolean
  readonly showHolderName?: boolean
  readonly holderNameLabel?: string
  readonly holderNamePlaceholder?: string
  readonly countryCode?: string | null
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function applyDocumentTypeChange(
  draft: InitialCustomerDocumentDraft,
  nextType: InitialCustomerDocumentDraft['documentType'],
  countryCode?: string | null,
): InitialCustomerDocumentDraft {
  const keepCountry = documentHasIssuingCountry(nextType, countryCode)
  const keepDates = documentHasValidityDates(nextType, countryCode)
  return {
    ...draft,
    documentType: nextType,
    issuingCountry: keepCountry ? draft.issuingCountry : '',
    issuedOn: keepDates ? draft.issuedOn : '',
    expiresOn: keepDates ? draft.expiresOn : '',
    licenseClasses: nextType === 'driver_license' ? draft.licenseClasses : '',
  }
}

/**
 * Optional driving licence / identification capture + scan upload rendered while
 * creating a new customer (full card on CustomerNewPage, compact block in QuickCustomerDialog).
 * Adapts visible fields to the chosen document type (`other` omits country & validity dates).
 */
export function InitialDocumentSection({
  draft,
  onChange,
  fieldError,
  fileError,
  onFileError,
  disabled = false,
  compact = false,
  title,
  description,
  numberLabel: numberLabelOverride,
  numberPlaceholder: numberPlaceholderOverride,
  documentTypeOptions,
  hideTypeSelect = false,
  showHolderName = false,
  holderNameLabel,
  holderNamePlaceholder,
  countryCode,
}: InitialDocumentSectionProps) {
  const { t, locale: activeLocale } = useAppTranslation()
  const countries = useMemo(() => listCountries(activeLocale), [activeLocale])
  const typeOptions = useMemo(
    () => documentTypeOptions ?? getDocumentTypeOptions(countryCode, 'all'),
    [documentTypeOptions, countryCode],
  )
  const typeLabel = getDocumentTypeLabel(draft.documentType, countryCode)
  const isLicence = draft.documentType === 'driver_license'
  const isOther = draft.documentType === 'other'
  const hasCountryField = documentHasIssuingCountry(draft.documentType, countryCode)
  const hasValidityFields = documentHasValidityDates(draft.documentType, countryCode)

  const numberLabel =
    numberLabelOverride ??
    (isLicence
      ? t('workspace.extra.fleetPeopleDeep.drivingLicenceNumberLabel')
      : isOther
        ? t('workspace.extra.fleetPeopleDeep.docNumberLabel')
        : t('workspace.extra.fleetPeopleDeep.docNumberLower', {
            docType: typeLabel,
          }))

  const numberPlaceholder =
    numberPlaceholderOverride ??
    (isLicence ? t('workspace.extra.fleetPeopleDeep.docNumberPlaceholderExample') : numberLabel)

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
      label={t('workspace.extra.fleetPeopleDeep.uploadDocumentBtn')}
      hint={t('workspace.extra.fleetPeopleDeep.uploadFileTypesHint')}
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

  const holderNameField = showHolderName ? (
    <Field label={holderNameLabel ?? 'Authorized individual name'} error={errorFor('holderName')}>
      <Input
        disabled={disabled}
        autoComplete="name"
        placeholder={holderNamePlaceholder ?? 'Full name of authorized signatory or driver'}
        value={draft.holderName ?? ''}
        onChange={(event) => onChange({ ...draft, holderName: event.target.value })}
      />
    </Field>
  ) : null

  const row1ColumnCount = (hideTypeSelect ? 1 : 2) + (hasCountryField ? 1 : 0)
  const row1GridClass =
    row1ColumnCount <= 1
      ? 'grid gap-4'
      : row1ColumnCount === 2
        ? compact
          ? 'grid gap-3 sm:grid-cols-2'
          : 'grid gap-4 sm:grid-cols-2'
        : compact
          ? 'grid gap-3 sm:grid-cols-3'
          : 'grid gap-4 sm:grid-cols-3'

  const row1Fields = (
    <div className={row1GridClass}>
      {!hideTypeSelect ? (
        <Field
          label={t('workspace.extra.fleetPeopleDeep.docTypeLabel')}
          error={errorFor('documentType')}
        >
          <Select
            disabled={disabled}
            value={draft.documentType}
            options={typeOptions}
            onChange={(event) =>
              onChange(
                applyDocumentTypeChange(
                  draft,
                  event.target.value as InitialCustomerDocumentDraft['documentType'],
                  countryCode,
                ),
              )
            }
          />
        </Field>
      ) : null}

      <Field label={numberLabel} error={errorFor('documentNumber')}>
        <Input
          disabled={disabled}
          autoComplete="off"
          spellCheck={false}
          className="identifier"
          placeholder={numberPlaceholder}
          value={draft.documentNumber}
          onChange={(event) => onChange({ ...draft, documentNumber: event.target.value })}
        />
      </Field>

      {hasCountryField ? (
        <Field
          label={t('workspace.extra.fleetPeopleDeep.issuingCountryLabel')}
          error={errorFor('issuingCountry')}
        >
          <Select
            disabled={disabled}
            value={draft.issuingCountry}
            options={[
              { value: '', label: t('workspace.extra.fleetPeopleDeep.notRecordedOption') },
              ...countries,
            ]}
            onChange={(event) => onChange({ ...draft, issuingCountry: event.target.value })}
          />
        </Field>
      ) : null}
    </div>
  )

  const row2Fields = hasValidityFields ? (
    <div className={compact ? 'grid gap-3 sm:grid-cols-2' : 'grid gap-4 sm:grid-cols-3'}>
      <Field label={t('workspace.extra.fleetPeopleDeep.issuedOn')} error={errorFor('issuedOn')}>
        <Input
          type="date"
          disabled={disabled}
          value={draft.issuedOn}
          onChange={(event) => onChange({ ...draft, issuedOn: event.target.value })}
        />
      </Field>

      <Field label={t('workspace.extra.fleetPeopleDeep.expiresOn')} error={errorFor('expiresOn')}>
        <Input
          type="date"
          disabled={disabled}
          value={draft.expiresOn}
          onChange={(event) => onChange({ ...draft, expiresOn: event.target.value })}
        />
      </Field>

      {!compact && isLicence ? (
        <Field
          label={t('workspace.extra.fleetPeopleDeep.vehicleClassesLabel')}
          error={errorFor('licenseClasses')}
          hint={t('workspace.extra.fleetPeopleDeep.vehicleClassesShortHint')}
        >
          <Input
            disabled={disabled}
            placeholder={t('workspace.extra.fleetPeopleDeep.vehicleClassesPlaceholder')}
            value={draft.licenseClasses}
            onChange={(event) => onChange({ ...draft, licenseClasses: event.target.value })}
          />
        </Field>
      ) : null}
    </div>
  ) : null

  const sectionTitle =
    title ??
    (isLicence
      ? compact
        ? t('workspace.extra.fleetPeopleDeep.drivingLicenceUploadTitle')
        : t('workspace.extra.fleetPeopleDeep.drivingLicenceSectionTitle')
      : typeLabel)

  const sectionDescription =
    description ??
    (isLicence
      ? compact
        ? t('workspace.extra.fleetPeopleDeep.drivingLicenceUploadDesc')
        : t('workspace.extra.fleetPeopleDeep.drivingLicenceSectionDesc')
      : isOther
        ? t('workspace.extra.fleetPeopleDeep.noDocAttachedOptional')
        : t('workspace.extra.fleetPeopleDeep.recordIdPrompt'))

  if (compact) {
    return (
      <div className="border-line space-y-3 border-t pt-4">
        <div>
          <p className="text-ink text-[0.8125rem] font-semibold">{sectionTitle}</p>
          <p className="text-ink-subtle text-xs">{sectionDescription}</p>
        </div>

        {holderNameField}
        {row1Fields}
        {row2Fields}
        {uploadControl}
      </div>
    )
  }

  return (
    <Card>
      <CardHeader title={sectionTitle} description={sectionDescription} />
      <CardBody className="space-y-4">
        {holderNameField}
        {row1Fields}
        {row2Fields}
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
  const { t } = useAppTranslation()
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
                {t('workspace.extra.fleetPeopleDeep.replaceBtn')}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={disabled}
                aria-label={t('workspace.extra.fleetPeopleDeep.removeUploadedDocAria')}
                onClick={onClear}
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
                {t('workspace.extra.fleetPeopleDeep.removeBtn')}
              </Button>
            </div>
          </>
        ) : (
          <>
            <span className="text-ink-subtle text-[0.8125rem]">
              {t('workspace.extra.fleetPeopleDeep.noDocAttachedOptional')}
            </span>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={disabled}
              leadingIcon={<Upload />}
              onClick={() => fileInputRef.current?.click()}
            >
              {t('workspace.extra.fleetPeopleDeep.uploadDocumentBtn')}
            </Button>
          </>
        )}
      </div>
    </div>
  )
}
