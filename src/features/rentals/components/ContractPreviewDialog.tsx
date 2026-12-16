import { useQuery } from '@tanstack/react-query'
import { Download, ExternalLink, Share2 } from 'lucide-react'
import { useState } from 'react'

import { Badge, Button, Dialog, DialogContent, useToast } from '@/components/ui'
import { useOrganization } from '@/features/workspace/workspace-context'
import { formatDateTime, formatIsoDate } from '@/lib/datetime/format'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { getCountryName } from '@/lib/i18n/regions'
import { formatMoney } from '@/lib/money/money'
import { computeTaxBreakdown } from '@/lib/money/tax'
import { openPdfBlobInTab } from '@/lib/pdf/pdf-assets'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { RentalContract } from '@/types/database'

import { resolveContractTemplate } from '../contract-templates'
import { CHARGE_KIND_LABELS, RENTAL_RATE_PLAN_LABELS } from '../pricing'
import { resolveAndRenderContractPdf, signContractImageUrl } from '../storage'
import { normalizeVehicleCheckReport } from '../vehicle-check-report'
import { VehicleCheckReportEditor } from './VehicleCheckReportEditor'

export interface ContractPreviewDialogProps {
  readonly contract: RentalContract | null
  readonly hasPdfContracts?: boolean
  readonly onClose: () => void
  readonly onSharePdf?: (contract: RentalContract) => void
  readonly isSharingPdf?: boolean
  readonly onDownloadPdf?: (contract: RentalContract) => void
  readonly isDownloadingPdf?: boolean
}

function joinAddress(parts: ReadonlyArray<string | null | undefined>): string {
  return parts.filter((part): part is string => Boolean(part && part.trim())).join(', ')
}

export function ContractPreviewDialog({
  contract,
  hasPdfContracts = true,
  onClose,
  onSharePdf,
  isSharingPdf = false,
  onDownloadPdf,
  isDownloadingPdf = false,
}: ContractPreviewDialogProps) {
  const { t } = useAppTranslation()
  const toast = useToast()
  const organization = useOrganization()
  const [isOpeningPdf, setIsOpeningPdf] = useState(false)

  const logoPath = organization?.logo_path ?? contract?.snapshot.agency.logo_path ?? null
  const renterSignaturePath = contract?.renter_signature_path ?? null

  const assetsQuery = useQuery({
    queryKey: ['contract-preview-assets', contract?.id, logoPath, renterSignaturePath],
    enabled: Boolean(contract),
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const safeSign = async (path: string | null) => {
        if (!path) return null
        try {
          return await signContractImageUrl(path, 600)
        } catch {
          return null
        }
      }
      const [logoUrl, renterSignatureUrl] = await Promise.all([
        safeSign(logoPath),
        safeSign(renterSignaturePath),
      ])
      return { logoUrl, renterSignatureUrl }
    },
  })

  if (!contract) return null

  const { snapshot } = contract
  const {
    agency,
    vehicle,
    renter,
    drivers,
    rental,
    pricing,
    handover,
    terms,
    units,
    vehicle_assignments: vehicleAssignments,
  } = snapshot

  const locale = agency.locale || 'en'
  const timeZone = agency.time_zone || 'UTC'
  const isBilingual = resolveContractTemplate(snapshot) === 'bilingual_om'
  const distanceUnit = units?.distance ?? 'km'
  const cash = (minor: number) => formatMoney(minor, pricing.currency, { locale })
  const fmtDateTime = (iso: string) => formatDateTime(new Date(iso), { locale, timeZone })

  const vehicleTitle = [
    vehicle.make,
    vehicle.model,
    vehicle.model_year ? `(${vehicle.model_year})` : null,
  ]
    .filter(Boolean)
    .join(' ')

  const policies: ReadonlyArray<[string, string, string | null | undefined]> = [
    ['Fuel', 'سياسة الوقود', terms?.fuel_policy],
    ['Mileage', 'المسافة المسموحة', terms?.mileage_policy],
    ['Late return', 'التأخير في الإرجاع', terms?.late_return_policy],
    ['Damage', 'الأضرار والتحمل', terms?.damage_policy],
    ['Deposit', 'التأمين / الوديعة', terms?.deposit_policy],
  ]
  const statedPolicies = policies.filter((entry): entry is [string, string, string] =>
    Boolean(entry[2]),
  )

  const totalDriven = handover
    ? (handover.total_driven_km ??
      (handover.pickup_odometer !== null &&
      handover.pickup_odometer !== undefined &&
      handover.return_odometer !== null &&
      handover.return_odometer !== undefined
        ? Math.max(0, handover.return_odometer - handover.pickup_odometer)
        : null))
    : null

  const handleOpenPdf = async () => {
    setIsOpeningPdf(true)
    try {
      const blob = await resolveAndRenderContractPdf(contract, organization)
      const opened = openPdfBlobInTab(blob)
      if (!opened) {
        toast.toast({
          title: t('common.openPdf'),
          description: t('common.popupBlockedOpenPdf'),
          tone: 'info',
        })
      }
    } catch (error) {
      toast.error('Could not produce the contract', toErrorMessage(error))
    } finally {
      setIsOpeningPdf(false)
    }
  }

  const busy = isOpeningPdf || isSharingPdf || isDownloadingPdf

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent
        title={`${contract.contract_number}${contract.version > 1 ? ` · v${contract.version}` : ''}`}
        description={`${renter.display_name} · ${vehicleTitle} (${vehicle.registration_plate})`}
        size="xl"
        footer={
          <div className="flex w-full flex-wrap items-center justify-end gap-2">
            <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
              {t('common.close')}
            </Button>
            {hasPdfContracts ? (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  leadingIcon={<ExternalLink />}
                  isLoading={isOpeningPdf}
                  disabled={isSharingPdf || isDownloadingPdf}
                  onClick={() => void handleOpenPdf()}
                >
                  {t('common.openPdf')}
                </Button>
                {onSharePdf ? (
                  <Button
                    type="button"
                    variant="secondary"
                    leadingIcon={<Share2 />}
                    isLoading={isSharingPdf}
                    disabled={isOpeningPdf || isDownloadingPdf}
                    onClick={() => onSharePdf(contract)}
                  >
                    {t('common.share')}
                  </Button>
                ) : null}
                {onDownloadPdf ? (
                  <Button
                    type="button"
                    variant="primary"
                    leadingIcon={<Download />}
                    isLoading={isDownloadingPdf}
                    disabled={isOpeningPdf || isSharingPdf}
                    onClick={() => onDownloadPdf(contract)}
                  >
                    {t('common.downloadPdf')}
                  </Button>
                ) : null}
              </>
            ) : null}
          </div>
        }
      >
        <div className="border-line space-y-5 rounded-lg border bg-white p-4 text-xs text-slate-900 shadow-xs sm:p-7">
          {/* Masthead */}
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-900 pb-4">
            <div className="min-w-0 space-y-0.5">
              {assetsQuery.data?.logoUrl ? (
                <img
                  src={assetsQuery.data.logoUrl}
                  alt={agency.name}
                  className="mb-2 max-h-14 max-w-44 object-contain"
                />
              ) : null}
              <p className="text-base font-bold text-slate-900">
                {agency.legal_name || agency.name}
              </p>
              {isBilingual && agency.name_ar ? (
                <p dir="rtl" className="text-sm font-semibold text-slate-800">
                  {agency.name_ar}
                </p>
              ) : null}
              {agency.commercial_registration_no ? (
                <p className="text-slate-600">C.R. No.: {agency.commercial_registration_no}</p>
              ) : null}
              {joinAddress([
                agency.address_line1,
                agency.address_line2,
                agency.city,
                agency.region,
                agency.postal_code,
                agency.country_code ? getCountryName(agency.country_code, locale) : null,
              ]) ? (
                <p className="text-slate-600">
                  {joinAddress([
                    agency.address_line1,
                    agency.address_line2,
                    agency.city,
                    agency.region,
                    agency.postal_code,
                    agency.country_code ? getCountryName(agency.country_code, locale) : null,
                  ])}
                </p>
              ) : null}
              {[agency.phone, agency.email, agency.website].filter(Boolean).length > 0 ? (
                <p className="text-slate-600">
                  {[agency.phone, agency.email, agency.website].filter(Boolean).join(' · ')}
                </p>
              ) : null}
              {agency.tax_identifier ? (
                <p className="text-slate-600">Tax ID: {agency.tax_identifier}</p>
              ) : null}
            </div>

            <div className="space-y-1 text-start sm:text-end">
              <p className="text-[0.6875rem] font-bold tracking-widest text-slate-500 uppercase">
                Rental Agreement {isBilingual ? '· عقد تأجير سيارة' : ''}
              </p>
              <p className="identifier text-sm font-bold text-slate-900">
                {snapshot.contract_number}
              </p>
              <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
                <Badge tone={contract.status === 'signed' ? 'positive' : 'info'}>
                  {contract.status}
                </Badge>
                {snapshot.version > 1 ? <Badge tone="neutral">v{snapshot.version}</Badge> : null}
              </div>
              <p className="text-slate-500">Issued {fmtDateTime(snapshot.issued_at)}</p>
              {contract.signed_at ? (
                <p className="text-slate-500">Signed {fmtDateTime(contract.signed_at)}</p>
              ) : null}
            </div>
          </div>

          {/* Renter & Vehicle */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <section className="rounded-md border border-slate-200 bg-slate-50 p-3.5">
              <h4 className="mb-2 text-[0.6875rem] font-bold tracking-wider text-slate-500 uppercase">
                Renter {isBilingual ? '· المستأجر' : ''}
              </h4>
              <dl className="space-y-1">
                <InfoRow label="Name" value={renter.display_name} strong />
                {renter.name_ar && renter.name_ar !== renter.display_name ? (
                  <InfoRow label="Name (AR)" value={renter.name_ar} />
                ) : null}
                {renter.date_of_birth ? (
                  <InfoRow label="Date of birth" value={formatIsoDate(renter.date_of_birth)} />
                ) : null}
                {renter.nationality_country_code ? (
                  <InfoRow
                    label="Nationality"
                    value={getCountryName(renter.nationality_country_code, locale)}
                  />
                ) : null}
                {renter.phone ? <InfoRow label="Phone" value={renter.phone} /> : null}
                {renter.email ? <InfoRow label="Email" value={renter.email} /> : null}
                <InfoRow
                  label="Address"
                  value={
                    joinAddress([
                      renter.address_line1,
                      renter.address_line2,
                      renter.city,
                      renter.region,
                      renter.postal_code,
                      renter.country_code ? getCountryName(renter.country_code, locale) : null,
                    ]) || '—'
                  }
                />
                {renter.identity_documents?.map((doc) => (
                  <InfoRow
                    key={`${doc.document_type}-${doc.document_number}`}
                    label={doc.document_type === 'passport' ? 'Passport' : 'ID'}
                    value={[
                      doc.document_number,
                      doc.issuing_country ? getCountryName(doc.issuing_country, locale) : null,
                      doc.expires_on ? `exp. ${formatIsoDate(doc.expires_on)}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  />
                ))}
              </dl>
            </section>

            <section className="rounded-md border border-slate-200 bg-slate-50 p-3.5">
              <h4 className="mb-2 text-[0.6875rem] font-bold tracking-wider text-slate-500 uppercase">
                Vehicle {isBilingual ? '· المركبة' : ''}
              </h4>
              <dl className="space-y-1">
                <InfoRow label="Vehicle" value={vehicleTitle} strong />
                <InfoRow label="Plate" value={vehicle.registration_plate} strong />
                {vehicle.vin ? <InfoRow label="VIN" value={vehicle.vin} /> : null}
                {vehicle.color ? <InfoRow label="Colour" value={vehicle.color} /> : null}
                <InfoRow
                  label="Spec"
                  value={
                    [
                      vehicle.transmission,
                      vehicle.fuel_type,
                      vehicle.seats ? `${vehicle.seats} seats` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ') || '—'
                  }
                />
                {rental.rate_plan ? (
                  <InfoRow label="Rate plan" value={RENTAL_RATE_PLAN_LABELS[rental.rate_plan]} />
                ) : null}
                {rental.kms_allowed !== null && rental.kms_allowed !== undefined ? (
                  <InfoRow
                    label="Allowance"
                    value={`${rental.kms_allowed.toLocaleString(locale)} ${distanceUnit}${
                      (rental.excess_km_rate_minor ?? 0) > 0
                        ? ` · ${cash(rental.excess_km_rate_minor ?? 0)}/${distanceUnit} excess`
                        : ''
                    }`}
                  />
                ) : null}
                {rental.documents_deposited ? (
                  <InfoRow label="Docs deposited" value={rental.documents_deposited} />
                ) : null}
              </dl>
            </section>
          </div>

          {/* Hire Period */}
          <section className="space-y-2">
            <h4 className="text-[0.6875rem] font-bold tracking-wider text-slate-500 uppercase">
              Hire Period {isBilingual ? '· مدة الإيجار' : ''}
            </h4>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5">
                <dl className="space-y-1">
                  <InfoRow label="Collection" value={fmtDateTime(rental.starts_at)} strong />
                  <InfoRow label="From" value={rental.pickup_location || agency.city || '—'} />
                </dl>
              </div>
              <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5">
                <dl className="space-y-1">
                  <InfoRow label="Return" value={fmtDateTime(rental.ends_at)} strong />
                  <InfoRow
                    label="To"
                    value={rental.return_location || rental.pickup_location || '—'}
                  />
                </dl>
              </div>
            </div>
            {rental.original_ends_at && rental.original_ends_at !== rental.ends_at ? (
              <p className="text-slate-600">
                Extended from {fmtDateTime(rental.original_ends_at)}.
              </p>
            ) : null}
          </section>

          {/* Authorised Drivers */}
          {drivers && drivers.length > 0 ? (
            <section className="space-y-2">
              <h4 className="text-[0.6875rem] font-bold tracking-wider text-slate-500 uppercase">
                Authorised Drivers {isBilingual ? '· السائقون المصرح لهم' : ''}
              </h4>
              <div className="overflow-x-auto rounded-md border border-slate-200">
                <table className="w-full text-start">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[0.6875rem] text-slate-500 uppercase">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Driver</th>
                      <th className="px-3 py-2 font-semibold">Role</th>
                      <th className="px-3 py-2 font-semibold">Licence</th>
                      <th className="px-3 py-2 text-end font-semibold">Expires</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {drivers.map((driver) => (
                      <tr key={driver.customer_id}>
                        <td className="px-3 py-2 font-medium text-slate-900">
                          {driver.display_name}
                        </td>
                        <td className="px-3 py-2 text-slate-600">
                          {driver.role === 'primary' ? 'Primary' : 'Additional'}
                        </td>
                        <td className="px-3 py-2 text-slate-700">
                          {[
                            driver.license_number ?? '—',
                            driver.license_country
                              ? getCountryName(driver.license_country, locale)
                              : null,
                            driver.license_classes?.length
                              ? driver.license_classes.join('/')
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </td>
                        <td className="px-3 py-2 text-end text-slate-700">
                          {driver.license_expires_on
                            ? formatIsoDate(driver.license_expires_on)
                            : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

          {/* Vehicle Swaps */}
          {vehicleAssignments && vehicleAssignments.length > 1 ? (
            <section className="space-y-2">
              <h4 className="text-[0.6875rem] font-bold tracking-wider text-slate-500 uppercase">
                Vehicle Swap History
              </h4>
              <div className="overflow-x-auto rounded-md border border-slate-200">
                <table className="w-full text-start">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[0.6875rem] text-slate-500 uppercase">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Vehicle</th>
                      <th className="px-3 py-2 font-semibold">Reason</th>
                      <th className="px-3 py-2 font-semibold">Odometer</th>
                      <th className="px-3 py-2 text-end font-semibold">Driven</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {vehicleAssignments.map((leg) => (
                      <tr key={leg.sequence_no}>
                        <td className="px-3 py-2 font-medium text-slate-900">
                          #{leg.sequence_no} {leg.make} {leg.model} · {leg.registration_plate}
                        </td>
                        <td className="px-3 py-2 text-slate-600">{leg.swap_reason}</td>
                        <td className="px-3 py-2 text-slate-700">
                          {leg.odometer_out.toLocaleString(locale)} →{' '}
                          {leg.odometer_in !== null
                            ? leg.odometer_in.toLocaleString(locale)
                            : 'Out'}
                        </td>
                        <td className="px-3 py-2 text-end text-slate-700">
                          {leg.driven_km !== null
                            ? `${leg.driven_km.toLocaleString(locale)} ${distanceUnit}`
                            : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

          {/* Charges & Totals */}
          <section className="space-y-3">
            <h4 className="text-[0.6875rem] font-bold tracking-wider text-slate-500 uppercase">
              Charges {isBilingual ? '· الرسوم والمبالغ' : ''}
            </h4>
            {pricing.line_items && pricing.line_items.length > 0 ? (
              <div className="overflow-x-auto rounded-md border border-slate-200">
                <table className="w-full text-start">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[0.6875rem] text-slate-500 uppercase">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Type</th>
                      <th className="px-3 py-2 font-semibold">Description</th>
                      <th className="px-3 py-2 text-end font-semibold">Qty</th>
                      <th className="px-3 py-2 text-end font-semibold">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {pricing.line_items.map((line, index) => (
                      <tr key={`${line.kind}-${index}`}>
                        <td className="px-3 py-2 text-slate-600">
                          {CHARGE_KIND_LABELS[line.kind] ?? line.kind}
                        </td>
                        <td className="px-3 py-2 text-slate-900">{line.description}</td>
                        <td className="px-3 py-2 text-end text-slate-700">{line.quantity}</td>
                        <td className="numeric px-3 py-2 text-end font-medium text-slate-900">
                          {cash(line.amount_minor)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}

            <div className="ms-auto max-w-xs space-y-1">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span className="numeric">
                  {cash(pricing.subtotal_minor ?? pricing.total_minor)}
                </span>
              </div>
              {(pricing.discount_minor ?? 0) > 0 ? (
                <div className="flex justify-between text-slate-600">
                  <span>Discount</span>
                  <span className="numeric">−{cash(pricing.discount_minor ?? 0)}</span>
                </div>
              ) : null}
              {(pricing.tax_rate_bps ?? 0) > 0 || (pricing.tax_minor ?? 0) > 0
                ? computeTaxBreakdown({
                    taxMinor: pricing.tax_minor ?? 0,
                    taxRateBps: pricing.tax_rate_bps ?? 0,
                    taxLabel: pricing.tax_label ?? null,
                    countryCode: agency.country_code ?? null,
                  }).map((line) => (
                    <div key={line.label} className="flex justify-between text-slate-600">
                      <span>
                        {line.label} ({line.rateText})
                      </span>
                      <span className="numeric">{cash(line.amountMinor)}</span>
                    </div>
                  ))
                : null}
              <div className="flex justify-between border-t border-slate-900 pt-1.5 text-sm font-bold text-slate-900">
                <span>Total</span>
                <span className="numeric">{cash(pricing.total_minor)}</span>
              </div>
              {(pricing.deposit_minor ?? 0) > 0 ? (
                <p className="pt-1 text-end text-[0.7rem] text-slate-500">
                  Refundable deposit {cash(pricing.deposit_minor ?? 0)}, held separately.
                </p>
              ) : null}
            </div>
          </section>

          {/* Handover Condition */}
          {handover && (handover.picked_up_at || handover.returned_at) ? (
            <section className="space-y-2">
              <h4 className="text-[0.6875rem] font-bold tracking-wider text-slate-500 uppercase">
                Condition at Handover
              </h4>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5">
                  <dl className="space-y-1">
                    <InfoRow
                      label="Collected"
                      value={
                        handover.picked_up_at
                          ? fmtDateTime(handover.picked_up_at)
                          : 'Not yet collected'
                      }
                    />
                    <InfoRow
                      label="Odometer"
                      value={
                        handover.pickup_odometer === null
                          ? '—'
                          : `${handover.pickup_odometer.toLocaleString(locale)} ${distanceUnit}`
                      }
                    />
                    <InfoRow
                      label="Fuel"
                      value={
                        handover.pickup_fuel_percent === null
                          ? '—'
                          : `${handover.pickup_fuel_percent}%`
                      }
                    />
                    {handover.pickup_condition_notes ? (
                      <InfoRow label="Notes" value={handover.pickup_condition_notes} />
                    ) : null}
                  </dl>
                </div>
                <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5">
                  <dl className="space-y-1">
                    <InfoRow
                      label="Returned"
                      value={
                        handover.returned_at
                          ? fmtDateTime(handover.returned_at)
                          : 'Not yet returned'
                      }
                    />
                    <InfoRow
                      label="Odometer"
                      value={
                        handover.return_odometer === null
                          ? '—'
                          : `${handover.return_odometer.toLocaleString(locale)} ${distanceUnit}`
                      }
                    />
                    <InfoRow
                      label="Fuel"
                      value={
                        handover.return_fuel_percent === null
                          ? '—'
                          : `${handover.return_fuel_percent}%`
                      }
                    />
                    {handover.return_condition_notes ? (
                      <InfoRow label="Notes" value={handover.return_condition_notes} />
                    ) : null}
                  </dl>
                </div>
              </div>
              {totalDriven !== null ? (
                <p className="text-slate-600">
                  Total distance driven: {totalDriven.toLocaleString(locale)} {distanceUnit}
                </p>
              ) : null}
            </section>
          ) : null}

          {isBilingual ? (
            <section className="space-y-2">
              <h4 className="text-[0.6875rem] font-bold tracking-wider text-slate-500 uppercase">
                Vehicle Check Report · تقرير تفتيش للمركبة
              </h4>
              <VehicleCheckReportEditor
                value={normalizeVehicleCheckReport(handover?.vehicle_check_report)}
                mode="readonly"
              />
            </section>
          ) : null}

          {/* Terms and Conditions */}
          {terms &&
          (terms.contract_terms || terms.contract_terms_ar || statedPolicies.length > 0) ? (
            <section className="space-y-2">
              <h4 className="text-[0.6875rem] font-bold tracking-wider text-slate-500 uppercase">
                Terms and Conditions {isBilingual ? '· الشروط والأحكام' : ''}
              </h4>
              {statedPolicies.map(([label, labelAr, text]) => (
                <div key={label} className="space-y-0.5">
                  <p className="font-semibold text-slate-800">
                    {label} {isBilingual ? `· ${labelAr}` : ''}
                  </p>
                  <p className="whitespace-pre-wrap text-slate-700">{text}</p>
                </div>
              ))}
              {terms.contract_terms ? (
                <p className="whitespace-pre-wrap text-slate-700">{terms.contract_terms}</p>
              ) : null}
              {isBilingual && terms.contract_terms_ar ? (
                <p dir="rtl" className="whitespace-pre-wrap text-slate-700">
                  {terms.contract_terms_ar}
                </p>
              ) : null}
            </section>
          ) : null}

          {/* Signatures */}
          <div className="grid grid-cols-1 gap-6 pt-3 sm:grid-cols-2">
            <div>
              <div className="flex min-h-14 items-end pb-1">
                {assetsQuery.data?.renterSignatureUrl ? (
                  <img
                    src={assetsQuery.data.renterSignatureUrl}
                    alt={`Signature of ${renter.display_name}`}
                    className="max-h-14 max-w-44 object-contain"
                  />
                ) : null}
              </div>
              <div className="border-t border-slate-900 pt-1.5 text-slate-600">
                Renter — {contract.renter_signature_name || renter.display_name}
              </div>
            </div>
            <div>
              <div className="min-h-14 pb-1" />
              <div className="border-t border-slate-900 pt-1.5 text-slate-600">
                For {agency.name}
                {contract.agency_signature_name ? ` (${contract.agency_signature_name})` : ''}
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function InfoRow({
  label,
  value,
  strong = false,
}: {
  label: string
  value: string
  strong?: boolean
}) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="shrink-0 text-slate-500">{label}</dt>
      <dd className={strong ? 'text-end font-semibold text-slate-900' : 'text-end text-slate-800'}>
        {value}
      </dd>
    </div>
  )
}
