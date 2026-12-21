import { Camera, Check, X } from 'lucide-react'
import { useRef, useState } from 'react'

import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  Field,
  Input,
  Select,
  Textarea,
  useToast,
} from '@/components/ui'
import { fromDateTimeLocalValue, toDateTimeLocalValue } from '@/lib/datetime/timezone'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { RentalSwapReason, VehicleCheckReport, VehicleFleetEntry } from '@/types/database'

import { useIssueContract, useSwapVehicle, useUploadConditionPhoto } from '../queries'
import { PHOTO_MIME_TYPES } from '../storage'
import {
  emptyVehicleCheckReport,
  hasVehicleCheckReportData,
  normalizeVehicleCheckReport,
} from '../vehicle-check-report'
import { VehicleCheckReportEditor } from './VehicleCheckReportEditor'
import { VehiclePicker } from './VehiclePicker'

export interface ReplaceVehicleDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  rentalId: string
  currentVehicleLabel: string
  currentLegOdometerOut: number
  endsAt: string
  timeZone: string
  distanceUnit: 'km' | 'mi'
  locale: string
  /** Only enabled for agencies assigned the Bilingual Arabic & English contract template. */
  showVehicleCheckReport?: boolean
  initialVehicleCheckReport?: VehicleCheckReport | null
}

const SWAP_REASON_OPTIONS: ReadonlyArray<{
  value: Exclude<RentalSwapReason, 'initial'>
  label: string
}> = [
  { value: 'maintenance', label: 'Maintenance / service' },
  { value: 'accident', label: 'Accident / breakdown' },
  { value: 'customer_request', label: 'Customer request' },
  { value: 'other', label: 'Other' },
]

function StagedPhotosRow({
  label,
  files,
  onAddFiles,
  onRemoveFile,
  buttonLabel,
}: {
  label: string
  files: readonly File[]
  onAddFiles: (incoming: FileList | null) => void
  onRemoveFile: (index: number) => void
  buttonLabel: string
}) {
  const inputRef = useRef<HTMLInputElement | null>(null)

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-ink-muted text-[0.75rem] font-medium">{label}</span>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          leadingIcon={<Camera className="size-3.5" aria-hidden="true" />}
          onClick={() => inputRef.current?.click()}
        >
          {buttonLabel}
        </Button>
        <input
          ref={inputRef}
          type="file"
          accept={PHOTO_MIME_TYPES.join(',')}
          multiple
          className="sr-only"
          onChange={(event) => {
            onAddFiles(event.target.files)
            event.target.value = ''
          }}
        />
      </div>

      {files.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {files.map((file, index) => (
            <span
              key={`${file.name}-${file.size}-${index}`}
              className="border-line bg-surface text-ink inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[0.75rem]"
            >
              <span className="max-w-[11rem] truncate">{file.name}</span>
              <button
                type="button"
                aria-label={`Remove ${file.name}`}
                onClick={() => onRemoveFile(index)}
                className="text-ink-subtle hover:text-ink rounded-full p-0.5"
              >
                <X className="size-3" aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      ) : null}
    </div>
  )
}

/**
 * Assigns a replacement vehicle mid-rental under the same agreement.
 *
 * Closes the current vehicle segment (odometer in, fuel in, optional maintenance
 * status, optional return photos), opens a new segment on the replacement
 * vehicle (odometer out, fuel out, condition notes, photos, and bilingual check
 * report when enabled), and keeps all driven KM combined against the contract.
 */
export function ReplaceVehicleDialog({
  open,
  onOpenChange,
  rentalId,
  currentVehicleLabel,
  currentLegOdometerOut,
  endsAt,
  timeZone,
  distanceUnit,
  locale,
  showVehicleCheckReport = false,
  initialVehicleCheckReport = null,
}: ReplaceVehicleDialogProps) {
  const { t } = useAppTranslation()
  const toast = useToast()
  const swapVehicle = useSwapVehicle(rentalId)
  const issueContract = useIssueContract(rentalId)
  const uploadPhoto = useUploadConditionPhoto(rentalId)

  const [swappedAtLocal, setSwappedAtLocal] = useState(() =>
    toDateTimeLocalValue(new Date(), timeZone),
  )
  const [reason, setReason] = useState<Exclude<RentalSwapReason, 'initial'>>('maintenance')
  const [oldOdometerIn, setOldOdometerIn] = useState(String(currentLegOdometerOut))
  const [oldFuelIn, setOldFuelIn] = useState('')
  const [markMaintenance, setMarkMaintenance] = useState(true)
  const [returningPhotos, setReturningPhotos] = useState<File[]>([])
  const [returningCheckReport, setReturningCheckReport] = useState<VehicleCheckReport>(() =>
    normalizeVehicleCheckReport(initialVehicleCheckReport),
  )
  const [chosen, setChosen] = useState<VehicleFleetEntry | null>(null)
  const [newOdometerOut, setNewOdometerOut] = useState('')
  const [newFuelOut, setNewFuelOut] = useState('')
  const [replacementConditionNotes, setReplacementConditionNotes] = useState('')
  const [replacementPhotos, setReplacementPhotos] = useState<File[]>([])
  const [replacementCheckReport, setReplacementCheckReport] = useState<VehicleCheckReport>(() =>
    emptyVehicleCheckReport(),
  )
  const [notes, setNotes] = useState('')
  const [reissueContract, setReissueContract] = useState(true)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const swappedAtInstant = fromDateTimeLocalValue(swappedAtLocal, timeZone)
  const pickerFromIso = swappedAtInstant ? swappedAtInstant.toISOString() : null
  const pickerToIso = (() => {
    if (!swappedAtInstant) return null
    const endMs = Math.max(new Date(endsAt).getTime(), swappedAtInstant.getTime() + 60_000)
    return new Date(endMs).toISOString()
  })()

  const handleSelectReplacement = (vehicle: VehicleFleetEntry) => {
    setChosen(vehicle)
    setNewOdometerOut(String(vehicle.odometer))
    setNewFuelOut(
      vehicle.fuel_percent !== null && vehicle.fuel_percent !== undefined
        ? String(vehicle.fuel_percent)
        : '',
    )
    setReplacementCheckReport(emptyVehicleCheckReport())
    setSubmitError(null)
  }

  const appendFiles =
    (setter: React.Dispatch<React.SetStateAction<File[]>>) => (files: FileList | null) => {
      if (!files || files.length === 0) return
      setter((prev) => [...prev, ...Array.from(files)])
    }

  const parseOptionalFuel = (raw: string): number | null | 'invalid' => {
    const trimmed = raw.trim()
    if (trimmed === '') return null
    const val = Number(trimmed)
    if (!Number.isInteger(val) || val < 0 || val > 100) return 'invalid'
    return val
  }

  const submit = async () => {
    setSubmitError(null)
    if (!swappedAtInstant) {
      setSubmitError('Choose a valid swap date and time.')
      return
    }
    if (swappedAtInstant.getTime() > Date.now() + 5 * 60_000) {
      setSubmitError('Swap date and time cannot be in the future.')
      return
    }
    if (!chosen) {
      setSubmitError('Choose a replacement vehicle.')
      return
    }

    const oldOdo = Number.parseInt(oldOdometerIn.trim(), 10)
    if (!Number.isFinite(oldOdo) || oldOdo < currentLegOdometerOut) {
      setSubmitError(
        `Returning odometer must be at least ${currentLegOdometerOut.toLocaleString(locale)} ${distanceUnit}.`,
      )
      return
    }

    const newOdo = Number.parseInt(newOdometerOut.trim(), 10)
    if (!Number.isFinite(newOdo) || newOdo < chosen.odometer) {
      setSubmitError(
        `Replacement outgoing odometer must be at least ${chosen.odometer.toLocaleString(locale)} ${distanceUnit}.`,
      )
      return
    }

    const parsedOldFuel = parseOptionalFuel(oldFuelIn)
    if (parsedOldFuel === 'invalid') {
      setSubmitError('Returning fuel percentage must be between 0 and 100.')
      return
    }
    const parsedNewFuel = parseOptionalFuel(newFuelOut)
    if (parsedNewFuel === 'invalid') {
      setSubmitError('Replacement fuel percentage must be between 0 and 100.')
      return
    }

    const combinedNotes = [
      replacementConditionNotes.trim()
        ? `Condition (${chosen.registration_plate}): ${replacementConditionNotes.trim()}`
        : null,
      notes.trim() || null,
    ]
      .filter((part): part is string => Boolean(part))
      .join(' · ')
      .slice(0, 1000)

    try {
      await swapVehicle.mutateAsync({
        replacementVehicleId: chosen.vehicle_id,
        oldOdometerIn: oldOdo,
        newOdometerOut: newOdo,
        oldFuelIn: parsedOldFuel,
        newFuelOut: parsedNewFuel,
        reason,
        notes: combinedNotes || null,
        swappedAt: swappedAtInstant.toISOString(),
        markOldMaintenance: markMaintenance,
        ...(showVehicleCheckReport
          ? {
              oldCheckReport: hasVehicleCheckReportData(returningCheckReport)
                ? returningCheckReport
                : null,
              newCheckReport: hasVehicleCheckReportData(replacementCheckReport)
                ? replacementCheckReport
                : null,
              updateCheckReport: true,
            }
          : {}),
      })

      for (const file of returningPhotos) {
        await uploadPhoto
          .mutateAsync({
            file,
            phase: 'return',
            caption: `Returned (${currentVehicleLabel})`.slice(0, 160),
          })
          .catch(() => {})
      }

      for (const file of replacementPhotos) {
        await uploadPhoto
          .mutateAsync({
            file,
            phase: 'pickup',
            caption: `Replacement (${chosen.registration_plate}) out`.slice(0, 160),
          })
          .catch(() => {})
      }

      if (reissueContract) {
        try {
          await issueContract.mutateAsync(
            `Replacement vehicle assigned (${chosen.registration_plate})`,
          )
        } catch {
          // Non-blocking: user can still reissue from the Contract card.
        }
      }

      toast.success(
        t('workspace.extra.rentalOps.replacementAssignedToast'),
        t('workspace.extra.rentalOps.replacementActiveBody', {
          plate: chosen.registration_plate,
          unit: distanceUnit,
        }),
      )
      onOpenChange(false)
      setChosen(null)
    } catch (error) {
      const message = toErrorMessage(error)
      setSubmitError(message)
      toast.error(t('workspace.extra.rentalOps.couldNotAssignReplacement'), message)
    }
  }

  const busy = swapVehicle.isPending || issueContract.isPending || uploadPhoto.isPending

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        title={t('workspace.extra.rentalOps.assignReplacementTitle')}
        description={t('workspace.extra.rentalOps.assignReplacementDesc', {
          vehicle: currentVehicleLabel,
        })}
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              onClick={() => void submit()}
              isLoading={busy}
              disabled={!chosen}
            >
              {t('workspace.extra.rentalOps.confirmReplacementBtn')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {submitError ? <Alert tone="critical">{submitError}</Alert> : null}

          <Alert tone="info" title={t('workspace.extra.rentalOps.sameAgreementTitle')}>
            {t('workspace.extra.rentalOps.sameAgreementBody', { unit: distanceUnit })}
          </Alert>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('workspace.extra.rentalOps.swapDateTime')} required>
              <Input
                type="datetime-local"
                value={swappedAtLocal}
                onChange={(event) => setSwappedAtLocal(event.target.value)}
              />
            </Field>
            <Field label={t('workspace.extra.rentalOps.reasonLabel')}>
              <Select
                value={reason}
                onChange={(event) => {
                  const nextReason = event.target.value as Exclude<RentalSwapReason, 'initial'>
                  setReason(nextReason)
                  if (nextReason === 'maintenance' || nextReason === 'accident') {
                    setMarkMaintenance(true)
                  }
                }}
                options={SWAP_REASON_OPTIONS}
              />
            </Field>
          </div>

          <div className="border-line bg-surface-muted space-y-3 rounded-md border p-3">
            <p className="text-ink text-[0.8125rem] font-semibold">
              {t('workspace.extra.rentalOps.returningVehicleLabel', {
                vehicle: currentVehicleLabel,
              })}
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                label={t('workspace.extra.rentalOps.odometerInLabel', { unit: distanceUnit })}
                required
                hint={t('workspace.extra.rentalOps.outAtHint', {
                  value: currentLegOdometerOut.toLocaleString(locale),
                  unit: distanceUnit,
                })}
              >
                <Input
                  inputMode="numeric"
                  value={oldOdometerIn}
                  onChange={(event) => setOldOdometerIn(event.target.value)}
                />
              </Field>
              <Field label={t('workspace.extra.rentalOps.fuelInLabel')}>
                <Input
                  inputMode="numeric"
                  placeholder={t('workspace.extra.rentalOps.optionalPlaceholder')}
                  value={oldFuelIn}
                  onChange={(event) => setOldFuelIn(event.target.value)}
                />
              </Field>
            </div>
            <label className="text-ink flex items-center gap-2 text-[0.8125rem]">
              <input
                type="checkbox"
                checked={markMaintenance}
                onChange={(event) => setMarkMaintenance(event.target.checked)}
                className="accent-brand-600 size-4 rounded"
              />
              <span>{t('workspace.extra.rentalOps.markPreviousMaintenance')}</span>
            </label>
            <StagedPhotosRow
              label={t('workspace.extra.rentalOps.returningConditionPhotosLabel')}
              buttonLabel={t('workspace.extra.rentalOps.attachPhotosBtn')}
              files={returningPhotos}
              onAddFiles={appendFiles(setReturningPhotos)}
              onRemoveFile={(index) =>
                setReturningPhotos((prev) => prev.filter((_, idx) => idx !== index))
              }
            />

            {showVehicleCheckReport ? (
              <div className="border-line bg-surface space-y-2 rounded-md border p-3">
                <div>
                  <p className="text-ink text-[0.8125rem] font-semibold">
                    {t('workspace.extra.rentalOps.vehicleCheckReportTitle')} — {currentVehicleLabel}
                  </p>
                  <p className="text-ink-subtle text-[0.75rem]">
                    {t('workspace.extra.rentalOps.vehicleCheckReportDesc')}
                  </p>
                </div>
                <VehicleCheckReportEditor
                  value={returningCheckReport}
                  onChange={setReturningCheckReport}
                  mode="return"
                />
              </div>
            ) : null}
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-ink text-[0.8125rem] font-semibold">
                {t('workspace.extra.rentalOps.chooseReplacementVehicle')}
              </p>
              {chosen ? (
                <Button type="button" size="sm" variant="ghost" onClick={() => setChosen(null)}>
                  {t('workspace.extra.rentalOps.changeSelectionBtn')}
                </Button>
              ) : null}
            </div>

            {chosen ? (
              <div className="border-brand-300 bg-brand-50/40 flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2.5">
                <div className="flex min-w-0 items-center gap-2">
                  <Check className="text-brand-600 size-4 shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-ink truncate text-[0.875rem] font-semibold">
                      {chosen.make} {chosen.model}
                      {chosen.model_year ? ` (${chosen.model_year})` : ''}
                    </p>
                    <p className="text-ink-subtle text-[0.75rem]">
                      <span className="identifier">{chosen.registration_plate}</span> ·{' '}
                      {t('workspace.extra.rentalOps.recordedHint', {
                        value: chosen.odometer.toLocaleString(locale),
                        unit: distanceUnit,
                      })}
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <VehiclePicker
                from={pickerFromIso}
                to={pickerToIso}
                selectedId={null}
                onSelect={handleSelectReplacement}
                locale={locale}
                excludeRentalId={rentalId}
              />
            )}
          </div>

          {chosen ? (
            <div className="border-line bg-surface-muted space-y-3 rounded-md border p-3">
              <p className="text-ink text-[0.8125rem] font-semibold">
                {t('workspace.extra.rentalOps.replacementHandoverConditionTitle')}
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field
                  label={t('workspace.extra.rentalOps.replacementOdometerOut', {
                    unit: distanceUnit,
                  })}
                  required
                  hint={t('workspace.extra.rentalOps.recordedHint', {
                    value: chosen.odometer.toLocaleString(locale),
                    unit: distanceUnit,
                  })}
                >
                  <Input
                    inputMode="numeric"
                    value={newOdometerOut}
                    onChange={(event) => setNewOdometerOut(event.target.value)}
                  />
                </Field>
                <Field label={t('workspace.extra.rentalOps.replacementFuelOut')}>
                  <Input
                    inputMode="numeric"
                    placeholder="100"
                    value={newFuelOut}
                    onChange={(event) => setNewFuelOut(event.target.value)}
                  />
                </Field>
              </div>

              <Field
                label={t('workspace.extra.rentalOps.replacementConditionLabel')}
                hint={t('workspace.extra.rentalOps.replacementConditionHint')}
              >
                <Textarea
                  value={replacementConditionNotes}
                  rows={2}
                  maxLength={500}
                  placeholder={t('workspace.extra.rentalOps.replacementConditionPlaceholder')}
                  onChange={(event) => setReplacementConditionNotes(event.target.value)}
                />
              </Field>

              <StagedPhotosRow
                label={t('workspace.extra.rentalOps.replacementConditionPhotosLabel')}
                buttonLabel={t('workspace.extra.rentalOps.attachPhotosBtn')}
                files={replacementPhotos}
                onAddFiles={appendFiles(setReplacementPhotos)}
                onRemoveFile={(index) =>
                  setReplacementPhotos((prev) => prev.filter((_, idx) => idx !== index))
                }
              />

              {showVehicleCheckReport ? (
                <div className="border-line bg-surface space-y-2 rounded-md border p-3">
                  <div>
                    <p className="text-ink text-[0.8125rem] font-semibold">
                      {t('workspace.extra.rentalOps.vehicleCheckReportTitle')} — {chosen.make}{' '}
                      {chosen.model} · {chosen.registration_plate}
                    </p>
                    <p className="text-ink-subtle text-[0.75rem]">
                      {t('workspace.extra.rentalOps.vehicleCheckReportDesc')}
                    </p>
                  </div>
                  <VehicleCheckReportEditor
                    value={replacementCheckReport}
                    onChange={setReplacementCheckReport}
                    mode="pickup"
                  />
                </div>
              ) : null}
            </div>
          ) : null}

          <Field label={t('workspace.extra.rentalOps.notesOptional')}>
            <Textarea
              value={notes}
              rows={2}
              maxLength={500}
              placeholder="e.g. Scheduled 20,000 km service / AC repair"
              onChange={(event) => setNotes(event.target.value)}
            />
          </Field>

          <label className="text-ink flex items-center gap-2 text-[0.8125rem]">
            <input
              type="checkbox"
              checked={reissueContract}
              onChange={(event) => setReissueContract(event.target.checked)}
              className="accent-brand-600 size-4 rounded"
            />
            <span>{t('workspace.extra.rentalOps.reissueContractLabel')}</span>
          </label>
        </div>
      </DialogContent>
    </Dialog>
  )
}
