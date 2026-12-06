import { useSyncExternalStore } from 'react'

import type { InvoicePresetId, OrganizationSettings } from '@/types/database'

export const DEFAULT_INVOICE_PRESET: InvoicePresetId = 'minimal'
export const DEFAULT_INVOICE_PREFIX = 'INV'
export const DEFAULT_CREDIT_NOTE_PREFIX = 'CN'
export const DEFAULT_INVOICE_START_NUMBER = 1

export interface InvoicePresetMeta {
  id: InvoicePresetId
  name: string
  tagline: string
}

export const INVOICE_PRESETS: readonly InvoicePresetMeta[] = [
  {
    id: 'minimal',
    name: 'Standard Minimal (Recommended)',
    tagline: 'Clean unboxed typography, hairline dividers & amount-due summary (Stripe style)',
  },
  {
    id: 'classic',
    name: 'Classic Accounting',
    tagline: 'Structured metadata column & double-ruled totals block (Xero / QuickBooks style)',
  },
  {
    id: 'modern',
    name: 'Editorial Monochrome',
    tagline: 'Top black rule, 3-column party strip & crisp borderless line-item table',
  },
  {
    id: 'executive',
    name: 'Formal Tax Ledger',
    tagline: 'Sharp-cornered B2B grid with seller GST/VAT block & bordered schedule',
  },
] as const

const PRESET_MAP = new Map<InvoicePresetId, InvoicePresetMeta>(
  INVOICE_PRESETS.map((preset) => [preset.id, preset]),
)

export function isInvoicePresetId(value: unknown): value is InvoicePresetId {
  return typeof value === 'string' && PRESET_MAP.has(value as InvoicePresetId)
}

export function getInvoicePresetMeta(id?: string | null): InvoicePresetMeta {
  if (id && isInvoicePresetId(id)) {
    return PRESET_MAP.get(id) ?? INVOICE_PRESETS[0]!
  }
  return INVOICE_PRESETS[0]!
}

/**
 * Normalizes an invoice/credit-note prefix to uppercase alphanumeric/hyphen
 * tokens without trailing hyphens so sequences always format cleanly as
 * `PREFIX-0001` or `PREFIX-2026-0001`.
 */
export function normalizeInvoicePrefix(raw: unknown, fallback = DEFAULT_INVOICE_PREFIX): string {
  if (typeof raw !== 'string') return fallback
  const cleaned = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .replace(/-+$/, '')
    .slice(0, 12)
  return cleaned.length > 0 ? cleaned : fallback
}

export function sanitizeInvoiceStartNumber(raw: unknown): number {
  const num =
    typeof raw === 'number' ? raw : typeof raw === 'string' ? Number.parseInt(raw, 10) : Number.NaN
  if (!Number.isFinite(num) || num < 1) return DEFAULT_INVOICE_START_NUMBER
  return Math.min(Math.trunc(num), 999_999)
}

export interface InvoiceTemplatePreferences {
  invoicePreset: InvoicePresetId
  invoicePaymentDetails: string
  invoiceFooter: string
  invoicePrefix: string
  creditNotePrefix: string
  invoiceStartNumber: number
  invoiceIncludeYear: boolean
}

const DEFAULT_PREFS: InvoiceTemplatePreferences = {
  invoicePreset: DEFAULT_INVOICE_PRESET,
  invoicePaymentDetails: '',
  invoiceFooter: '',
  invoicePrefix: DEFAULT_INVOICE_PREFIX,
  creditNotePrefix: DEFAULT_CREDIT_NOTE_PREFIX,
  invoiceStartNumber: DEFAULT_INVOICE_START_NUMBER,
  invoiceIncludeYear: false,
}

const LOCAL_STORAGE_PREFIX = 'ztrack:invoice-template:'
const LOCAL_EVENT = 'ztrack:invoice-template-changed'

const snapshotCache = new Map<string, { raw: string | null; value: InvoiceTemplatePreferences }>()

function storageKey(organizationId: string): string {
  return `${LOCAL_STORAGE_PREFIX}${organizationId}`
}

export function readLocalInvoiceTemplatePrefs(organizationId: string): InvoiceTemplatePreferences {
  if (typeof window === 'undefined' || !organizationId) return DEFAULT_PREFS
  try {
    const key = storageKey(organizationId)
    const raw = window.localStorage.getItem(key)
    const cached = snapshotCache.get(key)
    if (cached && cached.raw === raw) {
      return cached.value
    }
    if (!raw) {
      snapshotCache.set(key, { raw: null, value: DEFAULT_PREFS })
      return DEFAULT_PREFS
    }
    const parsed = JSON.parse(raw) as Partial<InvoiceTemplatePreferences>
    const value: InvoiceTemplatePreferences = {
      invoicePreset: isInvoicePresetId(parsed.invoicePreset)
        ? parsed.invoicePreset
        : DEFAULT_INVOICE_PRESET,
      invoicePaymentDetails:
        typeof parsed.invoicePaymentDetails === 'string' ? parsed.invoicePaymentDetails : '',
      invoiceFooter: typeof parsed.invoiceFooter === 'string' ? parsed.invoiceFooter : '',
      invoicePrefix: normalizeInvoicePrefix(parsed.invoicePrefix, DEFAULT_INVOICE_PREFIX),
      creditNotePrefix: normalizeInvoicePrefix(parsed.creditNotePrefix, DEFAULT_CREDIT_NOTE_PREFIX),
      invoiceStartNumber: sanitizeInvoiceStartNumber(parsed.invoiceStartNumber),
      invoiceIncludeYear: Boolean(parsed.invoiceIncludeYear),
    }
    snapshotCache.set(key, { raw, value })
    return value
  } catch {
    return DEFAULT_PREFS
  }
}

export function writeLocalInvoiceTemplatePrefs(
  organizationId: string,
  prefs: InvoiceTemplatePreferences,
): void {
  if (typeof window === 'undefined' || !organizationId) return
  try {
    const key = storageKey(organizationId)
    const serialized = JSON.stringify(prefs)
    window.localStorage.setItem(key, serialized)
    snapshotCache.set(key, { raw: serialized, value: prefs })
    window.dispatchEvent(new CustomEvent(LOCAL_EVENT, { detail: { organizationId } }))
  } catch {
    // Ignore storage quota or private browsing failures.
  }
}

function subscribeLocalPrefs(organizationId: string, onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === storageKey(organizationId)) {
      onChange()
    }
  }
  const onCustom = (event: Event) => {
    const detail = (event as CustomEvent<{ organizationId?: string }>).detail
    if (!detail?.organizationId || detail.organizationId === organizationId) {
      onChange()
    }
  }
  window.addEventListener('storage', onStorage)
  window.addEventListener(LOCAL_EVENT, onCustom)
  return () => {
    window.removeEventListener('storage', onStorage)
    window.removeEventListener(LOCAL_EVENT, onCustom)
  }
}

function mergeSettingsWithLocal(
  settings: OrganizationSettings | null | undefined,
  local: InvoiceTemplatePreferences,
): InvoiceTemplatePreferences {
  if (!settings) return local

  const hasTemplateCols =
    'invoice_preset' in settings ||
    'invoice_payment_details' in settings ||
    'invoice_footer' in settings
  const hasNumberingCols =
    'invoice_number_prefix' in settings ||
    'credit_note_prefix' in settings ||
    'invoice_number_next' in settings ||
    'invoice_number_include_year' in settings

  return {
    invoicePreset:
      hasTemplateCols && isInvoicePresetId(settings.invoice_preset)
        ? settings.invoice_preset
        : local.invoicePreset,
    invoicePaymentDetails: hasTemplateCols
      ? (settings.invoice_payment_details ?? local.invoicePaymentDetails)
      : local.invoicePaymentDetails,
    invoiceFooter: hasTemplateCols
      ? (settings.invoice_footer ?? local.invoiceFooter)
      : local.invoiceFooter,
    invoicePrefix: hasNumberingCols
      ? normalizeInvoicePrefix(settings.invoice_number_prefix, local.invoicePrefix)
      : local.invoicePrefix,
    creditNotePrefix: hasNumberingCols
      ? normalizeInvoicePrefix(settings.credit_note_prefix, local.creditNotePrefix)
      : local.creditNotePrefix,
    invoiceStartNumber: hasNumberingCols
      ? sanitizeInvoiceStartNumber(settings.invoice_number_next ?? local.invoiceStartNumber)
      : local.invoiceStartNumber,
    invoiceIncludeYear:
      hasNumberingCols && settings.invoice_number_include_year !== undefined
        ? settings.invoice_number_include_year
        : local.invoiceIncludeYear,
  }
}

export function resolveInvoiceTemplatePrefs(
  settings: OrganizationSettings | null | undefined,
  organizationId: string,
): InvoiceTemplatePreferences {
  return mergeSettingsWithLocal(settings, readLocalInvoiceTemplatePrefs(organizationId))
}

export function useResolvedInvoiceTemplatePrefs(
  settings: OrganizationSettings | null | undefined,
  organizationId: string,
): InvoiceTemplatePreferences {
  const local = useSyncExternalStore(
    (onChange) => subscribeLocalPrefs(organizationId, onChange),
    () => readLocalInvoiceTemplatePrefs(organizationId),
    () => DEFAULT_PREFS,
  )

  return mergeSettingsWithLocal(settings, local)
}
