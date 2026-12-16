import { useState } from 'react'

import { Button, Dialog, DialogContent, Field, Input, Textarea, useToast } from '@/components/ui'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { toErrorMessage } from '@/lib/supabase/errors'

import { useUpdateQuotationSettings } from '../queries'
import {
  DEFAULT_QUOTATION_PREFIX,
  DEFAULT_QUOTATION_TERMS,
  formatNextQuotationNumberPreview,
  quotationSettingsSchema,
} from '../schemas'

export interface QuotationSettingsDialogProps {
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly initialPrefix?: string
  readonly initialNextNumber?: number
  readonly initialTerms?: string | null
}

function QuotationSettingsDialogContent({
  onOpenChange,
  initialPrefix,
  initialNextNumber,
  initialTerms,
}: Omit<QuotationSettingsDialogProps, 'open'>) {
  const { t } = useAppTranslation()
  const toast = useToast()
  const updateSettings = useUpdateQuotationSettings()

  const [prefix, setPrefix] = useState(initialPrefix || DEFAULT_QUOTATION_PREFIX)
  const [nextNumberRaw, setNextNumberRaw] = useState(String(initialNextNumber ?? 1))
  const [terms, setTerms] = useState(initialTerms ?? DEFAULT_QUOTATION_TERMS)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  const parsedNext = Number.parseInt(nextNumberRaw.trim(), 10)
  const previewNumber = formatNextQuotationNumberPreview(
    prefix,
    Number.isFinite(parsedNext) && parsedNext >= 1 ? parsedNext : 1,
  )

  const handleSave = async () => {
    const parsed = quotationSettingsSchema.safeParse({
      prefix,
      next_number: Number.isFinite(parsedNext) ? parsedNext : NaN,
      terms,
    })

    if (!parsed.success) {
      const nextErrors: Record<string, string> = {}
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'prefix')
        if (!nextErrors[key]) nextErrors[key] = issue.message
      }
      setFieldErrors(nextErrors)
      return
    }

    setFieldErrors({})
    try {
      await updateSettings.mutateAsync({
        prefix: parsed.data.prefix,
        next_number: parsed.data.next_number,
        terms: parsed.data.terms ?? null,
      })
      toast.success(t('workspace.extra.quotations.settingsSaved'))
      onOpenChange(false)
    } catch (error) {
      toast.error(t('common.changeFailed'), toErrorMessage(error))
    }
  }

  return (
    <DialogContent
      title={t('workspace.extra.quotations.settingsTitle')}
      description={t('workspace.extra.quotations.settingsDescription')}
      size="md"
      footer={
        <div className="flex w-full items-center justify-end gap-2">
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            isLoading={updateSettings.isPending}
            onClick={() => void handleSave()}
          >
            {t('common.saveChanges')}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label={t('workspace.extra.quotations.prefixLabel')}
            error={fieldErrors.prefix}
            hint={t('workspace.extra.quotations.prefixHint', { sample: previewNumber })}
          >
            <Input
              value={prefix}
              maxLength={20}
              placeholder="QTN"
              onChange={(e) => setPrefix(e.target.value)}
            />
          </Field>

          <Field
            label={t('workspace.extra.quotations.nextNumberLabel')}
            error={fieldErrors.next_number}
            hint={t('workspace.extra.quotations.nextNumberHint')}
          >
            <Input
              type="number"
              min={1}
              step={1}
              value={nextNumberRaw}
              onChange={(e) => setNextNumberRaw(e.target.value)}
            />
          </Field>
        </div>

        <Field
          label={t('workspace.extra.quotations.defaultTermsLabel')}
          error={fieldErrors.terms}
          hint={t('workspace.extra.quotations.defaultTermsHint')}
        >
          <Textarea
            rows={5}
            value={terms}
            placeholder={DEFAULT_QUOTATION_TERMS}
            onChange={(e) => setTerms(e.target.value)}
          />
        </Field>
      </div>
    </DialogContent>
  )
}

/**
 * Small configuration modal opened from the gear icon on the Quotations page
 * so agencies can customize quote numbering prefix, next sequence number, and
 * default PDF terms & conditions without leaving Quotations.
 */
export function QuotationSettingsDialog({
  open,
  onOpenChange,
  initialPrefix,
  initialNextNumber,
  initialTerms,
}: QuotationSettingsDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <QuotationSettingsDialogContent
          key={`${initialPrefix ?? ''}-${initialNextNumber ?? 1}-${initialTerms ?? ''}`}
          onOpenChange={onOpenChange}
          initialPrefix={initialPrefix}
          initialNextNumber={initialNextNumber}
          initialTerms={initialTerms}
        />
      ) : null}
    </Dialog>
  )
}
