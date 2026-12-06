import { ArrowLeft } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'

import { paths, vehicleDetailPath } from '@/app/routes/paths'
import { ErrorState } from '@/components/feedback/ErrorState'
import { Alert, Button, Card, CardBody, PageHeader, Skeleton, useToast } from '@/components/ui'
import { VehicleForm } from '@/features/vehicles/components/VehicleForm'
import { vehicleToFormInput } from '@/features/vehicles/components/vehicle-form-values'
import { useUpdateVehicle, useVehicle } from '@/features/vehicles/queries'
import type { VehicleFormValues } from '@/features/vehicles/schemas'
import { toErrorMessage } from '@/lib/supabase/errors'

export function VehicleEditPage() {
  const { vehicleId } = useParams<{ vehicleId: string }>()
  const navigate = useNavigate()
  const toast = useToast()

  const vehicleQuery = useVehicle(vehicleId)
  const update = useUpdateVehicle(vehicleId ?? '')
  const [error, setError] = useState<string | null>(null)

  if (vehicleQuery.isPending) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-72 w-full" />
      </div>
    )
  }

  if (vehicleQuery.isError || !vehicleQuery.data) {
    return (
      <div className="mx-auto max-w-4xl space-y-6">
        <Link
          to={vehicleId ? vehicleDetailPath(vehicleId) : paths.vehicles}
          className="text-ink-muted hover:text-ink inline-flex items-center gap-1.5 text-[0.8125rem]"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Vehicle detail
        </Link>
        <Card>
          <CardBody>
            <ErrorState
              error={vehicleQuery.error}
              title="Vehicle could not be loaded"
              onRetry={() => void vehicleQuery.refetch()}
            />
            <div className="mt-4">
              <Button variant="secondary" onClick={() => void navigate(paths.vehicles)}>
                Back to fleet
              </Button>
            </div>
          </CardBody>
        </Card>
      </div>
    )
  }

  const vehicle = vehicleQuery.data
  const detailUrl = vehicleDetailPath(vehicle.vehicle_id)

  const handleSubmit = (values: VehicleFormValues) => {
    setError(null)
    update.mutate(values, {
      onSuccess: () => {
        toast.success('Vehicle updated', `${values.make} ${values.model} saved.`)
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
          {vehicle.make} {vehicle.model}
        </Link>
      </div>

      <PageHeader
        title={`Edit ${vehicle.make} ${vehicle.model}`}
        description="Changes apply to the fleet immediately. Past contracts keep the figures they were signed with."
      />

      {error ? <Alert tone="critical">{error}</Alert> : null}

      <VehicleForm
        currency={vehicle.currency}
        defaultValues={vehicleToFormInput(vehicle)}
        submitLabel="Save changes"
        isSubmitting={update.isPending}
        onSubmit={handleSubmit}
        onCancel={() => void navigate(detailUrl)}
      />
    </div>
  )
}
