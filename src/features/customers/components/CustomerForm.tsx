import { zodResolver } from '@hookform/resolvers/zod'
import { ChevronDown } from 'lucide-react'
import { useMemo, useState } from 'react'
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
import { useAppTranslation } from '@/lib/i18n/i18n'
import { SUPPORTED_LOCALES, listCountries } from '@/lib/i18n/regions'
import { cn } from '@/lib/utils/cn'

import {
  CUSTOMER_TYPE_OPTIONS,
  type CustomerDocumentFormValues,
  type CustomerFormInput,
  type CustomerFormValues,
  type InitialCustomerDocumentDraft,
  customerSchema,
  emptyCustomerForm,
  emptyInitialDocumentDraft,
  parseInitialCustomerDocument,
} from '../schemas'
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
  /** Shows the optional Driving licence & document upload card during creation. */
  enableInitialDocument?: boolean
  onSubmit: (values: CustomerFormValues, initialDocument?: InitialCustomerDocumentPayload) => void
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
  onSubmit,
  onCancel,
}: CustomerFormProps) {
  const { t, locale: activeLocale } = useAppTranslation()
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
  const countries = useMemo(() => listCountries(activeLocale), [activeLocale])

  const {
    control,
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<CustomerFormInput, unknown, CustomerFormValues>({
    resolver: zodResolver(customerSchema),
    defaultValues: defaultValues ?? emptyCustomerForm(),
  })

  const customerType = useWatch({ control, name: 'customerType' })
  const email = useWatch({ control, name: 'email' })
  const phone = useWatch({ control, name: 'phone' })
  const isCompany = customerType === 'company'

  const submit = handleSubmit(
    (values) => {
      const unifiedValues: CustomerFormValues = { ...values, nameAr: null }
      if (docFileError) {
        setFormError(docFileError)
        return
      }
      if (enableInitialDocument) {
        const parsedDoc = parseInitialCustomerDocument(documentDraft)
        if (parsedDoc.kind === 'error') {
          setDocFieldError({ field: parsedDoc.field, message: parsedDoc.message })
          setFormError(parsedDoc.message)
          return
        }
        setDocFieldError(null)
        setFormError(null)
        onSubmit(
          unifiedValues,
          parsedDoc.kind === 'valid'
            ? { values: parsedDoc.values, file: parsedDoc.file }
            : undefined,
        )
        return
      }
      setFormError(null)
      onSubmit(unifiedValues)
    },
    () => {
      setShowMore(true)
      setFormError(t('workspace.extra.fleetPeopleDeep.someFieldsNeedAttention'))
    },
  )

  return (
    <form onSubmit={(event) => void submit(event)} className="space-y-6" noValidate>
      {formError ? <Alert tone="critical">{formError}</Alert> : null}

      {/* Contact details are a hint, never a bar: families and companies
          legitimately share a phone number. */}
      <DuplicateWarning
        email={email ?? ''}
        phone={phone ?? ''}
        documents={
          enableInitialDocument && documentDraft.documentNumber.trim().length >= 2
            ? [
                {
                  document_type: documentDraft.documentType,
                  document_number: documentDraft.documentNumber,
                  issuing_country: documentDraft.issuingCountry || null,
                },
              ]
            : undefined
        }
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

          {isCompany ? (
            <Field
              label={t('workspace.extra.fleetPeopleDeep.companyNameLabel')}
              error={errors.companyName?.message}
              required
            >
              <Input autoFocus autoComplete="organization" {...register('companyName')} />
            </Field>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label={t('workspace.extra.fleetPeopleDeep.firstNameLabel')}
                error={errors.firstName?.message}
                required
              >
                <Input autoFocus autoComplete="given-name" {...register('firstName')} />
              </Field>

              <Field
                label={t('workspace.extra.fleetPeopleDeep.lastNameLabel')}
                error={errors.lastName?.message}
              >
                <Input autoComplete="family-name" {...register('lastName')} />
              </Field>
            </div>
          )}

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
        />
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
          className="w-full justify-between sm:w-auto"
        >
          {showMore
            ? t('workspace.extra.fleetPeopleDeep.hideMoreCustomerDetails')
            : t('workspace.extra.fleetPeopleDeep.showMoreCustomerDetails')}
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
