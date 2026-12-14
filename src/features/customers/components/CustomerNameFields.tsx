import type { FieldErrors, UseFormRegister } from 'react-hook-form'

import { Field, Input } from '@/components/ui'
import { useAppTranslation } from '@/lib/i18n/i18n'

import type { CustomerFormInput } from '../schemas'

export interface CustomerNameFieldsProps {
  readonly bilingualNames: boolean
  readonly isCompany: boolean
  readonly register: UseFormRegister<CustomerFormInput>
  readonly errors: FieldErrors<CustomerFormInput>
}

/**
 * Renders either First/Last name (standard workspaces) or Name in English + Name in Arabic
 * (when Bilingual Arabic & English is enabled). Shared between CustomerForm and QuickCustomerDialog.
 */
export function CustomerNameFields({
  bilingualNames,
  isCompany,
  register,
  errors,
}: CustomerNameFieldsProps) {
  const { t } = useAppTranslation()

  if (bilingualNames) {
    return (
      <div className="grid gap-4 sm:grid-cols-2">
        {isCompany ? (
          <Field
            label={t('workspace.extra.fleetPeopleDeep.companyNameLabel')}
            error={errors.companyName?.message}
            required
          >
            <Input autoFocus autoComplete="organization" {...register('companyName')} />
          </Field>
        ) : (
          <Field
            label={t('workspace.extra.fleetPeopleDeep.nameInEnglishLabel')}
            error={errors.firstName?.message}
            required
          >
            <Input autoFocus autoComplete="name" {...register('firstName')} />
          </Field>
        )}

        <Field
          label={t('workspace.extra.fleetPeopleDeep.nameInArabicLabel')}
          error={errors.nameAr?.message}
        >
          <Input
            dir="rtl"
            placeholder={
              isCompany
                ? t('workspace.extra.fleetPeopleDeep.companyNameInArabicPlaceholder')
                : t('workspace.extra.fleetPeopleDeep.nameInArabicPlaceholder')
            }
            {...register('nameAr')}
          />
        </Field>
      </div>
    )
  }

  if (isCompany) {
    return (
      <Field
        label={t('workspace.extra.fleetPeopleDeep.companyNameLabel')}
        error={errors.companyName?.message}
        required
      >
        <Input autoFocus autoComplete="organization" {...register('companyName')} />
      </Field>
    )
  }

  return (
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
  )
}
