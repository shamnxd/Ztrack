import { ArrowLeft } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'

import { customerDetailPath, paths } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import { Alert, Button, Card, CardBody, PageHeader, Skeleton, useToast } from '@/components/ui'
import { CustomerForm } from '@/features/customers/components/CustomerForm'
import { customerToFormInput } from '@/features/customers/components/customer-form-values'
import { useCustomer, useUpdateCustomer } from '@/features/customers/queries'
import type { CustomerFormValues } from '@/features/customers/schemas'
import { toErrorMessage } from '@/lib/supabase/errors'

export function CustomerEditPage() {
  const { customerId } = useParams<{ customerId: string }>()
  const navigate = useNavigate()
  const toast = useToast()

  const customerQuery = useCustomer(customerId)
  const update = useUpdateCustomer(customerId ?? '')
  const [error, setError] = useState<string | null>(null)

  if (customerQuery.isPending) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-72 w-full" />
      </div>
    )
  }

  if (customerQuery.isError || !customerQuery.data) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <Link
          to={customerId ? customerDetailPath(customerId) : paths.customers}
          className="text-ink-muted hover:text-ink inline-flex items-center gap-1.5 text-[0.8125rem]"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Customer profile
        </Link>
        <Card>
          <CardBody>
            <ErrorState
              error={customerQuery.error}
              title="Customer could not be loaded"
              onRetry={() => void customerQuery.refetch()}
            />
            <div className="mt-4">
              <Button variant="secondary" onClick={() => void navigate(paths.customers)}>
                Back to customers
              </Button>
            </div>
          </CardBody>
        </Card>
      </div>
    )
  }

  const customer = customerQuery.data
  const detailUrl = customerDetailPath(customer.customer_id)

  const handleSubmit = (values: CustomerFormValues) => {
    setError(null)
    update.mutate(values, {
      onSuccess: () => {
        toast.success('Customer updated')
        void navigate(detailUrl, { replace: true })
      },
      onError: (cause) => setError(toErrorMessage(cause)),
    })
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <Link
          to={detailUrl}
          className="text-ink-muted hover:text-ink inline-flex items-center gap-1.5 text-[0.8125rem]"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          {customer.display_name}
        </Link>
      </div>

      <PageHeader
        title={`Edit ${customer.display_name}`}
        description="Contracts already signed keep the customer details they were signed with."
      />

      {error ? <Alert tone="critical">{error}</Alert> : null}

      <CustomerForm
        defaultValues={customerToFormInput(customer)}
        submitLabel="Save changes"
        isSubmitting={update.isPending}
        currentCustomerId={customer.customer_id}
        onSubmit={handleSubmit}
        onCancel={() => void navigate(detailUrl)}
      />
    </div>
  )
}
