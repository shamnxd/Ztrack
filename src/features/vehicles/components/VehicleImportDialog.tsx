import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, Upload } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'

import { Alert, Badge, Button, Dialog, DialogContent, Select, useToast } from '@/components/ui'
import { useOrganization } from '@/features/workspace/workspace-context'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { toErrorMessage } from '@/lib/supabase/errors'
import { cn } from '@/lib/utils/cn'

import { createVehicle } from '../api'
import {
  IMPORT_FIELDS,
  type ColumnMapping,
  type VehicleImportRow,
  type ParsedCsv,
  buildImportTemplate,
  guessColumnMapping,
  isImportable,
  parseCsv,
  validateImportRows,
} from '../csv'
import { plateComparisonKey } from '../normalise'
import { useVehicleList, vehicleKeys } from '../queries'

type Step = 'choose' | 'map' | 'result'

export interface VehicleImportDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

interface ImportOutcome {
  imported: number
  failed: { line: number; plate: string; message: string }[]
  skipped: number
}

const MAX_ROWS = 500

/**
 * Bulk vehicle import from a CSV export.
 *
 * The file never reaches the server unvalidated: it is parsed in the browser,
 * mapped to our fields, and put through the same schema the Add vehicle form
 * uses. Rows that would not pass that form do not import, and the preview says
 * which and why before anything is written.
 *
 * Partial success is treated as a real outcome rather than an error: importing
 * 47 of 50 rows and naming the three that failed is more useful to an agency
 * than refusing all fifty because of one bad date.
 */
export function VehicleImportDialog(props: VehicleImportDialogProps) {
  // Mounted only while open, so the existing-plate lookup below does not run on
  // every visit to the fleet page for a dialog nobody opened.
  if (!props.open) return null
  return <ImportDialogContent {...props} />
}

function ImportDialogContent({ open, onOpenChange }: VehicleImportDialogProps) {
  const { t } = useAppTranslation()
  const organization = useOrganization()
  const vehicleUnit = (count: number) =>
    count === 1
      ? t('workspace.extra.fleetPeopleDeep.vehicleSingle')
      : t('workspace.extra.fleetPeopleDeep.vehiclePlural')
  const rowUnit = (count: number) =>
    count === 1
      ? t('workspace.extra.fleetPeopleDeep.rowSingle')
      : t('workspace.extra.fleetPeopleDeep.rowPlural')
  const client = useQueryClient()
  const toast = useToast()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [step, setStep] = useState<Step>('choose')
  const [fileName, setFileName] = useState('')
  const [parsed, setParsed] = useState<ParsedCsv | null>(null)
  const [mapping, setMapping] = useState<ColumnMapping>({})
  const [error, setError] = useState<string | null>(null)
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null)

  // Existing plates, so the preview can flag collisions before the database does.
  const existingQuery = useVehicleList({ pageSize: 100, includeArchived: true })
  const existingPlateKeys = useMemo(
    () =>
      new Set(
        (existingQuery.data?.rows ?? []).map((row) => plateComparisonKey(row.registration_plate)),
      ),
    [existingQuery.data],
  )

  const validation = useMemo(() => {
    if (!parsed) return null
    return validateImportRows(parsed, mapping, {
      currency: organization.default_currency,
      existingPlateKeys,
    })
  }, [parsed, mapping, organization.default_currency, existingPlateKeys])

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

    setFileName(file.name)
    setParsed(result)
    setMapping(guessColumnMapping(result.headers))
    setStep('map')
  }

  const runImport = useMutation({
    mutationFn: async (rows: VehicleImportRow[]): Promise<ImportOutcome> => {
      const result: ImportOutcome = { imported: 0, failed: [], skipped: 0 }

      // Sequential on purpose. A parallel burst would race the per-agency plate
      // uniqueness index against itself and make failures harder to attribute.
      for (const row of rows) {
        if (!row.values) continue
        try {
          await createVehicle(organization.id, row.values)
          result.imported += 1
        } catch (cause) {
          result.failed.push({
            line: row.line,
            plate: row.identifier,
            message: toErrorMessage(cause),
          })
        }
      }

      return result
    },
    onSuccess: async (result) => {
      setOutcome(result)
      setStep('result')
      // The same subtree the Add vehicle form invalidates: list, counts and makes.
      await client.invalidateQueries({ queryKey: vehicleKeys.all(organization.id) })
      if (result.imported > 0) {
        toast.success(
          t('workspace.extra.fleetPeopleDeep.importedVehiclesCount', {
            count: result.imported,
            unit: vehicleUnit(result.imported),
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
    const blob = new Blob([buildImportTemplate()], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'fleet-import-template.csv'
    link.click()
    URL.revokeObjectURL(url)
  }

  const importable = validation?.rows.filter(isImportable) ?? []

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent
        title={t('workspace.extra.fleetPeopleDeep.importVehiclesTitle')}
        description={t('workspace.extra.fleetPeopleDeep.importVehiclesDesc')}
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
                {t('workspace.extra.fleetPeopleDeep.importNVehicles', {
                  count: importable.length,
                  unit: vehicleUnit(importable.length),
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
              {t('workspace.extra.fleetPeopleDeep.vehicleCsvRulesHint')}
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
                {IMPORT_FIELDS.map((field) => (
                  <label key={field.key} className="space-y-1.5">
                    <span className="text-ink block text-[0.8125rem] font-medium">
                      {field.label}
                      {field.required ? (
                        <span className="text-critical-600 ms-0.5" aria-hidden="true">
                          *
                        </span>
                      ) : null}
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
                        {t('workspace.extra.fleetPeopleDeep.vehicleColLabel')}
                      </th>
                      <th scope="col" className="eyebrow px-3 py-2 text-start">
                        {t('workspace.extra.fleetPeopleDeep.plateColLabel')}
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
                          ? t('workspace.extra.fleetPeopleDeep.samePlateAsRow', {
                              line: row.duplicateOfLine,
                            })
                          : row.conflictsWithExisting
                            ? t('workspace.extra.fleetPeopleDeep.plateAlreadyInFleet')
                            : null)

                      return (
                        <tr key={row.line} className={cn(!ok && 'bg-critical-50/40')}>
                          <td data-numeric="" className="text-ink-subtle px-3 py-1.5">
                            {row.line}
                          </td>
                          <td className="text-ink px-3 py-1.5">
                            {row.values ? `${row.values.make} ${row.values.model}` : '—'}
                          </td>
                          <td className="identifier px-3 py-1.5">{row.identifier || '—'}</td>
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
                  ? t('workspace.extra.fleetPeopleDeep.importedVehiclesCount', {
                      count: outcome.imported,
                      unit: vehicleUnit(outcome.imported),
                    })
                  : t('workspace.extra.fleetPeopleDeep.importedPartialDesc', {
                      imported: outcome.imported,
                      failed: outcome.failed.length,
                    })
              }
            >
              {outcome.failed.length === 0
                ? t('workspace.extra.fleetPeopleDeep.importedVehiclesReadyDesc')
                : t('workspace.extra.fleetPeopleDeep.fixRowsPrompt')}
            </Alert>

            {outcome.failed.length > 0 ? (
              <ul className="divide-line border-line divide-y rounded-lg border">
                {outcome.failed.map((failure) => (
                  <li key={failure.line} className="px-4 py-2.5 text-[0.8125rem]">
                    <span className="text-ink-subtle">
                      {t('workspace.extra.fleetPeopleDeep.rowLineN', { line: failure.line })}
                    </span>{' '}
                    <span className="identifier">{failure.plate}</span>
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
