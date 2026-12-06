import { updateOrganizationSettings } from '@/features/workspace/api'

import {
  DEFAULT_CREDIT_NOTE_PREFIX,
  DEFAULT_INVOICE_PREFIX,
  DEFAULT_INVOICE_PRESET,
  type InvoiceTemplatePreferences,
  isInvoicePresetId,
  normalizeInvoicePrefix,
  sanitizeInvoiceStartNumber,
  writeLocalInvoiceTemplatePrefs,
} from './invoice-presets'

function isMissingInvoiceColumnError(err: unknown): boolean {
  const message =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && err !== null && 'message' in err
        ? String(err.message)
        : String(err)
  return /invoice_preset|invoice_payment_details|invoice_footer|invoice_number_prefix|credit_note_prefix|invoice_number_next|invoice_number_include_year|schema cache|column .* does not exist/i.test(
    message,
  )
}

export interface SaveInvoiceTemplateResult {
  savedToDatabase: boolean
}

/**
 * Persists the agency's invoice template & numbering preferences. Always saves
 * to local cache immediately and attempts to update `organization_settings` in
 * Supabase; if the DB has not run the invoice preset migration yet, succeeds
 * gracefully using the agency-scoped browser preference store.
 */
export async function saveInvoiceTemplatePrefs(
  organizationId: string,
  prefs: InvoiceTemplatePreferences,
): Promise<SaveInvoiceTemplateResult> {
  const normalized: InvoiceTemplatePreferences = {
    invoicePreset: isInvoicePresetId(prefs.invoicePreset)
      ? prefs.invoicePreset
      : DEFAULT_INVOICE_PRESET,
    invoicePaymentDetails: prefs.invoicePaymentDetails.trim(),
    invoiceFooter: prefs.invoiceFooter.trim(),
    invoicePrefix: normalizeInvoicePrefix(prefs.invoicePrefix, DEFAULT_INVOICE_PREFIX),
    creditNotePrefix: normalizeInvoicePrefix(prefs.creditNotePrefix, DEFAULT_CREDIT_NOTE_PREFIX),
    invoiceStartNumber: sanitizeInvoiceStartNumber(prefs.invoiceStartNumber),
    invoiceIncludeYear: Boolean(prefs.invoiceIncludeYear),
  }

  writeLocalInvoiceTemplatePrefs(organizationId, normalized)

  try {
    await updateOrganizationSettings(organizationId, {
      invoice_preset: normalized.invoicePreset,
      invoice_payment_details: normalized.invoicePaymentDetails || null,
      invoice_footer: normalized.invoiceFooter || null,
      invoice_number_prefix: normalized.invoicePrefix,
      credit_note_prefix: normalized.creditNotePrefix,
      invoice_number_next: normalized.invoiceStartNumber,
      invoice_number_include_year: normalized.invoiceIncludeYear,
    })
    return { savedToDatabase: true }
  } catch (err) {
    if (isMissingInvoiceColumnError(err)) {
      return { savedToDatabase: false }
    }
    throw err
  }
}
