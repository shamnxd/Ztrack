import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { Alert, Badge, Button, Dialog, DialogContent, Select, useToast } from '@/components/ui'
import { useOrganization } from '@/features/workspace/workspace-context'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { getSupabaseClient } from '@/lib/supabase/client'
import { toErrorMessage } from '@/lib/supabase/errors'
import { cn } from '@/lib/utils/cn'

import { createCustomer, createCustomerDocument } from '../api'
import {
  CUSTOMER_IMPORT_FIELDS,
  type ColumnMapping,
  type CustomerImportFieldKey,
  type CustomerImportRow,
  type ParsedCsv,
  buildCustomerImportTemplate,
  guessCustomerColumnMapping,
  isImportable,
  parseCsv,
  validateCustomerImport,
} from '../csv'
import { documentNumberKey } from '../identity'
import { customerKeys } from '../queries'
import { customerDocumentSchema } from '../schemas'

type Step = 'choose' | 'map' | 'result'

export interface CustomerImportDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

interface ImportOutcome {
  imported: number
  failed: { line: number; name: string; message: string }[]
}

const MAX_ROWS = 500

/**
 * Bulk customer import from a spreadsheet.
 *
 * Built on the same import core as Vehicles. Every row goes through the customer
 * schema the form uses, and every identifier through the same normalisation, so
 * a CSV cannot introduce a customer the form would have refused or a passport
 * that collides with one already on file.
 *
 * Partial success is a real outcome: importing 47 of 50 and naming the three
 * that failed by line number is more useful than refusing all fifty over one bad
 * date.
 */
export function CustomerImportDialog(props: CustomerImportDialogProps) {
  // Mounted only while open, so the existing-identifier lookup does not run on
  // every visit to the customers page for a dialog nobody opened.
  if (!props.open) return null
  return <ImportDialogContent {...props} />
}

function ImportDialogContent({ open, onOpenChange }: CustomerImportDialogProps) {
  const { t } = useAppTranslation()
  const organization = useOrganization()
  const customerUnit = (count: number) =>
    count === 1
      ? t('workspace.extra.fleetPeopleDeep.customerSingle')
      : t('workspace.extra.fleetPeopleDeep.customerPlural')
  const rowUnit = (count: number) =>
    count === 1
      ? t('workspace.extra.fleetPeopleDeep.rowSingle')
      : t('workspace.extra.fleetPeopleDeep.rowPlural')
  const toast = useToast()
  const client = useQueryClient()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [step, setStep] = useState<Step>('choose')
  const [fileName, setFileName] = useState('')
  const [parsed, setParsed] = useState<ParsedCsv | null>(null)
  const [mapping, setMapping] = useState<ColumnMapping<CustomerImportFieldKey>>({})
  const [existingKeys, setExistingKeys] = useState<ReadonlySet<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null)

  const validation = useMemo(() => {
    if (!parsed) return null
    return validateCustomerImport(parsed, mapping, { existingDocumentKeys: existingKeys })
  }, [parsed, mapping, existingKeys])

  const reset = () => {
    setStep('choose')
    setParsed(null)
    setMapping({})
    setFileName('')
    setError(null)
    setOutcome(null)
  }

  const handleClose = (next: boolean) => {
    onOpenChange(next)
    if (!next) setTimeout(reset, 200)
  }

  /**
   * Reads only the identifiers present in this file so the preview can flag
   * collisions without hitting the 1,000-row API response cap.
   */
  const loadExistingKeys = useCallback(
    async (
      csv: ParsedCsv,
      docCol: number | null | undefined,
      licCol: number | null | undefined,
    ): Promise<ReadonlySet<string>> => {
      const numbers = new Set<string>()
      for (const row of csv.rows) {
        if (docCol != null) {
          const normalized = documentNumberKey(row[docCol] ?? '')
          if (normalized) numbers.add(normalized)
        }
        if (licCol != null) {
          const normalized = documentNumberKey(row[licCol] ?? '')
          if (normalized) numbers.add(normalized)
        }
      }

      const list = [...numbers]
      if (list.length === 0) return new Set()

      const keys = new Set<string>()
      const supabase = getSupabaseClient()
      for (let offset = 0; offset < list.length; offset += 200) {
        const batch = list.slice(offset, offset + 200)
        const { data, error: loadError } = await supabase
          .from('customer_documents')
          .select('document_type, issuing_country, document_number_normalized')
          .eq('organization_id', organization.id)
          .in('document_number_normalized', batch)

        if (loadError) throw loadError
        for (const row of data ?? []) {
          keys.add(
            `${row.document_type}:${row.issuing_country ?? '~~'}:${row.document_number_normalized}`,
          )
        }
      }
      return keys
    },
    [organization.id],
  )

  useEffect(() => {
    if (!parsed) return
    let cancelled = false
    void loadExistingKeys(parsed, mapping.documentNumber, mapping.licenseNumber)
      .then((keys) => {
        if (!cancelled) setExistingKeys(keys)
      })
      .catch((cause) => {
        if (!cancelled) setError(toErrorMessage(cause))
      })
    return () => {
      cancelled = true
    }
  }, [loadExistingKeys, mapping.documentNumber, mapping.licenseNumber, parsed])

  const handleFile = async (file: File) => {
    setError(null)

    if (file.size > 5 * 1024 * 1024) {
      setError(t('workspace.extra.fleetPeopleDeep.fileTooLarge5Mb'))
      return
    }

    const text = await file.text()
    const result = parseCsv(text)

    if (result.headers.length === 0 || result.rows.length === 0) {
      setError(t('workspace.extra.fleetPeopleDeep.csvNoDataRows'))
      return
    }
    if (result.rows.length > MAX_ROWS) {
      setError(
        t('workspace.extra.fleetPeopleDeep.csvTooManyRows', {
          count: result.rows.length,
          max: MAX_ROWS,
        }),
      )
      return
    }

    const guessed = guessCustomerColumnMapping(result.headers)
    try {
      setExistingKeys(await loadExistingKeys(result, guessed.documentNumber, guessed.licenseNumber))
    } catch (cause) {
      setError(toErrorMessage(cause))
      return
    }

    setFileName(file.name)
    setParsed(result)
    setMapping(guessed)
    setStep('map')
  }

  const runImport = useMutation({
    mutationFn: async (rows: CustomerImportRow[]): Promise<ImportOutcome> => {
      const result: ImportOutcome = { imported: 0, failed: [] }

      // Sequential on purpose: a parallel burst would race the identifier
      // uniqueness index against itself and make failures harder to attribute.
      for (const row of rows) {
        if (!row.values) continue

        try {
          const customer = await createCustomer(organization.id, row.values.customer)

          // Documents go through the same schema as one typed into the form,
          // so an imported passport is validated and normalised identically.
          for (const document of [
            row.values.identityDocument
              ? {
                  documentType: row.values.identityDocument.documentType,
                  documentNumber: row.values.identityDocument.documentNumber,
                  issuingCountry: row.values.identityDocument.issuingCountry ?? '',
                  issuedOn: '',
                  expiresOn: row.values.identityDocument.expiresOn ?? '',
                  licenseClasses: '',
                  notes: '',
                }
              : null,
            row.values.driverLicense
              ? {
                  documentType: 'driver_license' as const,
                  documentNumber: row.values.driverLicense.documentNumber,
                  issuingCountry: row.values.driverLicense.issuingCountry ?? '',
                  issuedOn: '',
                  expiresOn: row.values.driverLicense.expiresOn ?? '',
                  licenseClasses: '',
                  notes: '',
                }
              : null,
          ]) {
            if (!document) continue
            const parsed = customerDocumentSchema.safeParse(document)
            if (parsed.success) {
              await createCustomerDocument(organization.id, customer.id, parsed.data)
            }
          }

          result.imported += 1
        } catch (cause) {
          result.failed.push({
            line: row.line,
            name: row.identifier,
            message: toErrorMessage(cause),
          })
        }
      }

      return result
    },
    onSuccess: async (result) => {
      setOutcome(result)
      setStep('result')
      await client.invalidateQueries({ queryKey: customerKeys.all(organization.id) })
      if (result.imported > 0) {
        toast.success(
          t('workspace.extra.fleetPeopleDeep.importedCustomersCount', {
            count: result.imported,
            unit: customerUnit(result.imported),
          }),
          result.failed.length > 0
            ? `${result.failed.length} ${t('workspace.extra.fleetPeopleDeep.notImportedLabel').toLowerCase()}.`
            : undefined,
        )
      }
    },
    onError: (cause: unknown) => setError(toErrorMessage(cause)),
  })

  const downloadTemplate = () => {
    const blob = new Blob([buildCustomerImportTemplate()], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'customer-import-template.csv'
    link.click()
    URL.revokeObjectURL(url)
  }

  const importable = validation?.rows.filter(isImportable) ?? []

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent
        title={t('workspace.extra.fleetPeopleDeep.importCustomersTitle')}
        description={t('workspace.extra.fleetPeopleDeep.importCustomersDesc')}
        size={step === 'map' ? 'xl' : 'lg'}
        footer={
          step === 'map' ? (
            <>
              <p className="text-ink-subtle me-auto text-[0.75rem]">
                {t('workspace.extra.fleetPeopleDeep.importSummaryCounts', {
                  valid: validation?.validCount ?? 0,
                  errors: validation?.errorCount ?? 0,
                  duplicates: validation?.duplicateCount ?? 0,
                })}
              </p>
              <Button variant="ghost" onClick={() => setStep('choose')}>
                {t('workspace.extra.fleetPeopleDeep.chooseAnotherFile')}
              </Button>
              <Button
                variant="primary"
                isLoading={runImport.isPending}
                disabled={importable.length === 0}
                onClick={() => runImport.mutate(importable)}
              >
                {t('workspace.extra.fleetPeopleDeep.importNCustomers', {
                  count: importable.length,
                  unit: customerUnit(importable.length),
                })}
              </Button>
            </>
          ) : step === 'result' ? (
            <Button variant="primary" onClick={() => handleClose(false)}>
              {t('workspace.extra.fleetPeopleDeep.doneBtn')}
            </Button>
          ) : (
            <Button variant="ghost" onClick={() => handleClose(false)}>
              {t('workspace.extra.fleetPeopleDeep.cancelBtn')}
            </Button>
          )
        }
      >
        {error ? (
          <Alert tone="critical" className="mb-4">
            {error}
          </Alert>
        ) : null}

        {step === 'choose' ? (
          <div className="space-y-4">
            <div className="border-line-strong rounded-lg border border-dashed p-8 text-center">
              <FileSpreadsheet className="text-ink-subtle mx-auto size-8" aria-hidden="true" />
              <p className="text-ink mt-3 text-[0.875rem] font-medium">
                {t('workspace.extra.fleetPeopleDeep.chooseCsvFile')}
              </p>
              <p className="text-ink-muted mx-auto mt-1 max-w-sm text-[0.8125rem] leading-5">
                {t('workspace.extra.fleetPeopleDeep.columnNamesHint')}
              </p>

              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,text/csv"
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  if (file) void handleFile(file)
                  event.target.value = ''
                }}
              />

              <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                <Button
                  variant="primary"
                  leadingIcon={<Upload />}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {t('workspace.extra.fleetPeopleDeep.selectFileBtn')}
                </Button>
                <Button variant="secondary" leadingIcon={<Download />} onClick={downloadTemplate}>
                  {t('workspace.extra.fleetPeopleDeep.downloadTemplateBtn')}
                </Button>
              </div>
            </div>

            <p className="text-ink-subtle text-[0.75rem] leading-5">
              {t('workspace.extra.fleetPeopleDeep.customerCsvRulesHint')}
            </p>
          </div>
        ) : null}

        {step === 'map' && parsed && validation ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="neutral">{fileName}</Badge>
              <span className="text-ink-subtle text-[0.75rem]">
                {t('workspace.extra.fleetPeopleDeep.rowsCount', {
                  count: parsed.rows.length,
                  unit: rowUnit(parsed.rows.length),
                })}
              </span>
            </div>

            <section>
              <p className="eyebrow mb-2">
                {t('workspace.extra.fleetPeopleDeep.matchYourColumns')}
              </p>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {CUSTOMER_IMPORT_FIELDS.map((field) => (
                  <label key={field.key} className="space-y-1.5">
                    <span className="text-ink block text-[0.8125rem] font-medium">
                      {field.label}
                    </span>
                    <Select
                      value={mapping[field.key] == null ? '' : String(mapping[field.key])}
                      onChange={(event) =>
                        setMapping((current) => ({
                          ...current,
                          [field.key]:
                            event.target.value === '' ? null : Number(event.target.value),
                        }))
                      }
                      options={[
                        { value: '', label: t('workspace.extra.fleetPeopleDeep.notImportedLabel') },
                        ...parsed.headers.map((header, index) => ({
                          value: String(index),
                          label:
                            header ||
                            t('workspace.extra.fleetPeopleDeep.columnN', { n: index + 1 }),
                        })),
                      ]}
                    />
                  </label>
                ))}
              </div>
            </section>

            <section>
              <p className="eyebrow mb-2">{t('workspace.extra.fleetPeopleDeep.previewLabel')}</p>
              <div className="border-line max-h-72 overflow-auto rounded-lg border">
                <table className="w-full border-collapse text-[0.75rem]">
                  <thead className="bg-surface-muted sticky top-0">
                    <tr className="border-line border-b">
                      <th scope="col" className="eyebrow w-12 px-3 py-2 text-start">
                        {t('workspace.extra.fleetPeopleDeep.rowCol')}
                      </th>
                      <th scope="col" className="eyebrow px-3 py-2 text-start">
                        {t('workspace.extra.fleetPeopleDeep.customerColLabel')}
                      </th>
                      <th scope="col" className="eyebrow px-3 py-2 text-start">
                        {t('workspace.extra.fleetPeopleDeep.identificationColLabel')}
                      </th>
                      <th scope="col" className="eyebrow px-3 py-2 text-start">
                        {t('workspace.extra.fleetPeopleDeep.resultCol')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-line divide-y">
                    {validation.rows.map((row) => {
                      const ok = isImportable(row)
                      const reason =
                        row.issues[0]?.message ??
                        (row.duplicateOfLine !== null
                          ? t('workspace.extra.fleetPeopleDeep.sameDocAsRow', {
                              line: row.duplicateOfLine,
                            })
                          : row.conflictsWithExisting
                            ? t('workspace.extra.fleetPeopleDeep.customerDocAlreadyExists')
                            : null)

                      // Masked even in the preview: the tail is enough to match
                      // a row against the file the person is holding.
                      const identification = row.values?.identityDocument
                        ? `•••• ${documentNumberKey(row.values.identityDocument.documentNumber).slice(-4)}`
                        : row.values?.driverLicense
                          ? `•••• ${documentNumberKey(row.values.driverLicense.documentNumber).slice(-4)}`
                          : '—'

                      return (
                        <tr key={row.line} className={cn(!ok && 'bg-critical-50/40')}>
                          <td data-numeric="" className="text-ink-subtle px-3 py-1.5">
                            {row.line}
                          </td>
                          <td className="text-ink px-3 py-1.5">{row.identifier}</td>
                          <td className="identifier px-3 py-1.5">{identification}</td>
                          <td className="px-3 py-1.5">
                            {ok ? (
                              <span className="text-positive-700 inline-flex items-center gap-1">
                                <CheckCircle2 className="size-3" aria-hidden="true" />
                                {t('workspace.extra.fleetPeopleDeep.readyLabel')}
                              </span>
                            ) : (
                              <span className="text-critical-700 inline-flex items-center gap-1">
                                <AlertTriangle className="size-3 shrink-0" aria-hidden="true" />
                                {reason}
                              </span>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        ) : null}

        {step === 'result' && outcome ? (
          <div className="space-y-4">
            <Alert
              tone={outcome.failed.length === 0 ? 'positive' : 'caution'}
              title={
                outcome.failed.length === 0
                  ? t('workspace.extra.fleetPeopleDeep.importedCustomersCount', {
                      count: outcome.imported,
                      unit: customerUnit(outcome.imported),
                    })
                  : t('workspace.extra.fleetPeopleDeep.importedPartialDesc', {
                      imported: outcome.imported,
                      failed: outcome.failed.length,
                    })
              }
            >
              {outcome.failed.length === 0
                ? t('workspace.extra.fleetPeopleDeep.importedCustomersReadyDesc')
                : t('workspace.extra.fleetPeopleDeep.fixRowsPrompt')}
            </Alert>

            {outcome.failed.length > 0 ? (
              <ul className="divide-line border-line divide-y rounded-lg border">
                {outcome.failed.map((failure) => (
                  <li key={failure.line} className="px-4 py-2.5 text-[0.8125rem]">
                    <span className="text-ink-subtle">
                      {t('workspace.extra.fleetPeopleDeep.rowLineN', { line: failure.line })}
                    </span>{' '}
                    <p className="text-critical-700 mt-0.5 text-[0.75rem]">{failure.message}</p>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
