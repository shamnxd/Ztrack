import { zodResolver } from '@hookform/resolvers/zod'
import { ChevronDown } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'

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
import { useDistanceUnit } from '@/features/workspace/useOrganizationSettings'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatCurrencyZeroPlaceholder, getCurrencySymbol } from '@/lib/money/money'
import { cn } from '@/lib/utils/cn'

import {
  FUEL_TYPE_OPTIONS,
  TRANSMISSION_OPTIONS,
  VEHICLE_STATUS_OPTIONS,
  buildVehicleSchema,
  emptyVehicleForm,
  type VehicleFormInput,
  type VehicleFormValues,
} from '../schemas'

export interface VehicleFormProps {
  currency: string
  defaultValues?: VehicleFormInput
  submitLabel: string
  isSubmitting?: boolean
  onSubmit: (values: VehicleFormValues) => void
  onCancel: () => void
}

/**
 * The one vehicle form, used to add and to edit.
 *
 * Grouped the way an agency thinks about a car — what it is, how it is hired
 * out, and what paperwork it carries — rather than in database column order.
 * Compliance dates sit last because they are the fields most often filled in
 * later, and nothing in that section is required to save a vehicle.
 */
export function VehicleForm({
  currency,
  defaultValues,
  submitLabel,
  isSubmitting = false,
  onSubmit,
  onCancel,
}: VehicleFormProps) {
  const { t, locale } = useAppTranslation()
  const distanceUnit = useDistanceUnit()
  const [formError, setFormError] = useState<string | null>(null)
  const [showMore, setShowMore] = useState(() => Boolean(defaultValues))
  const schema = useMemo(() => buildVehicleSchema(currency), [currency])

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<VehicleFormInput, unknown, VehicleFormValues>({
    resolver: zodResolver(schema),
    defaultValues: defaultValues ?? emptyVehicleForm(currency),
  })

  const submit = handleSubmit(
    (values) => {
      setFormError(null)
      onSubmit(values)
    },
    () => {
      setShowMore(true)
      setFormError('Some fields need attention. Check the highlighted entries below.')
    },
  )

  return (
    <form onSubmit={(event) => void submit(event)} className="space-y-6" noValidate>
      {formError ? <Alert tone="critical">{formError}</Alert> : null}

      <Card>
        <CardHeader
          title="Identity"
          description="How this vehicle is identified on contracts and at the counter."
        />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Make" error={errors.make?.message} required>
              <Input autoFocus placeholder="Renault" {...register('make')} />
            </Field>

            <Field label="Model" error={errors.model?.message} required>
              <Input placeholder="Clio" {...register('model')} />
            </Field>

            <Field
              label="Registration plate"
              error={errors.registrationPlate?.message}
              hint="Stored as typed, matched without spacing or case."
              required
            >
              <Input
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                className="identifier"
                {...register('registrationPlate')}
              />
            </Field>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Hire and condition" description="What it costs and where it stands." />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field
              label="Daily rate"
              error={errors.dailyRate?.message}
              hint={`In ${currency}.`}
              required
            >
              <Input
                inputMode="decimal"
                prefix={getCurrencySymbol(currency, locale)}
                className="tabular-nums"
                placeholder={formatCurrencyZeroPlaceholder(currency)}
                {...register('dailyRate')}
              />
            </Field>

            <Field label="Odometer" error={errors.odometer?.message} required>
              <Input inputMode="numeric" suffix={distanceUnit} {...register('odometer')} />
            </Field>

            <Field
              label="Status"
              error={errors.status?.message}
              hint="Rented and reserved are set by contracts."
              required
            >
              <Select options={VEHICLE_STATUS_OPTIONS} {...register('status')} />
            </Field>
          </div>
        </CardBody>
      </Card>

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
            ? t('workspace.extra.fleetOpsUi.hideMoreDetails')
            : t('workspace.extra.fleetOpsUi.moreVehicleDetails')}
        </Button>
      </div>

      {showMore ? (
        <>
          <Card>
            <CardHeader
              title={t('workspace.extra.fleetOpsUi.specifications')}
              description={t('workspace.extra.fleetOpsUi.specificationsDesc')}
            />
            <CardBody className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <Field
                  label={t('workspace.extra.fleetOpsUi.modelYear')}
                  error={errors.modelYear?.message}
                >
                  <Input
                    inputMode="numeric"
                    placeholder="2023"
                    className="tabular-nums"
                    {...register('modelYear')}
                  />
                </Field>

                <Field
                  label={t('workspace.extra.fleetOpsUi.vinChassis')}
                  error={errors.vin?.message}
                  hint={t('workspace.extra.fleetOpsUi.vinHint')}
                >
                  <Input
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    className="identifier"
                    {...register('vin')}
                  />
                </Field>

                <Field label={t('workspace.extra.fleetOpsUi.colour')} error={errors.color?.message}>
                  <Input placeholder="White" {...register('color')} />
                </Field>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Field
                  label={t('workspace.extra.fleetOpsUi.category')}
                  error={errors.category?.message}
                  hint="Economy, SUV, Van…"
                >
                  <Input {...register('category')} />
                </Field>

                <Field
                  label={t('workspace.extra.fleetOpsUi.fuel')}
                  error={errors.fuelType?.message}
                >
                  <Select
                    options={[
                      { value: '', label: t('workspace.extra.fleetOpsUi.notRecorded') },
                      ...FUEL_TYPE_OPTIONS,
                    ]}
                    {...register('fuelType', { setValueAs: (value: string) => value || null })}
                  />
                </Field>

                <Field
                  label={t('workspace.extra.fleetOpsUi.transmission')}
                  error={errors.transmission?.message}
                >
                  <Select
                    options={[
                      { value: '', label: t('workspace.extra.fleetOpsUi.notRecorded') },
                      ...TRANSMISSION_OPTIONS,
                    ]}
                    {...register('transmission', { setValueAs: (value: string) => value || null })}
                  />
                </Field>

                <Field label="Seats" error={errors.seats?.message}>
                  <Input inputMode="numeric" className="tabular-nums" {...register('seats')} />
                </Field>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="Compliance"
              description="Renewal dates. Leave anything you do not track blank — you will be warned as each one approaches."
            />
            <CardBody>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Field label="Insurance expires" error={errors.insuranceExpiresOn?.message}>
                  <Input type="date" {...register('insuranceExpiresOn')} />
                </Field>

                <Field label="Inspection expires" error={errors.inspectionExpiresOn?.message}>
                  <Input type="date" {...register('inspectionExpiresOn')} />
                </Field>

                <Field label="Registration expires" error={errors.registrationExpiresOn?.message}>
                  <Input type="date" {...register('registrationExpiresOn')} />
                </Field>

                <Field label="Next service due" error={errors.nextServiceOn?.message}>
                  <Input type="date" {...register('nextServiceOn')} />
                </Field>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="Notes" description="Internal only. Never shown to customers." />
            <CardBody>
              <Field label="Notes" hideLabel error={errors.notes?.message}>
                <Textarea
                  rows={3}
                  placeholder="Winter tyres fitted, small dent on the rear bumper…"
                  {...register('notes')}
                />
              </Field>
            </CardBody>
          </Card>
        </>
      ) : null}

      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="ghost" onClick={onCancel} disabled={isSubmitting}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" variant="primary" isLoading={isSubmitting}>
          {submitLabel}
        </Button>
      </div>
    </form>
  )
}
