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
import { useCreateCustomer } from '@/features/customers/queries'
import {
  CUSTOMER_TYPE_OPTIONS,
  customerSchema,
  emptyCustomerForm,
  type CustomerFormInput,
  type CustomerFormValues,
} from '@/features/customers/schemas'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { Customer, CustomerDirectoryEntry } from '@/types/database'

function customerToDirectoryEntry(customer: Customer): CustomerDirectoryEntry {
  return {
    customer_id: customer.id,
    organization_id: customer.organization_id,
    customer_type: customer.customer_type,
    display_name: customer.display_name,
    first_name: customer.first_name,
    last_name: customer.last_name,
    company_name: customer.company_name,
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
    identity_document_count: 0,
    document_count: 0,
    identity_expires_on: null,
    driver_license_id: null,
    driver_license_country: null,
    driver_license_issued_on: null,
    driver_license_expires_on: null,
    driver_license_classes: null,
    has_driver_license: false,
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
  const createCustomer = useCreateCustomer()
  const [formError, setFormError] = useState<string | null>(null)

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
      reset(emptyCustomerForm())
    }
    onOpenChange(nextOpen)
  }

  const customerType = useWatch({ control, name: 'customerType' })
  const email = useWatch({ control, name: 'email' })
  const phone = useWatch({ control, name: 'phone' })
  const isCompany = customerType === 'company'
  const isBusy = isSubmitting || createCustomer.isPending

  const submit = handleSubmit(
    async (values) => {
      setFormError(null)
      try {
        const created = await createCustomer.mutateAsync(values)
        const entry = customerToDirectoryEntry(created)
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

          <DuplicateWarning email={email ?? ''} phone={phone ?? ''} />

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
        </form>
      </DialogContent>
    </Dialog>
  )
}
