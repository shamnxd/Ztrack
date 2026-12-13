import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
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
  parseInitialCustomerDocument,
} from '@/features/customers/schemas'
import { useShowArabicFields } from '@/features/workspace/useOrganizationSettings'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { Customer, CustomerDirectoryEntry, CustomerDocument } from '@/types/database'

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
}

/**
 * Lets desk staff create a customer without abandoning the Create Rental flow.
 */
export function QuickCustomerDialog({ open, onOpenChange, onCreated }: QuickCustomerDialogProps) {
  const toast = useToast()
  const showArabicName = useShowArabicFields()
  const createCustomer = useCreateCustomer()
  const attachDocument = useAttachInitialCustomerDocument()
  const [formError, setFormError] = useState<string | null>(null)
  const [savedCustomer, setSavedCustomer] = useState<Customer | null>(null)
  const [documentDraft, setDocumentDraft] = useState<InitialCustomerDocumentDraft>(() =>
    emptyInitialDocumentDraft('driver_license'),
  )
  const [docFieldError, setDocFieldError] = useState<{
    field: keyof InitialCustomerDocumentDraft
    message: string
  } | null>(null)
  const [docFileError, setDocFileError] = useState<string | null>(null)

  const {
    control,
    register,
    reset,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<CustomerFormInput, unknown, CustomerFormValues>({
    resolver: zodResolver(customerSchema),
    defaultValues: emptyCustomerForm(),
  })

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setFormError(null)
      setSavedCustomer(null)
      setDocumentDraft(emptyInitialDocumentDraft('driver_license'))
      setDocFieldError(null)
      setDocFileError(null)
      reset(emptyCustomerForm())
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
        const created = savedCustomer ?? (await createCustomer.mutateAsync(values))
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
              'Customer saved, but scan upload failed',
              `${toErrorMessage(result.uploadError)} You can attach the scan from their profile.`,
            )
          }
        }

        const entry = customerToDirectoryEntry(created, createdDocument)
        toast.success('Customer added', `${created.display_name} selected for this contract.`)
        onCreated(entry)
        handleOpenChange(false)
      } catch (cause) {
        setFormError(toErrorMessage(cause))
      }
    },
    () => setFormError('Check the highlighted fields below.'),
  )

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        title="Add new customer"
        description="Save customer details and immediately assign them to this rental contract."
        size="md"
        footer={
          <>
            <Button
              type="button"
              variant="ghost"
              disabled={isBusy}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" form="quick-customer-form" variant="primary" isLoading={isBusy}>
              Save &amp; select customer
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

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Customer type" required>
              <Select options={CUSTOMER_TYPE_OPTIONS} {...register('customerType')} />
            </Field>
            <Field label="Date of birth" error={errors.dateOfBirth?.message}>
              <Input type="date" {...register('dateOfBirth')} />
            </Field>
          </div>

          {isCompany ? (
            <Field label="Company name" error={errors.companyName?.message} required>
              <Input autoFocus autoComplete="organization" {...register('companyName')} />
            </Field>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="First name" error={errors.firstName?.message} required>
                <Input autoFocus autoComplete="given-name" {...register('firstName')} />
              </Field>
              <Field label="Last name" error={errors.lastName?.message}>
                <Input autoComplete="family-name" {...register('lastName')} />
              </Field>
            </div>
          )}

          {showArabicName ? (
            <Field
              label="Name in Arabic (الاسم بالعربية)"
              error={errors.nameAr?.message}
              hint="Optional. Appears on bilingual rental agreements."
            >
              <Input dir="rtl" placeholder="مثال: أحمد الحارثي" {...register('nameAr')} />
            </Field>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Phone" error={errors.phone?.message}>
              <Input
                type="tel"
                autoComplete="tel"
                placeholder="+91 98765 43210"
                {...register('phone')}
              />
            </Field>
            <Field label="Email" error={errors.email?.message}>
              <Input
                type="email"
                autoComplete="email"
                placeholder="customer@example.com"
                {...register('email')}
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="City" error={errors.city?.message}>
              <Input autoComplete="address-level2" {...register('city')} />
            </Field>
            <Field label="Address" error={errors.addressLine1?.message}>
              <Input autoComplete="address-line1" {...register('addressLine1')} />
            </Field>
          </div>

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
        </form>
      </DialogContent>
    </Dialog>
  )
}
