import { zodResolver } from '@hookform/resolvers/zod'
import { Download, FileText, IdCard, Paperclip, Plus, Trash2, Upload } from 'lucide-react'
import { useContext, useMemo, useRef, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'

import {
  Alert,
  Button,
  CardBody,
  CardHeader,
  ConfirmDialog,
  Dialog,
  DialogContent,
  EmptyState,
  Field,
  Input,
  Select,
  Skeleton,
  Textarea,
  useToast,
} from '@/components/ui'
import {
  type ComplianceOptions,
  describeCompliance,
  evaluateCompliance,
} from '@/lib/compliance/expiry'
import { formatDate, parseIsoDate } from '@/lib/datetime/format'
import { WorkspaceContext } from '@/features/workspace/workspace-context'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { getCountryName, listCountries } from '@/lib/i18n/regions'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { CustomerDocument, CustomerDocumentType, CustomerType } from '@/types/database'

import {
  documentHasIssuingCountry,
  documentHasValidityDates,
  getCorporateCustomerLabels,
  getDocumentTypeLabel,
  getDocumentTypeOptions,
} from '../identity'
import { DOCUMENT_MIME_TYPES, signDocumentUrl } from '../documents'
import {
  useCreateCustomerDocument,
  useCustomerDocuments,
  useDeleteCustomerDocument,
  useUploadDocumentFile,
} from '../queries'
import {
  customerDocumentSchema,
  emptyDocumentForm,
  type CustomerDocumentFormInput,
  type CustomerDocumentFormValues,
} from '../schemas'
import { DocumentStateBadge } from './CustomerBadges'
import { SensitiveValue } from './SensitiveValue'

export interface CustomerDocumentsPanelProps {
  organizationId: string
  customerId: string
  customerType?: CustomerType
  compliance: ComplianceOptions
  locale: string
  canEdit: boolean
  canDelete: boolean
}

/**
 * Identification held for a customer.
 *
 * Passports, national IDs, residence permits and driving licences share one list
 * because they answer the same questions — who issued it, when does it expire,
 * where is the scan. What differs is only which of them a given country expects,
 * and that is a labelling question, not a schema one.
 *
 * Numbers are masked by default and revealed on request; see SensitiveValue.
 */
export function CustomerDocumentsPanel({
  organizationId,
  customerId,
  customerType = 'individual',
  compliance,
  locale,
  canEdit,
  canDelete,
}: CustomerDocumentsPanelProps) {
  const { t } = useAppTranslation()
  const toast = useToast()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const countryCode = useContext(WorkspaceContext)?.organization?.country_code ?? null
  const corporateLabels = useMemo(() => getCorporateCustomerLabels(countryCode), [countryCode])

  const [isAdding, setIsAdding] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<CustomerDocument | null>(null)
  const [attachTo, setAttachTo] = useState<CustomerDocument | null>(null)
  const [error, setError] = useState<string | null>(null)

  const documentsQuery = useCustomerDocuments(customerId)
  const documents = documentsQuery.data ?? []

  const create = useCreateCustomerDocument(customerId)
  const upload = useUploadDocumentFile(customerId)
  const remove = useDeleteCustomerDocument()

  const openFile = async (document: CustomerDocument) => {
    if (!document.file_path) return
    try {
      // Signed at the moment of asking and short-lived, so a forwarded link dies
      // quickly and no identification document ever has a durable URL.
      const url = await signDocumentUrl(document.file_path)
      window.open(url, '_blank', 'noopener,noreferrer')
    } catch (cause) {
      setError(toErrorMessage(cause))
    }
  }

  const corporateDocs = documents.filter(
    (entry) => entry.document_type === 'company_registration' || entry.document_type === 'tax_id',
  )
  const licences = documents.filter((entry) => entry.document_type === 'driver_license')
  const identity = documents.filter(
    (entry) =>
      entry.document_type !== 'driver_license' &&
      entry.document_type !== 'company_registration' &&
      entry.document_type !== 'tax_id',
  )

  return (
    <>
      <CardHeader
        title={t('workspace.extra.peopleAndSettingsUi.identificationTitle')}
        description={t('workspace.extra.peopleAndSettingsUi.identificationDesc')}
        actions={
          canEdit ? (
            <Button
              size="sm"
              variant="secondary"
              leadingIcon={<Plus />}
              onClick={() => setIsAdding(true)}
            >
              {t('workspace.extra.fleetPeopleDeep.addDocumentBtn')}
            </Button>
          ) : null
        }
      />

      <CardBody className="p-0">
        {error ? (
          <Alert tone="critical" className="m-5 mb-0">
            {error}
          </Alert>
        ) : null}

        {documentsQuery.isPending ? (
          <div className="space-y-3 p-5">
            {Array.from({ length: 2 }).map((_, index) => (
              <Skeleton key={index} className="h-14 w-full" />
            ))}
          </div>
        ) : documents.length === 0 ? (
          <EmptyState
            size="sm"
            icon={IdCard}
            title={t('workspace.extra.fleetPeopleDeep.noIdRecordedTitle')}
            description={
              canEdit
                ? t('workspace.extra.fleetPeopleDeep.recordIdPrompt')
                : t('workspace.extra.fleetPeopleDeep.noIdForCustomer')
            }
            action={
              canEdit ? (
                <Button size="sm" variant="secondary" onClick={() => setIsAdding(true)}>
                  {t('workspace.extra.fleetPeopleDeep.addDocumentBtn')}
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="divide-line divide-y">
            {[
              {
                label: 'Company registration & tax IDs',
                entries: corporateDocs,
              },
              {
                label: t('workspace.extra.fleetPeopleDeep.drivingLicenceHeading'),
                entries: licences,
              },
              {
                label: t('workspace.extra.fleetPeopleDeep.identityDocsHeading'),
                entries: identity,
              },
            ]
              .filter((group) => group.entries.length > 0)
              .map((group) => (
                <section key={group.label}>
                  <p className="eyebrow bg-surface-muted px-4 py-2 sm:px-5">{group.label}</p>
                  <ul className="divide-line divide-y">
                    {group.entries.map((document) => {
                      const status = evaluateCompliance(document.expires_on, compliance)
                      const expiry = document.expires_on
                        ? parseIsoDate(document.expires_on, compliance.timeZone)
                        : null
                      const docTypeLabel = getDocumentTypeLabel(document.document_type, countryCode)

                      return (
                        <li key={document.id} className="px-4 py-3.5 sm:px-5">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0 flex-1 space-y-1">
                              <p className="text-ink text-[0.8125rem] font-medium break-words">
                                {docTypeLabel}
                                {document.issuing_country ? (
                                  <span className="text-ink-muted ms-2 font-normal">
                                    {getCountryName(document.issuing_country, locale)}
                                  </span>
                                ) : null}
                              </p>

                              {document.holder_name ? (
                                <p className="text-ink-muted text-[0.75rem] break-words">
                                  {corporateLabels.authorizedPersonLabel}:{' '}
                                  <span className="text-ink font-medium">
                                    {document.holder_name}
                                  </span>
                                </p>
                              ) : null}

                              <SensitiveValue
                                value={document.document_number}
                                label={t('workspace.extra.fleetPeopleDeep.docNumberLower', {
                                  docType: docTypeLabel.toLowerCase(),
                                })}
                              />

                              <p className="text-ink-subtle text-[0.75rem] break-words">
                                {expiry
                                  ? `${describeCompliance(status)} · ${formatDate(expiry, { locale, timeZone: compliance.timeZone })}`
                                  : t('workspace.extra.fleetPeopleDeep.noExpiryRecorded')}
                                {document.license_classes?.length
                                  ? t('workspace.extra.fleetPeopleDeep.classesPrefix', {
                                      classes: document.license_classes.join(', '),
                                    })
                                  : ''}
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5">
                              <DocumentStateBadge state={status.state} />

                              {document.file_path ? (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  leadingIcon={<Download />}
                                  onClick={() => void openFile(document)}
                                >
                                  {t('workspace.extra.fleetPeopleDeep.openBtn')}
                                </Button>
                              ) : canEdit ? (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  leadingIcon={<Paperclip />}
                                  isLoading={upload.isPending && attachTo?.id === document.id}
                                  onClick={() => {
                                    setAttachTo(document)
                                    fileInputRef.current?.click()
                                  }}
                                >
                                  {t('workspace.extra.fleetPeopleDeep.attachScanBtn')}
                                </Button>
                              ) : null}

                              {canEdit && document.file_path ? (
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  leadingIcon={<Upload />}
                                  onClick={() => {
                                    setAttachTo(document)
                                    fileInputRef.current?.click()
                                  }}
                                >
                                  {t('workspace.extra.fleetPeopleDeep.replaceBtn')}
                                </Button>
                              ) : null}

                              {canDelete ? (
                                <button
                                  type="button"
                                  onClick={() => setPendingDelete(document)}
                                  className="text-ink-subtle hover:bg-critical-50 hover:text-critical-600 rounded-md p-1.5 transition-colors"
                                  aria-label={t(
                                    'workspace.extra.fleetPeopleDeep.deleteDocTypeAria',
                                    {
                                      docType: docTypeLabel.toLowerCase(),
                                    },
                                  )}
                                >
                                  <Trash2 className="size-3.5" aria-hidden="true" />
                                </button>
                              ) : null}
                            </div>
                          </div>

                          {document.file_name ? (
                            <p className="text-ink-subtle mt-1.5 flex flex-wrap items-center gap-1.5 text-[0.6875rem] break-all">
                              <FileText className="size-3 shrink-0" aria-hidden="true" />
                              {document.file_name}
                              {document.uploaded_at
                                ? t('workspace.extra.fleetPeopleDeep.addedPrefix', {
                                    date: formatDate(new Date(document.uploaded_at), {
                                      locale,
                                      timeZone: compliance.timeZone,
                                    }),
                                  })
                                : ''}
                            </p>
                          ) : null}
                        </li>
                      )
                    })}
                  </ul>
                </section>
              ))}
          </div>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept={DOCUMENT_MIME_TYPES.join(',')}
          className="sr-only"
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file && attachTo) {
              setError(null)
              upload.mutate(
                { document: attachTo, file },
                {
                  onSuccess: () =>
                    toast.success(t('workspace.extra.fleetPeopleDeep.scanAttachedToast')),
                  onError: (cause) => setError(toErrorMessage(cause)),
                },
              )
            }
            event.target.value = ''
          }}
        />
      </CardBody>

      <AddDocumentDialog
        open={isAdding}
        onOpenChange={setIsAdding}
        organizationId={organizationId}
        customerType={customerType}
        countryCode={countryCode}
        isPending={create.isPending}
        onSubmit={(values) =>
          create.mutate(values, {
            onSuccess: () => {
              setIsAdding(false)
              toast.success(t('workspace.extra.fleetPeopleDeep.docRecordedToast'))
            },
            onError: (cause) => setError(toErrorMessage(cause)),
          })
        }
      />

      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => !open && setPendingDelete(null)}
        title={t('workspace.extra.fleetPeopleDeep.deleteDocTitle')}
        description={t('workspace.extra.fleetPeopleDeep.deleteCustomerDocDesc')}
        confirmLabel={t('workspace.extra.fleetPeopleDeep.deleteDocBtn')}
        isPending={remove.isPending}
        onConfirm={() => {
          if (!pendingDelete) return
          remove.mutate(pendingDelete, {
            onSuccess: () => {
              setPendingDelete(null)
              toast.success(t('workspace.extra.fleetPeopleDeep.docDeletedToast'))
            },
            onError: (cause) => {
              setPendingDelete(null)
              setError(toErrorMessage(cause))
            },
          })
        }}
      />
    </>
  )
}

interface AddDocumentDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  organizationId: string
  customerType: CustomerType
  countryCode: string | null
  isPending: boolean
  onSubmit: (values: CustomerDocumentFormValues) => void
}

function AddDocumentDialog({
  open,
  onOpenChange,
  customerType,
  countryCode,
  isPending,
  onSubmit,
}: AddDocumentDialogProps) {
  const { t, locale: activeLocale } = useAppTranslation()
  const countries = listCountries(activeLocale)
  const docOptions = useMemo(() => getDocumentTypeOptions(countryCode, 'all'), [countryCode])
  const corporateLabels = useMemo(() => getCorporateCustomerLabels(countryCode), [countryCode])
  const defaultDocType = customerType === 'company' ? 'company_registration' : 'passport'

  const {
    control,
    register,
    setValue,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CustomerDocumentFormInput, unknown, CustomerDocumentFormValues>({
    resolver: zodResolver(customerDocumentSchema),
    defaultValues: emptyDocumentForm(defaultDocType),
  })

  const documentType = useWatch({ control, name: 'documentType' })
  const isLicence = documentType === 'driver_license'
  const hasCountryField = documentHasIssuingCountry(documentType, countryCode)
  const hasValidityFields = documentHasValidityDates(documentType, countryCode)
  const showHolderField = customerType === 'company' && documentType !== 'company_registration'

  const submit = handleSubmit((values) => onSubmit(values))

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next)
        if (!next) reset(emptyDocumentForm(defaultDocType))
      }}
    >
      <DialogContent
        title={t('workspace.extra.fleetPeopleDeep.recordIdTitle')}
        description={t('workspace.extra.fleetPeopleDeep.recordIdDesc')}
        footer={
          <>
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={isPending}>
              {t('workspace.extra.fleetPeopleDeep.cancelBtn')}
            </Button>
            <Button variant="primary" onClick={() => void submit()} isLoading={isPending}>
              {t('workspace.extra.fleetPeopleDeep.addDocumentBtn')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className={hasCountryField ? 'grid gap-4 sm:grid-cols-2' : 'grid gap-4'}>
            <Field label={t('workspace.extra.fleetPeopleDeep.docTypeLabel')} required>
              <Select
                options={docOptions}
                {...register('documentType', {
                  onChange: (event: React.ChangeEvent<HTMLSelectElement>) => {
                    const nextType = event.target.value as CustomerDocumentType
                    if (!documentHasIssuingCountry(nextType, countryCode)) {
                      setValue('issuingCountry', '')
                    }
                    if (!documentHasValidityDates(nextType, countryCode)) {
                      setValue('issuedOn', '')
                      setValue('expiresOn', '')
                    }
                    if (nextType !== 'driver_license') {
                      setValue('licenseClasses', '')
                    }
                  },
                })}
              />
            </Field>

            {hasCountryField ? (
              <Field
                label={t('workspace.extra.fleetPeopleDeep.issuingCountryLabel')}
                error={errors.issuingCountry?.message}
              >
                <Select
                  options={[
                    { value: '', label: t('workspace.extra.fleetPeopleDeep.notRecordedOption') },
                    ...countries,
                  ]}
                  {...register('issuingCountry')}
                />
              </Field>
            ) : null}
          </div>

          {showHolderField ? (
            <Field label={corporateLabels.authorizedPersonLabel} error={errors.holderName?.message}>
              <Input
                autoComplete="name"
                placeholder={corporateLabels.authorizedPersonPlaceholder}
                {...register('holderName')}
              />
            </Field>
          ) : null}

          <Field
            label={t('workspace.extra.fleetPeopleDeep.docNumberLabel')}
            error={errors.documentNumber?.message}
            required
          >
            <Input
              autoComplete="off"
              spellCheck={false}
              className="identifier"
              {...register('documentNumber')}
            />
          </Field>

          {hasValidityFields ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label={t('workspace.extra.fleetPeopleDeep.issuedOn')}
                error={errors.issuedOn?.message}
              >
                <Input type="date" {...register('issuedOn')} />
              </Field>

              <Field
                label={t('workspace.extra.fleetPeopleDeep.expiresOn')}
                error={errors.expiresOn?.message}
              >
                <Input type="date" {...register('expiresOn')} />
              </Field>
            </div>
          ) : null}

          {isLicence ? (
            <Field
              label={t('workspace.extra.fleetPeopleDeep.vehicleClassesLabel')}
              error={errors.licenseClasses?.message}
              hint={t('workspace.extra.fleetPeopleDeep.vehicleClassesHint')}
            >
              <Input
                placeholder={t('workspace.extra.fleetPeopleDeep.vehicleClassesPlaceholder')}
                {...register('licenseClasses')}
              />
            </Field>
          ) : null}

          <Field
            label={t('workspace.extra.fleetPeopleDeep.notesLabel')}
            error={errors.notes?.message}
          >
            <Textarea rows={2} {...register('notes')} />
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  )
}
