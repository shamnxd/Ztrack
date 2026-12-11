import { zodResolver } from '@hookform/resolvers/zod'
import { CheckCircle2 } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { Alert, Button, Dialog, DialogContent, Field, Input, Select } from '@/components/ui'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { getSupabaseClient } from '@/lib/supabase/client'
import { toAppError, toErrorMessage } from '@/lib/supabase/errors'

const FLEET_SIZE_KEYS = [
  { value: '1-10', labelKey: 'marketing.demo.fleet1to10' },
  { value: '11-30', labelKey: 'marketing.demo.fleet11to30' },
  { value: '31-100', labelKey: 'marketing.demo.fleet31to100' },
  { value: '100+', labelKey: 'marketing.demo.fleet100Plus' },
] as const

function buildDemoRequestSchema(t: (key: string) => string) {
  return z.object({
    fullName: z
      .string()
      .trim()
      .min(2, t('marketing.demo.errName'))
      .max(120, t('auth.validation.nameTooLong')),
    email: z
      .string()
      .trim()
      .min(1, t('marketing.demo.errEmailReq'))
      .max(320, t('auth.validation.emailTooLong'))
      .email(t('marketing.demo.errEmailInvalid')),
    phone: z
      .string()
      .trim()
      .min(5, t('marketing.demo.errPhone'))
      .max(40, t('marketing.demo.errPhone')),
    companyName: z
      .string()
      .trim()
      .min(2, t('marketing.demo.errCompany'))
      .max(160, t('auth.validation.agencyNameTooLong')),
    fleetSize: z.enum(['1-10', '11-30', '31-100', '100+']),
  })
}

type DemoRequestFormValues = z.infer<ReturnType<typeof buildDemoRequestSchema>>

export interface BookDemoDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

async function submitDemoRequest(values: DemoRequestFormValues): Promise<void> {
  const { error } = await getSupabaseClient().rpc('submit_demo_request', {
    p_full_name: values.fullName,
    p_email: values.email,
    p_phone: values.phone,
    p_company_name: values.companyName,
    p_fleet_size: values.fleetSize,
    p_notes: null,
  })
  if (error) throw toAppError(error)
}

export function BookDemoDialog({ open, onOpenChange }: BookDemoDialogProps) {
  const { t } = useAppTranslation()
  const [formError, setFormError] = useState<string | null>(null)
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<DemoRequestFormValues>({
    resolver: zodResolver(buildDemoRequestSchema(t)),
    defaultValues: {
      fullName: '',
      email: '',
      phone: '',
      companyName: '',
      fleetSize: '1-10',
    },
  })

  const handleClose = (nextOpen: boolean) => {
    onOpenChange(nextOpen)
    if (!nextOpen) {
      setFormError(null)
      setSubmittedEmail(null)
      reset()
    }
  }

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null)
    try {
      await submitDemoRequest(values)
      setSubmittedEmail(values.email)
    } catch (error) {
      setFormError(toErrorMessage(error))
    }
  })

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent
        title={submittedEmail ? t('marketing.demo.receivedTitle') : t('marketing.demo.title')}
        description={
          submittedEmail ? t('marketing.demo.receivedDescription') : t('marketing.demo.description')
        }
        size="md"
      >
        {submittedEmail ? (
          <div className="space-y-5 py-2 text-center">
            <div className="bg-brand-50 text-brand-700 mx-auto flex size-12 items-center justify-center rounded-full">
              <CheckCircle2 className="size-6" aria-hidden="true" />
            </div>
            <div className="space-y-1.5">
              <p className="text-ink text-sm font-medium">
                {t('marketing.demo.sentToPrefix')}{' '}
                <span className="font-semibold">{submittedEmail}</span>.
              </p>
              <p className="text-ink-muted text-[0.8125rem]">{t('marketing.demo.closeHint')}</p>
            </div>
            <Button
              variant="primary"
              size="lg"
              onClick={() => handleClose(false)}
              className="rounded-full px-8 font-semibold"
            >
              {t('marketing.demo.done')}
            </Button>
          </div>
        ) : (
          <form onSubmit={(event) => void onSubmit(event)} className="space-y-4" noValidate>
            {formError ? <Alert tone="critical">{formError}</Alert> : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label={t('marketing.demo.fullNameLabel')}
                error={errors.fullName?.message}
                required
              >
                <Input
                  autoComplete="name"
                  autoFocus
                  placeholder={t('marketing.demo.fullNamePlaceholder')}
                  {...register('fullName')}
                />
              </Field>

              <Field label={t('marketing.demo.emailLabel')} error={errors.email?.message} required>
                <Input
                  type="email"
                  autoComplete="email"
                  dir="ltr"
                  placeholder={t('marketing.demo.emailPlaceholder')}
                  {...register('email')}
                />
              </Field>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t('marketing.demo.phoneLabel')} error={errors.phone?.message} required>
                <Input
                  type="tel"
                  autoComplete="tel"
                  dir="ltr"
                  placeholder={t('marketing.demo.phonePlaceholder')}
                  {...register('phone')}
                />
              </Field>

              <Field
                label={t('marketing.demo.companyLabel')}
                error={errors.companyName?.message}
                required
              >
                <Input
                  autoComplete="organization"
                  placeholder={t('marketing.demo.companyPlaceholder')}
                  {...register('companyName')}
                />
              </Field>
            </div>

            <Field
              label={t('marketing.demo.fleetSizeLabel')}
              error={errors.fleetSize?.message}
              required
            >
              <Select
                options={FLEET_SIZE_KEYS.map((option) => ({
                  value: option.value,
                  label: t(option.labelKey),
                }))}
                {...register('fleetSize')}
              />
            </Field>

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
              <Button variant="ghost" onClick={() => handleClose(false)}>
                {t('common.cancel')}
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="lg"
                isLoading={isSubmitting}
                className="rounded-full px-6 font-semibold"
              >
                {t('marketing.demo.submit')}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
