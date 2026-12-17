import { zodResolver } from '@hookform/resolvers/zod'
import { useMemo, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'

import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  Field,
  Input,
  Select,
  useToast,
} from '@/components/ui'
import { normalizeCustomerFormSubmission } from '@/features/customers/components/customer-form-values'
import { CustomerNameFields } from '@/features/customers/components/CustomerNameFields'
import { DuplicateWarning } from '@/features/customers/components/DuplicateWarning'
import { InitialDocumentSection } from '@/features/customers/components/InitialDocumentSection'
import { useAttachInitialCustomerDocument, useCreateCustomer } from '@/features/customers/queries'
import {
  CUSTOMER_TYPE_OPTIONS,
  type CustomerFormInput,
  type CustomerFormValues,
  type InitialCustomerDocumentDraft,
  customerSchema,
  emptyCustomerForm,
  emptyInitialDocumentDraft,
  hasInitialDocumentInput,
  parseInitialCustomerDocument,
} from '@/features/customers/schemas'
import { useOrganization, usePlanFeature } from '@/features/workspace/workspace-context'
import { listCountries, resolveDefaultCountryCode } from '@/lib/i18n/regions'
import { toErrorMessage } from '@/lib/supabase/errors'
import { useAppTranslation } from '@/lib/i18n/i18n'
import type {
  Customer,
  CustomerDirectoryEntry,
  CustomerDocument,
  CustomerType,
} from '@/types/database'

function customerToDirectoryEntry(
  customer: Customer,
  document?: CustomerDocument | null,
): CustomerDirectoryEntry {
  const isLicence = document?.document_type === 'driver_license'
  return {
    customer_id: customer.id,
    organization_id: customer.organization_id,
    customer_type: customer.customer_type,
    display_name: customer.display_name,
    first_name: customer.first_name,
    last_name: customer.last_name,
    company_name: customer.company_name,
    name_ar: customer.name_ar ?? null,
    email: customer.email,
    phone: customer.phone,
    secondary_phone: customer.secondary_phone,
    date_of_birth: customer.date_of_birth,
    nationality_country_code: customer.nationality_country_code,
    country_code: customer.country_code,
    city: customer.city,
    region: customer.region,
    postal_code: customer.postal_code,
    address_line1: customer.address_line1,
    address_line2: customer.address_line2,
    preferred_locale: customer.preferred_locale,
    notes: customer.notes,
    created_at: customer.created_at,
    updated_at: customer.updated_at,
    archived_at: customer.archived_at,
    identity_document_count: document && !isLicence ? 1 : 0,
    document_count: document ? 1 : 0,
    identity_expires_on: document && !isLicence ? document.expires_on : null,
    driver_license_id: isLicence ? document.id : null,
    driver_license_country: isLicence ? document.issuing_country : null,
    driver_license_issued_on: isLicence ? document.issued_on : null,
    driver_license_expires_on: isLicence ? document.expires_on : null,
    driver_license_classes: isLicence ? document.license_classes : null,
    has_driver_license: isLicence,
    rental_count: 0,
    first_rental_at: null,
    last_rental_ends_at: null,
    active_rental_id: null,
    active_rental_reference: null,
    active_rental_ends_at: null,
    upcoming_rental_id: null,
    upcoming_rental_reference: null,
    upcoming_rental_starts_at: null,
    outstanding_currency_count: 0,
    outstanding_minor: null,
    outstanding_currency: null,
  }
}

export interface QuickCustomerDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: (customer: CustomerDirectoryEntry) => void
  defaultCustomerType?: CustomerType
  hideInitialDocument?: boolean
}

/**
 * Lets desk staff create a customer without abandoning the current workflow (rental or invoice).
 */
export function QuickCustomerDialog({
  open,
  onOpenChange,
  onCreated,
  defaultCustomerType = 'individual',
  hideInitialDocument = false,
}: QuickCustomerDialogProps) {
  const { t, locale: activeLocale } = useAppTranslation()
  const organization = useOrganization()
  const bilingualNames = usePlanFeature('bilingual_arabic_agreement')
  const toast = useToast()
  const createCustomer = useCreateCustomer()
  const attachDocument = useAttachInitialCustomerDocument()
  const locale = activeLocale || organization.locale
  const countries = useMemo(() => listCountries(locale), [locale])
  const defaultCountryCode = useMemo(
    () =>
      resolveDefaultCountryCode({
        countryCode: organization.country_code,
        timeZone: organization.time_zone,
        locale,
      }),
    [organization.country_code, organization.time_zone, locale],
  )
  const buildDefaultCustomerForm = (): CustomerFormInput => ({
    ...emptyCustomerForm(),
    customerType: defaultCustomerType,
    nationalityCountryCode: defaultCustomerType === 'company' ? '' : defaultCountryCode,
  })
  const buildDefaultDocumentDraft = () =>
    emptyInitialDocumentDraft(
      defaultCustomerType === 'company' ? 'other' : 'driver_license',
      defaultCustomerType === 'company' ? '' : defaultCountryCode,
    )

  const [formError, setFormError] = useState<string | null>(null)
  const [savedCustomer, setSavedCustomer] = useState<Customer | null>(null)
  const [documentDraft, setDocumentDraft] =
    useState<InitialCustomerDocumentDraft>(buildDefaultDocumentDraft)
  const [docFieldError, setDocFieldError] = useState<{
    field: keyof InitialCustomerDocumentDraft
    message: string
  } | null>(null)
  const [docFileError, setDocFileError] = useState<string | null>(null)

  const {
    control,
    register,
    reset,
    setValue,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<CustomerFormInput, unknown, CustomerFormValues>({
    resolver: zodResolver(customerSchema),
    defaultValues: buildDefaultCustomerForm(),
  })

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setFormError(null)
      setSavedCustomer(null)
      setDocumentDraft(buildDefaultDocumentDraft())
      setDocFieldError(null)
      setDocFileError(null)
      reset(buildDefaultCustomerForm())
    }
    onOpenChange(nextOpen)
  }

  const customerType = useWatch({ control, name: 'customerType' })
  const email = useWatch({ control, name: 'email' })
  const phone = useWatch({ control, name: 'phone' })
  const isCompany = customerType === 'company'
  const isBusy = isSubmitting || createCustomer.isPending || attachDocument.isPending

  const submit = handleSubmit(
    async (values) => {
      if (docFileError) {
        setFormError(docFileError)
        return
      }
      const parsedDoc = parseInitialCustomerDocument(documentDraft)
      if (parsedDoc.kind === 'error') {
        setDocFieldError({ field: parsedDoc.field, message: parsedDoc.message })
        setFormError(parsedDoc.message)
        return
      }
      setDocFieldError(null)
      setFormError(null)

      try {
        const sanitized = normalizeCustomerFormSubmission(
          values.customerType === 'company'
            ? { ...values, dateOfBirth: null, nationalityCountryCode: null }
            : values,
          bilingualNames,
        )
        const created = savedCustomer ?? (await createCustomer.mutateAsync(sanitized))
        if (!savedCustomer) setSavedCustomer(created)

        let createdDocument: CustomerDocument | null = null
        if (parsedDoc.kind === 'valid') {
          const result = await attachDocument.mutateAsync({
            customerId: created.id,
            values: parsedDoc.values,
            file: parsedDoc.file,
          })
          createdDocument = result.document
          if (result.uploadError) {
            toast.error(
              t('workspace.extra.rentalOps.customerSavedScanFailed'),
              t('workspace.extra.rentalOps.attachScanLater', {
                message: toErrorMessage(result.uploadError),
              }),
            )
          }
        }

        const entry = customerToDirectoryEntry(created, createdDocument)
        toast.success(
          t('workspace.extra.rentalOps.customerAddedToast'),
          t('workspace.extra.rentalOps.selectedForContractBody', {
            name: created.display_name,
          }),
        )
        onCreated(entry)
        handleOpenChange(false)
      } catch (cause) {
        setFormError(toErrorMessage(cause))
      }
    },
    () => setFormError(t('workspace.extra.rentalOps.checkHighlightedFields')),
  )

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        title={t('workspace.extra.rentalOps.addNewCustomerTitle')}
        description={t('workspace.extra.rentalOps.addNewCustomerDesc')}
        size="md"
        footer={
          <>
            <Button
              type="button"
              variant="ghost"
              disabled={isBusy}
              onClick={() => handleOpenChange(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" form="quick-customer-form" variant="primary" isLoading={isBusy}>
              {t('workspace.extra.rentalOps.saveAndSelectCustomer')}
            </Button>
          </>
        }
      >
        <form
          id="quick-customer-form"
          onSubmit={(event) => void submit(event)}
          className="space-y-4"
          noValidate
        >
          {formError ? <Alert tone="critical">{formError}</Alert> : null}

          <DuplicateWarning
            email={email ?? ''}
            phone={phone ?? ''}
            documents={
              documentDraft.documentNumber.trim().length >= 2
                ? [
                    {
                      document_type: documentDraft.documentType,
                      document_number: documentDraft.documentNumber,
                      issuing_country: documentDraft.issuingCountry || null,
                    },
                  ]
                : undefined
            }
            excludeCustomerId={savedCustomer?.id}
          />

          <div className={isCompany ? 'grid gap-4 sm:grid-cols-2' : 'grid gap-4 sm:grid-cols-3'}>
            <Field label={t('workspace.extra.rentalOps.customerType')} required>
              <Select
                options={CUSTOMER_TYPE_OPTIONS}
                {...register('customerType', {
                  onChange: (event: React.ChangeEvent<HTMLSelectElement>) => {
                    const nextType = event.target.value as CustomerType
                    if (nextType === 'company') {
                      setValue('dateOfBirth', '')
                      setValue('nationalityCountryCode', '')
                      if (!hasInitialDocumentInput(documentDraft)) {
                        setDocumentDraft(emptyInitialDocumentDraft('other', ''))
                      }
                    } else {
                      setValue('nationalityCountryCode', defaultCountryCode)
                      if (!hasInitialDocumentInput(documentDraft)) {
                        setDocumentDraft(
                          emptyInitialDocumentDraft('driver_license', defaultCountryCode),
                        )
                      }
                    }
                  },
                })}
              />
            </Field>
            {!isCompany ? (
              <>
                <Field
                  label={t('workspace.extra.rentalOps.dateOfBirth')}
                  error={errors.dateOfBirth?.message}
                >
                  <Input type="date" {...register('dateOfBirth')} />
                </Field>
                <Field
                  label={t('workspace.extra.fleetPeopleDeep.nationalityLabel')}
                  error={errors.nationalityCountryCode?.message}
                >
                  <Select
                    options={[
                      { value: '', label: t('workspace.extra.fleetPeopleDeep.notRecordedOption') },
                      ...countries,
                    ]}
                    {...register('nationalityCountryCode')}
                  />
                </Field>
              </>
            ) : null}
          </div>

          <CustomerNameFields
            bilingualNames={bilingualNames}
            isCompany={isCompany}
            register={register}
            errors={errors}
          />

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('workspace.extra.rentalOps.phoneLabel')} error={errors.phone?.message}>
              <Input
                type="tel"
                autoComplete="tel"
                placeholder="+91 98765 43210"
                {...register('phone')}
              />
            </Field>
            <Field label={t('workspace.extra.rentalOps.emailLabel')} error={errors.email?.message}>
              <Input
                type="email"
                autoComplete="email"
                placeholder="customer@example.com"
                {...register('email')}
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('workspace.extra.rentalOps.cityLabel')} error={errors.city?.message}>
              <Input autoComplete="address-level2" {...register('city')} />
            </Field>
            <Field
              label={t('workspace.extra.rentalOps.addressLabel')}
              error={errors.addressLine1?.message}
            >
              <Input autoComplete="address-line1" {...register('addressLine1')} />
            </Field>
          </div>

          {!hideInitialDocument ? (
            <InitialDocumentSection
              compact
              draft={documentDraft}
              onChange={(next) => {
                setDocFieldError(null)
                setDocumentDraft(next)
              }}
              fieldError={docFieldError}
              fileError={docFileError}
              onFileError={setDocFileError}
              disabled={isBusy}
            />
          ) : null}
        </form>
      </DialogContent>
    </Dialog>
  )
}
