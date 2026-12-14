import { type FormEvent, useState } from 'react'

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
import { DRIVER_TYPE_OPTIONS } from '@/features/drivers/domain'
import { useCreateDriver } from '@/features/drivers/queries'
import { useOrganization } from '@/features/workspace/workspace-context'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { normalizeUnicodeNumerals } from '@/lib/i18n/numerals'
import {
  formatCurrencyZeroPlaceholder,
  getCurrencySymbol,
  parseMoneyToMinor,
} from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { Driver, DriverType } from '@/types/database'

export interface QuickDriverDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: (driver: Driver) => void
}

/**
 * Lets desk staff add a driver (with their daily staff rate) directly inside
 * the Create Rental flow without losing entered dates, vehicle, or customer.
 */
export function QuickDriverDialog({ open, onOpenChange, onCreated }: QuickDriverDialogProps) {
  const { t, locale: activeLocale } = useAppTranslation()
  const organization = useOrganization()
  const locale = activeLocale || organization.locale
  const toast = useToast()
  const createDriver = useCreateDriver()

  const currency = organization.default_currency
  const [fullName, setFullName] = useState('')
  const [driverType, setDriverType] = useState<DriverType>('chauffeur')
  const [phone, setPhone] = useState('')
  const [licenseNumber, setLicenseNumber] = useState('')
  const [licenseExpiresOn, setLicenseExpiresOn] = useState('')
  const [dailyRate, setDailyRate] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [submitError, setSubmitError] = useState<string | null>(null)

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setFullName('')
      setDriverType('chauffeur')
      setPhone('')
      setLicenseNumber('')
      setLicenseExpiresOn('')
      setDailyRate('')
      setFieldErrors({})
      setSubmitError(null)
    }
    onOpenChange(nextOpen)
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setSubmitError(null)
    const nextErrors: Record<string, string> = {}

    const trimmedName = fullName.trim()
    if (!trimmedName) {
      nextErrors.fullName = 'Enter the driver name.'
    }

    const trimmedPhone = normalizeUnicodeNumerals(phone.trim())
    if (trimmedPhone) {
      const digits = trimmedPhone.replace(/\D/g, '')
      if (!/^[\d\s+().-]+$/.test(trimmedPhone) || digits.length < 6) {
        nextErrors.phone = 'Enter a valid phone number with at least 6 digits.'
      }
    }

    const dailyAllowanceMinor = dailyRate.trim() === '' ? 0 : parseMoneyToMinor(dailyRate, currency)
    if (dailyAllowanceMinor === null || dailyAllowanceMinor < 0) {
      nextErrors.dailyRate = 'Enter a valid non-negative daily amount.'
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors)
      return
    }
    setFieldErrors({})

    try {
      const created = await createDriver.mutateAsync({
        fullName: trimmedName,
        dateOfBirth: null,
        phone: trimmedPhone || null,
        email: null,
        driverType,
        status: 'active',
        defaultVehicleId: null,
        licenseNumber: licenseNumber.trim() || null,
        licenseClass: null,
        licenseCountry: organization.country_code ?? null,
        licenseIssuedOn: null,
        licenseExpiresOn: licenseExpiresOn || null,
        commercialPermitNumber: null,
        commercialPermitExpiresOn: null,
        currency,
        dailyAllowanceMinor: dailyAllowanceMinor!,
        notes: null,
      })
      toast.success(
        t('workspace.extra.rentalOps.driverAddedToast'),
        t('workspace.extra.rentalOps.driverAddedForContract', { name: created.full_name }),
      )
      onCreated(created)
      handleOpenChange(false)
    } catch (cause) {
      setSubmitError(toErrorMessage(cause))
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        title={t('workspace.extra.rentalOps.addNewDriverTitle')}
        description={t('workspace.extra.rentalOps.addNewDriverDesc')}
        size="md"
        footer={
          <>
            <Button
              type="button"
              variant="ghost"
              disabled={createDriver.isPending}
              onClick={() => onOpenChange(false)}
            >
              {t('common.cancel')}
            </Button>
            <Button
              type="submit"
              form="quick-driver-form"
              variant="primary"
              isLoading={createDriver.isPending}
            >
              {t('workspace.extra.rentalOps.saveAndSelectDriver')}
            </Button>
          </>
        }
      >
        <form
          id="quick-driver-form"
          onSubmit={(event) => void submit(event)}
          className="space-y-4"
          noValidate
        >
          {submitError ? <Alert tone="critical">{submitError}</Alert> : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label={t('workspace.extra.rentalOps.driverFullName')}
              required
              {...(fieldErrors.fullName ? { error: fieldErrors.fullName } : {})}
            >
              <Input
                autoFocus
                maxLength={160}
                placeholder="e.g. Rajesh Kumar"
                value={fullName}
                onChange={(event) => setFullName(event.target.value)}
              />
            </Field>
            <Field label={t('workspace.extra.rentalOps.driverType')}>
              <Select
                value={driverType}
                options={[...DRIVER_TYPE_OPTIONS]}
                onChange={(event) => setDriverType(event.target.value as DriverType)}
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label={t('workspace.extra.rentalOps.dailyDriverRateLabel', { currency })}
              hint={t('workspace.extra.rentalOps.dailyDriverRateHint')}
              {...(fieldErrors.dailyRate ? { error: fieldErrors.dailyRate } : {})}
            >
              <Input
                inputMode="decimal"
                prefix={getCurrencySymbol(currency, locale)}
                placeholder={formatCurrencyZeroPlaceholder(currency)}
                value={dailyRate}
                onChange={(event) => setDailyRate(event.target.value)}
              />
            </Field>
            <Field
              label={t('workspace.extra.rentalOps.phoneLabel')}
              {...(fieldErrors.phone ? { error: fieldErrors.phone } : {})}
            >
              <Input
                type="tel"
                maxLength={40}
                placeholder="+91 98765 43210"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('workspace.extra.rentalOps.licenceNumber')}>
              <Input
                maxLength={64}
                placeholder={t('workspace.extra.rentalOps.optionalPlaceholder')}
                value={licenseNumber}
                onChange={(event) => setLicenseNumber(event.target.value)}
              />
            </Field>
            <Field label={t('workspace.extra.rentalOps.licenceExpiry')}>
              <Input
                type="date"
                value={licenseExpiresOn}
                onChange={(event) => setLicenseExpiresOn(event.target.value)}
              />
            </Field>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
