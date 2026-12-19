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
      setFormError(t('workspace.extra.fleetPeopleDeep.someFieldsNeedAttention'))
    },
  )

  return (
    <form onSubmit={(event) => void submit(event)} className="space-y-6" noValidate>
      {formError ? <Alert tone="critical">{formError}</Alert> : null}

      <Card>
        <CardHeader
          title={t('workspace.extra.fleetPeopleDeep.vehicleIdentityTitle')}
          description={t('workspace.extra.fleetPeopleDeep.vehicleIdentityDesc')}
        />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field
              label={t('workspace.extra.fleetPeopleDeep.makeLabel')}
              error={errors.make?.message}
              required
            >
              <Input
                autoFocus
                placeholder={t('workspace.extra.fleetPeopleDeep.makePlaceholder')}
                {...register('make')}
              />
            </Field>

            <Field label={t('workspace.ui.model')} error={errors.model?.message} required>
              <Input
                placeholder={t('workspace.extra.fleetPeopleDeep.modelPlaceholder')}
                {...register('model')}
              />
            </Field>

            <Field
              label={t('workspace.extra.fleetPeopleDeep.plateLabel')}
              error={errors.registrationPlate?.message}
              hint={t('workspace.extra.fleetPeopleDeep.plateHint')}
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
        <CardHeader
          title={t('workspace.extra.fleetPeopleDeep.hireConditionTitle')}
          description={t('workspace.extra.fleetPeopleDeep.hireConditionDesc')}
        />
        <CardBody className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field
              label={t('workspace.extra.fleetPeopleDeep.dailyRateLabel')}
              error={errors.dailyRate?.message}
              hint={t('workspace.extra.fleetPeopleDeep.dailyRateCurrencyHint', { currency })}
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

            <Field
              label={t('workspace.extra.fleetPeopleDeep.monthlyRateLabel')}
              error={errors.monthlyRate?.message}
              hint={t('workspace.extra.fleetPeopleDeep.monthlyRateCurrencyHint', { currency })}
            >
              <Input
                inputMode="decimal"
                prefix={getCurrencySymbol(currency, locale)}
                className="tabular-nums"
                placeholder={formatCurrencyZeroPlaceholder(currency)}
                {...register('monthlyRate')}
              />
            </Field>

            <Field
              label={t('workspace.extra.fleetPeopleDeep.odometerLabel')}
              error={errors.odometer?.message}
              required
            >
              <Input inputMode="numeric" suffix={distanceUnit} {...register('odometer')} />
            </Field>

            <Field
              label={t('workspace.extra.fleetPeopleDeep.nextServiceOdometerLabel', {
                unit: distanceUnit.toUpperCase(),
              })}
              error={errors.nextServiceOdometer?.message}
              hint={t('workspace.extra.fleetPeopleDeep.nextServiceOdometerHint')}
            >
              <Input
                inputMode="numeric"
                suffix={distanceUnit}
                {...register('nextServiceOdometer')}
              />
            </Field>

            <Field
              label={t('workspace.extra.fleetPeopleDeep.statusLabel')}
              error={errors.status?.message}
              hint={t('workspace.extra.fleetOpsUi.statusHintRentedReserved')}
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
          className="h-auto min-h-11 w-full justify-between py-2 text-start whitespace-normal sm:h-9 sm:min-h-0 sm:w-auto sm:py-0 sm:whitespace-nowrap"
        >
          <span className="min-w-0 flex-1 sm:flex-none">
            {showMore
              ? t('workspace.extra.fleetOpsUi.hideMoreDetails')
              : t('workspace.extra.fleetOpsUi.moreVehicleDetails')}
          </span>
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
                  <Input
                    placeholder={t('workspace.extra.fleetPeopleDeep.colourPlaceholder')}
                    {...register('color')}
                  />
                </Field>
              </div>

              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Field
                  label={t('workspace.extra.fleetOpsUi.category')}
                  error={errors.category?.message}
                  hint={t('workspace.extra.fleetPeopleDeep.categoryHint')}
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

                <Field
                  label={t('workspace.extra.fleetPeopleDeep.seatsLabel')}
                  error={errors.seats?.message}
                >
                  <Input inputMode="numeric" className="tabular-nums" {...register('seats')} />
                </Field>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title={t('workspace.extra.fleetPeopleDeep.complianceSectionTitle')}
              description={t('workspace.extra.fleetPeopleDeep.complianceSectionDesc')}
            />
            <CardBody>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Field
                  label={t('workspace.extra.fleetPeopleDeep.insuranceExpires')}
                  error={errors.insuranceExpiresOn?.message}
                >
                  <Input type="date" {...register('insuranceExpiresOn')} />
                </Field>

                <Field
                  label={t('workspace.extra.fleetPeopleDeep.inspectionExpires')}
                  error={errors.inspectionExpiresOn?.message}
                >
                  <Input type="date" {...register('inspectionExpiresOn')} />
                </Field>

                <Field
                  label={t('workspace.extra.fleetPeopleDeep.registrationExpires')}
                  error={errors.registrationExpiresOn?.message}
                >
                  <Input type="date" {...register('registrationExpiresOn')} />
                </Field>

                <Field
                  label={t('workspace.extra.fleetPeopleDeep.nextServiceDue')}
                  error={errors.nextServiceOn?.message}
                >
                  <Input type="date" {...register('nextServiceOn')} />
                </Field>
              </div>
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title={t('workspace.extra.fleetPeopleDeep.notesLabel')}
              description={t('workspace.extra.fleetPeopleDeep.vehicleNotesDesc')}
            />
            <CardBody>
              <Field
                label={t('workspace.extra.fleetPeopleDeep.notesLabel')}
                hideLabel
                error={errors.notes?.message}
              >
                <Textarea
                  rows={3}
                  placeholder={t('workspace.extra.fleetPeopleDeep.vehicleNotesPlaceholder')}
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
