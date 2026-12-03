import { zodResolver } from '@hookform/resolvers/zod'
import { CheckCircle2 } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { Alert, Button, Dialog, DialogContent, Field, Input, Select } from '@/components/ui'
import { getSupabaseClient } from '@/lib/supabase/client'
import { toAppError, toErrorMessage } from '@/lib/supabase/errors'

const FLEET_SIZE_OPTIONS = [
  { value: '1-10', label: '1 – 10 vehicles' },
  { value: '11-30', label: '11 – 30 vehicles' },
  { value: '31-100', label: '31 – 100 vehicles' },
  { value: '100+', label: '100+ vehicles' },
] as const

const demoRequestSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter your full name.').max(120, 'That name is too long.'),
  email: z
    .string()
    .trim()
    .min(1, 'Enter your email address.')
    .max(320, 'That email address is too long.')
    .email('Enter a valid email address.'),
  phone: z
    .string()
    .trim()
    .min(5, 'Enter a valid phone or WhatsApp number.')
    .max(40, 'That phone number is too long.'),
  companyName: z
    .string()
    .trim()
    .min(2, 'Enter your agency or company name.')
    .max(160, 'That name is too long.'),
  fleetSize: z.enum(['1-10', '11-30', '31-100', '100+']),
})

type DemoRequestFormValues = z.infer<typeof demoRequestSchema>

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
  const [formError, setFormError] = useState<string | null>(null)
  const [submittedEmail, setSubmittedEmail] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<DemoRequestFormValues>({
    resolver: zodResolver(demoRequestSchema),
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
        title={submittedEmail ? 'Demo request received' : 'Book a live demo'}
        description={
          submittedEmail
            ? 'Our team has your details and will reach out shortly to schedule a walkthrough.'
            : 'Share a few details about your rental agency and fleet so we can tailor your demo.'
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
                Confirmation details will be sent to{' '}
                <span className="font-semibold">{submittedEmail}</span>.
              </p>
              <p className="text-ink-muted text-[0.8125rem]">
                You can close this window or continue exploring Ztrack.
              </p>
            </div>
            <Button
              variant="primary"
              size="lg"
              onClick={() => handleClose(false)}
              className="rounded-full px-8 font-semibold"
            >
              Done
            </Button>
          </div>
        ) : (
          <form onSubmit={(event) => void onSubmit(event)} className="space-y-4" noValidate>
            {formError ? <Alert tone="critical">{formError}</Alert> : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Full name" error={errors.fullName?.message} required>
                <Input
                  autoComplete="name"
                  autoFocus
                  placeholder="Amara Diallo"
                  {...register('fullName')}
                />
              </Field>

              <Field label="Work email" error={errors.email?.message} required>
                <Input
                  type="email"
                  autoComplete="email"
                  placeholder="you@agency.com"
                  {...register('email')}
                />
              </Field>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Phone / WhatsApp" error={errors.phone?.message} required>
                <Input
                  type="tel"
                  autoComplete="tel"
                  placeholder="+91 98765 43210"
                  {...register('phone')}
                />
              </Field>

              <Field label="Agency / company name" error={errors.companyName?.message} required>
                <Input
                  autoComplete="organization"
                  placeholder="Deccan Fleet Rentals"
                  {...register('companyName')}
                />
              </Field>
            </div>

            <Field label="Fleet size" error={errors.fleetSize?.message} required>
              <Select
                options={FLEET_SIZE_OPTIONS.map((option) => ({
                  value: option.value,
                  label: option.label,
                }))}
                {...register('fleetSize')}
              />
            </Field>

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
              <Button variant="ghost" onClick={() => handleClose(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="lg"
                isLoading={isSubmitting}
                className="rounded-full px-6 font-semibold"
              >
                Request demo
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
