import { zodResolver } from '@hookform/resolvers/zod'
import { ChevronDown } from 'lucide-react'
import { useContext, useMemo, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'

import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  Select,
  Textarea,
} from '@/components/ui'
import { WorkspaceContext, usePlanFeature } from '@/features/workspace/workspace-context'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { SUPPORTED_LOCALES, listCountries } from '@/lib/i18n/regions'
import { cn } from '@/lib/utils/cn'

import {
  getCorporateCustomerLabels,
  getDocumentTypeOptions,
  resolveCustomerRegionPreset,
} from '../identity'

import {
  CUSTOMER_TYPE_OPTIONS,
  type CustomerDocumentFormValues,
  type CustomerFormInput,
  type CustomerFormValues,
  type InitialCustomerDocumentDraft,
  customerSchema,
  emptyInitialDocumentDraft,
  parseInitialCustomerDocument,
} from '../schemas'
import {
  normalizeCustomerFormSubmission,
  prepareCustomerFormDefaults,
} from './customer-form-values'
import { CustomerNameFields } from './CustomerNameFields'
import { DuplicateWarning } from './DuplicateWarning'
import { InitialDocumentSection } from './InitialDocumentSection'

export interface InitialCustomerDocumentPayload {
  readonly values: CustomerDocumentFormValues
  readonly file: File | null
}

export interface CustomerFormProps {
  defaultValues?: CustomerFormInput
  submitLabel: string
  isSubmitting?: boolean
  /** Excluded from duplicate checks when editing, so a record cannot match itself. */
  currentCustomerId?: string
  /** Shows the optional Driving licence & document upload card(s) during creation. */
  enableInitialDocument?: boolean
  /** Optional agency country code override (falls back to active organization country). */
  countryCode?: string | null
  onSubmit: (
    values: CustomerFormValues,
    initialDocument?: InitialCustomerDocumentPayload,
    additionalDocuments?: readonly InitialCustomerDocumentPayload[],
  ) => void
  onCancel: () => void
}

/**
 * The one customer form, used to add and to edit.
 *
 * Grouped the way a person is described rather than in column order, and
 * deliberately short: identification is not collected here. A customer is often
 * created before their passport is in hand — at the phone, taking a booking —
 * and a form that demands documents would make that impossible. Documents are
 * added on the profile, where a scan can be attached at the same time.
 */
export function CustomerForm({
  defaultValues,
  submitLabel,
  isSubmitting = false,
  currentCustomerId,
  enableInitialDocument = false,
  countryCode: countryCodeProp,
  onSubmit,
  onCancel,
}: CustomerFormProps) {
  const { t, locale: activeLocale } = useAppTranslation()
  const workspace = useContext(WorkspaceContext)
  const resolvedCountryCode = countryCodeProp ?? workspace?.organization?.country_code ?? null
  const regionPreset = resolveCustomerRegionPreset(resolvedCountryCode)
  const corporateLabels = useMemo(
    () => getCorporateCustomerLabels(resolvedCountryCode),
    [resolvedCountryCode],
  )
  const personDocOptions = useMemo(
    () => getDocumentTypeOptions(resolvedCountryCode, 'person'),
    [resolvedCountryCode],
  )
  const bilingualNames = usePlanFeature('bilingual_arabic_agreement')
  const [formError, setFormError] = useState<string | null>(null)
  const [showMore, setShowMore] = useState(() => Boolean(defaultValues))
  const [documentDraft, setDocumentDraft] = useState<InitialCustomerDocumentDraft>(() =>
    emptyInitialDocumentDraft('driver_license'),
  )
  const [docFieldError, setDocFieldError] = useState<{
    field: keyof InitialCustomerDocumentDraft
    message: string
  } | null>(null)
  const [docFileError, setDocFileError] = useState<string | null>(null)

  const [crDraft, setCrDraft] = useState<InitialCustomerDocumentDraft>(() =>
    emptyInitialDocumentDraft('company_registration', resolvedCountryCode ?? ''),
  )
  const [crFieldError, setCrFieldError] = useState<{
    field: keyof InitialCustomerDocumentDraft
    message: string
  } | null>(null)
  const [crFileError, setCrFileError] = useState<string | null>(null)

  const [authorizedDraft, setAuthorizedDraft] = useState<InitialCustomerDocumentDraft>(() =>
    emptyInitialDocumentDraft(
      regionPreset === 'gcc' ? 'national_id' : 'driver_license',
      resolvedCountryCode ?? '',
    ),
  )
  const [authorizedFieldError, setAuthorizedFieldError] = useState<{
    field: keyof InitialCustomerDocumentDraft
    message: string
  } | null>(null)
  const [authorizedFileError, setAuthorizedFileError] = useState<string | null>(null)

  const countries = useMemo(() => listCountries(activeLocale), [activeLocale])

  const {
    control,
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<CustomerFormInput, unknown, CustomerFormValues>({
    resolver: zodResolver(customerSchema),
    defaultValues: prepareCustomerFormDefaults(defaultValues, bilingualNames),
  })

  const customerType = useWatch({ control, name: 'customerType' })
  const email = useWatch({ control, name: 'email' })
  const phone = useWatch({ control, name: 'phone' })
  const isCompany = customerType === 'company'

  const submit = handleSubmit(
    (values) => {
      const normalizedValues = normalizeCustomerFormSubmission(values, bilingualNames)
      if (!enableInitialDocument) {
        setFormError(null)
        onSubmit(normalizedValues)
        return
      }

      if (normalizedValues.customerType === 'company') {
        if (crFileError || authorizedFileError) {
          setFormError(crFileError ?? authorizedFileError)
          return
        }
        const parsedCr = parseInitialCustomerDocument(crDraft, resolvedCountryCode)
        if (parsedCr.kind === 'error') {
          setCrFieldError({ field: parsedCr.field, message: parsedCr.message })
          setFormError(parsedCr.message)
          return
        }
        const parsedAuthorized = parseInitialCustomerDocument(authorizedDraft, resolvedCountryCode)
        if (parsedAuthorized.kind === 'error') {
          setAuthorizedFieldError({
            field: parsedAuthorized.field,
            message: parsedAuthorized.message,
          })
          setFormError(parsedAuthorized.message)
          return
        }

        setCrFieldError(null)
        setAuthorizedFieldError(null)
        setFormError(null)
        const payloads: InitialCustomerDocumentPayload[] = []
        if (parsedCr.kind === 'valid') {
          payloads.push({ values: parsedCr.values, file: parsedCr.file })
        }
        if (parsedAuthorized.kind === 'valid') {
          payloads.push({ values: parsedAuthorized.values, file: parsedAuthorized.file })
        }
        onSubmit(normalizedValues, payloads[0], payloads.length > 1 ? payloads.slice(1) : undefined)
        return
      }

      if (docFileError) {
        setFormError(docFileError)
        return
      }
      const parsedDoc = parseInitialCustomerDocument(documentDraft, resolvedCountryCode)
      if (parsedDoc.kind === 'error') {
        setDocFieldError({ field: parsedDoc.field, message: parsedDoc.message })
        setFormError(parsedDoc.message)
        return
      }
      setDocFieldError(null)
      setFormError(null)
      onSubmit(
        normalizedValues,
        parsedDoc.kind === 'valid' ? { values: parsedDoc.values, file: parsedDoc.file } : undefined,
      )
    },
    () => {
      setShowMore(true)
      setFormError(t('workspace.extra.fleetPeopleDeep.someFieldsNeedAttention'))
    },
  )

  const duplicateProbeDocs = enableInitialDocument
    ? (isCompany ? [crDraft, authorizedDraft] : [documentDraft])
        .filter((draft) => draft.documentNumber.trim().length >= 2)
        .map((draft) => ({
          document_type: draft.documentType,
          document_number: draft.documentNumber,
          issuing_country: draft.issuingCountry || null,
        }))
    : []

  return (
    <form onSubmit={(event) => void submit(event)} className="min-w-0 space-y-6" noValidate>
      {formError ? <Alert tone="critical">{formError}</Alert> : null}

      {/* Contact details are a hint, never a bar: families and companies
          legitimately share a phone number. */}
      <DuplicateWarning
        email={email ?? ''}
        phone={phone ?? ''}
        documents={duplicateProbeDocs.length > 0 ? duplicateProbeDocs : undefined}
        excludeCustomerId={currentCustomerId}
      />

      <Card>
        <CardHeader
          title={t('workspace.extra.peopleAndSettingsUi.personalInfo')}
          description={t('workspace.extra.peopleAndSettingsUi.personalInfoDesc')}
        />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label={t('workspace.extra.peopleAndSettingsUi.customerType')} required>
              <Select options={CUSTOMER_TYPE_OPTIONS} {...register('customerType')} />
            </Field>
          </div>

          <CustomerNameFields
            bilingualNames={bilingualNames}
            isCompany={isCompany}
            register={register}
            errors={errors}
          />

          {isCompany ? (
            <Field
              label={corporateLabels.taxIdentifierLabel}
              error={errors.taxIdentifier?.message}
              hint={corporateLabels.taxIdentifierHint}
            >
              <Input
                autoComplete="off"
                spellCheck={false}
                className="identifier"
                placeholder={corporateLabels.taxIdentifierPlaceholder}
                {...register('taxIdentifier')}
              />
            </Field>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('workspace.settingsGeneral.phone')} error={errors.phone?.message}>
              <Input type="tel" autoComplete="tel" {...register('phone')} />
            </Field>

            <Field label={t('workspace.settingsGeneral.email')} error={errors.email?.message}>
              <Input type="email" autoComplete="email" {...register('email')} />
            </Field>
          </div>
        </CardBody>
      </Card>

      {enableInitialDocument ? (
        isCompany ? (
          <>
            <InitialDocumentSection
              draft={crDraft}
              onChange={(next) => {
                setCrFieldError(null)
                setCrDraft(next)
              }}
              fieldError={crFieldError}
              fileError={crFileError}
              onFileError={setCrFileError}
              disabled={isSubmitting}
              title={corporateLabels.crCardTitle}
              description={corporateLabels.crCardDescription}
              numberLabel={corporateLabels.crNumberLabel}
              numberPlaceholder={corporateLabels.crNumberPlaceholder}
              hideTypeSelect
              countryCode={resolvedCountryCode}
            />

            <InitialDocumentSection
              draft={authorizedDraft}
              onChange={(next) => {
                setAuthorizedFieldError(null)
                setAuthorizedDraft(next)
              }}
              fieldError={authorizedFieldError}
              fileError={authorizedFileError}
              onFileError={setAuthorizedFileError}
              disabled={isSubmitting}
              title={corporateLabels.authorizedCardTitle}
              description={corporateLabels.authorizedCardDescription}
              documentTypeOptions={personDocOptions}
              showHolderName
              holderNameLabel={corporateLabels.authorizedPersonLabel}
              holderNamePlaceholder={corporateLabels.authorizedPersonPlaceholder}
              countryCode={resolvedCountryCode}
            />
          </>
        ) : (
          <InitialDocumentSection
            draft={documentDraft}
            onChange={(next) => {
              setDocFieldError(null)
              setDocumentDraft(next)
            }}
            fieldError={docFieldError}
            fileError={docFileError}
            onFileError={setDocFileError}
            disabled={isSubmitting}
            documentTypeOptions={personDocOptions}
            countryCode={resolvedCountryCode}
          />
        )
      ) : null}

      <div>
        <Button
          type="button"
          variant="secondary"
          aria-expanded={showMore}
          onClick={() => setShowMore((open) => !open)}
          trailingIcon={
            <ChevronDown
              className={cn('size-4 transition-transform', showMore && 'rotate-180')}
              aria-hidden="true"
            />
          }
          className="h-auto min-h-11 w-full justify-between py-2 text-start whitespace-normal sm:h-9 sm:min-h-0 sm:w-auto sm:py-0 sm:whitespace-nowrap"
        >
          <span className="min-w-0 flex-1 sm:flex-none">
            {showMore
              ? t('workspace.extra.fleetPeopleDeep.hideMoreCustomerDetails')
              : t('workspace.extra.fleetPeopleDeep.showMoreCustomerDetails')}
          </span>
        </Button>
      </div>

      {showMore ? (
        <>
          <Card>
            <CardHeader
              title={t('workspace.extra.fleetPeopleDeep.additionalDetailsTitle')}
              description={t('workspace.extra.fleetPeopleDeep.additionalDetailsDesc')}
            />
            <CardBody className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Field
                  label={t('workspace.extra.fleetPeopleDeep.dateOfBirthLabel')}
                  error={errors.dateOfBirth?.message}
                >
                  <Input type="date" {...register('dateOfBirth')} />
                </Field>

                <Field
                  label={t('workspace.extra.fleetPeopleDeep.nationalityLabel')}
                  error={errors.nationalityCountryCode?.message}
                  hint={t('workspace.extra.fleetPeopleDeep.nationalityHint')}
                >
                  <Select
                    options={[
                      { value: '', label: t('workspace.extra.fleetPeopleDeep.notRecordedOption') },
                      ...countries,
                    ]}
                    {...register('nationalityCountryCode')}
                  />
                </Field>

                <Field
                  label={t('workspace.extra.fleetPeopleDeep.preferredLanguageLabel')}
                  error={errors.preferredLocale?.message}
                >
                  <Select
                    options={[
                      { value: '', label: t('workspace.extra.fleetPeopleDeep.notRecordedOption') },
                      ...SUPPORTED_LOCALES.map((locale) => ({ ...locale })),
                    ]}
                    {...register('preferredLocale')}
                  />
                </Field>

                <Field
                  label={t('workspace.extra.fleetPeopleDeep.secondPhoneLabel')}
                  error={errors.secondaryPhone?.message}
                  hint={t('workspace.extra.fleetPeopleDeep.secondPhoneHint')}
                >
                  <Input type="tel" {...register('secondaryPhone')} />
                </Field>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title={t('workspace.extra.fleetPeopleDeep.addressTitle')}
              description={t('workspace.extra.fleetPeopleDeep.addressContractHint')}
            />
            <CardBody className="space-y-4">
              <Field
                label={t('workspace.extra.fleetPeopleDeep.addressLine1Label')}
                error={errors.addressLine1?.message}
              >
                <Input autoComplete="address-line1" {...register('addressLine1')} />
              </Field>

              <Field
                label={t('workspace.extra.fleetPeopleDeep.addressLine2Label')}
                error={errors.addressLine2?.message}
              >
                <Input autoComplete="address-line2" {...register('addressLine2')} />
              </Field>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Field
                  label={t('workspace.extra.fleetPeopleDeep.cityLabel')}
                  error={errors.city?.message}
                >
                  <Input autoComplete="address-level2" {...register('city')} />
                </Field>

                {/* "Region" rather than "State": most of the world does not have
                    states, and a US-shaped form is wrong nearly everywhere. */}
                <Field
                  label={t('workspace.extra.fleetPeopleDeep.regionLabel')}
                  error={errors.region?.message}
                >
                  <Input autoComplete="address-level1" {...register('region')} />
                </Field>

                <Field
                  label={t('workspace.extra.fleetPeopleDeep.postalCodeLabel')}
                  error={errors.postalCode?.message}
                >
                  <Input autoComplete="postal-code" {...register('postalCode')} />
                </Field>

                <Field
                  label={t('workspace.extra.fleetPeopleDeep.countryLabel')}
                  error={errors.countryCode?.message}
                >
                  <Select
                    options={[
                      { value: '', label: t('workspace.extra.fleetPeopleDeep.notRecordedOption') },
                      ...countries,
                    ]}
                    {...register('countryCode')}
                  />
                </Field>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title={t('workspace.extra.fleetPeopleDeep.internalNotesTitle')}
              description={t('workspace.extra.fleetPeopleDeep.internalNotesCustomerDesc')}
            />
            <CardBody>
              <Field
                label={t('workspace.extra.fleetPeopleDeep.notesLabel')}
                hideLabel
                error={errors.notes?.message}
              >
                <Textarea
                  rows={3}
                  placeholder={t('workspace.extra.fleetPeopleDeep.customerNotesPlaceholder')}
                  {...register('notes')}
                />
              </Field>
            </CardBody>
          </Card>
        </>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="ghost" onClick={onCancel} disabled={isSubmitting}>
          {t('workspace.extra.fleetPeopleDeep.cancelBtn')}
        </Button>
        <Button type="submit" variant="primary" isLoading={isSubmitting}>
          {submitLabel}
        </Button>
      </div>
    </form>
  )
}
