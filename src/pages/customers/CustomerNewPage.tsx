import { ArrowLeft } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'

import { customerDetailPath, paths } from '@/app/routes/paths'
import { Alert, PageHeader, useToast } from '@/components/ui'
import {
  CustomerForm,
  type InitialCustomerDocumentPayload,
} from '@/features/customers/components/CustomerForm'
import { useAttachInitialCustomerDocument, useCreateCustomer } from '@/features/customers/queries'
import type { CustomerFormValues } from '@/features/customers/schemas'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { Customer, CustomerDocument } from '@/types/database'

export function CustomerNewPage() {
  const { t } = useAppTranslation()
  const navigate = useNavigate()
  const toast = useToast()
  const create = useCreateCustomer()
  const attachDocument = useAttachInitialCustomerDocument()
  const [error, setError] = useState<string | null>(null)
  const [savedCustomer, setSavedCustomer] = useState<Customer | null>(null)
  const [savedDocument, setSavedDocument] = useState<CustomerDocument | null>(null)

  const handleSubmit = async (
    values: CustomerFormValues,
    initialDocument?: InitialCustomerDocumentPayload,
  ) => {
    setError(null)
    try {
      const customer = savedCustomer ?? (await create.mutateAsync(values))
      if (!savedCustomer) {
        setSavedCustomer(customer)
      }

      if (initialDocument) {
        const result = await attachDocument.mutateAsync({
          customerId: customer.id,
          values: initialDocument.values,
          file: initialDocument.file,
          existingDocument: savedDocument,
        })
        setSavedDocument(result.document)

        if (result.uploadError) {
          toast.error(
            'Customer saved, but scan upload failed',
            `${toErrorMessage(result.uploadError)} You can attach the scan from their profile.`,
          )
          void navigate(customerDetailPath(customer.id), { replace: true })
          return
        }
      }

      toast.success(
        'Customer added',
        initialDocument
          ? `${customer.display_name} and identification details are now on file.`
          : `${customer.display_name} is now on file.`,
      )
      void navigate(customerDetailPath(customer.id), { replace: true })
    } catch (cause) {
      setError(toErrorMessage(cause))
    }
  }

  return (
    <div className="mx-auto min-w-0 max-w-4xl space-y-6">
      <div>
        <Link
          to={paths.customers}
          className="text-ink-muted hover:text-ink inline-flex items-center gap-1.5 text-[0.8125rem]"
        >
          <ArrowLeft className="size-3.5 rtl:rotate-180" aria-hidden="true" />
          {t('nav.items.customers')}
        </Link>
      </div>

      <PageHeader
        title={t('workspace.pages.newCustomerTitle')}
        description={t('workspace.pages.newCustomerDesc')}
      />

      {error ? (
        <Alert tone="critical">
          <div className="space-y-1.5">
            <p>{error}</p>
            {savedCustomer ? (
              <p className="text-xs">
                {savedCustomer.display_name} has already been saved. Fix the document details below
                and submit again, or{' '}
                <Link
                  to={customerDetailPath(savedCustomer.id)}
                  className="font-medium underline underline-offset-2"
                >
                  open their profile
                </Link>
                .
              </p>
            ) : null}
          </div>
        </Alert>
      ) : null}

      <CustomerForm
        enableInitialDocument
        submitLabel={t('common.add')}
        isSubmitting={create.isPending || attachDocument.isPending}
        currentCustomerId={savedCustomer?.id}
        onSubmit={(values, initialDocument) => void handleSubmit(values, initialDocument)}
        onCancel={() => void navigate(paths.customers)}
      />
    </div>
  )
}
