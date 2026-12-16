import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Clock, FileCheck2, ShieldCheck } from 'lucide-react'
import { useId, useState, useSyncExternalStore } from 'react'

import { FullPageLoader } from '@/components/feedback/FullPageLoader'
import { Alert, Badge, Button, Card, CardBody, Field, Input } from '@/components/ui'
import {
  type ContractSigningAgreement,
  type ContractSigningPreviewResult,
  blobToPngDataUrl,
  previewContractSigning,
  submitRemoteContractSignature,
} from '@/features/rentals/api'
import { RenterSignaturePad } from '@/features/rentals/components/SignaturePad'
import { VehicleCheckReportEditor } from '@/features/rentals/components/VehicleCheckReportEditor'
import { DEFAULT_BILINGUAL_CLAUSES } from '@/features/rentals/bilingual-terms'
import {
  hasVehicleCheckReportData,
  normalizeVehicleCheckReport,
} from '@/features/rentals/vehicle-check-report'
import { formatDateTime } from '@/lib/datetime/format'
import { formatMoney } from '@/lib/money/money'
import { useDocumentSeo } from '@/lib/seo/useDocumentSeo'
import { toErrorMessage } from '@/lib/supabase/errors'

function subscribeToSigningLocation(callback: () => void): () => void {
  window.addEventListener('hashchange', callback)
  window.addEventListener('popstate', callback)
  return () => {
    window.removeEventListener('hashchange', callback)
    window.removeEventListener('popstate', callback)
  }
}

function readContractSigningToken(): string | null {
  if (typeof window === 'undefined') return null
  const hash = window.location.hash.replace(/^#/, '')
  const hashToken = new URLSearchParams(hash).get('token')?.trim()
  if (hashToken && hashToken.length >= 20) return hashToken
  const queryToken = new URLSearchParams(window.location.search).get('token')?.trim()
  return queryToken && queryToken.length >= 20 ? queryToken : null
}

function useContractSigningToken(): string | null {
  return useSyncExternalStore(subscribeToSigningLocation, readContractSigningToken, () => null)
}

function StatusCard({
  icon,
  tone,
  title,
  subtitle,
  details,
}: {
  icon: React.ReactNode
  tone: 'positive' | 'caution' | 'critical'
  title: string
  subtitle: string
  details?: ReadonlyArray<{ label: string; value: string }>
}) {
  const iconBg =
    tone === 'positive'
      ? 'bg-positive-50 text-positive-600'
      : tone === 'caution'
        ? 'bg-caution-50 text-caution-600'
        : 'bg-critical-50 text-critical-600'

  return (
    <div className="bg-surface-muted flex min-h-dvh w-full items-center justify-center px-4 py-10">
      <Card className="w-full max-w-md">
        <CardBody className="space-y-4 py-8 text-center">
          <div
            className={`mx-auto flex size-12 items-center justify-center rounded-full ${iconBg}`}
          >
            {icon}
          </div>
          <div className="space-y-1.5">
            <h1 className="text-ink text-lg font-semibold">{title}</h1>
            <p className="text-ink-muted text-sm leading-relaxed">{subtitle}</p>
          </div>
          {details && details.length > 0 ? (
            <dl className="border-line bg-surface-muted divide-line divide-y rounded-lg border text-start text-xs">
              {details.map((row) => (
                <div
                  key={row.label}
                  className="flex items-center justify-between gap-4 px-3.5 py-2.5"
                >
                  <dt className="text-ink-subtle">{row.label}</dt>
                  <dd className="text-ink font-medium">{row.value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </CardBody>
      </Card>
    </div>
  )
}

function formatFuel(percent: number | null): string {
  if (percent === null || Number.isNaN(percent)) return '—'
  if (percent <= 12) return 'E (0%)'
  if (percent <= 37) return '1/4'
  if (percent <= 62) return '1/2'
  if (percent <= 87) return '3/4'
  return 'F (100%)'
}

function AgreementSigningForm({
  agreement,
  token,
  onSigned,
}: {
  agreement: ContractSigningAgreement
  token: string
  onSigned: (result: { signedAt: string; contractNumber: string; signerName: string }) => void
}) {
  const isBilingual = agreement.bilingualArabicEnabled
  const locale = agreement.locale || 'en'
  const timeZone = agreement.timeZone || 'UTC'
  const acceptId = useId()
  const [signerName, setSignerName] = useState(agreement.renter.displayName)
  const [signatureBlob, setSignatureBlob] = useState<Blob | null>(null)
  const [acceptedTerms, setAcceptedTerms] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const cash = (minor: number) => formatMoney(minor, agreement.pricing.currency, { locale })

  const fmtDate = (iso: string | null) =>
    iso ? formatDateTime(new Date(iso), { locale, timeZone }) : '—'

  const vehicleName = [agreement.vehicle.make, agreement.vehicle.model].filter(Boolean).join(' ')
  const agencyDisplay = agreement.agency.legalName || agreement.agency.name
  const policies: ReadonlyArray<[string, string, string | null]> = [
    ['Fuel', 'سياسة الوقود', agreement.terms.fuelPolicy],
    ['Mileage', 'المسافة المسموحة', agreement.terms.mileagePolicy],
    ['Late return', 'التأخير في الإرجاع', agreement.terms.lateReturnPolicy],
    ['Damage & excess', 'الأضرار والتحمل', agreement.terms.damagePolicy],
    ['Deposit', 'التأمين / الوديعة', agreement.terms.depositPolicy],
  ]
  const visiblePolicies = policies.filter(([, , v]) => Boolean(v))

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    setSubmitError(null)
    const cleanedName = signerName.trim()
    if (cleanedName.length < 2) {
      setSubmitError('Please enter your full name.')
      return
    }
    if (!acceptedTerms) {
      setSubmitError('Please confirm that you accept the agreement terms.')
      return
    }
    if (!signatureBlob) {
      setSubmitError('Please draw your signature in the box below before submitting.')
      return
    }

    setIsSubmitting(true)
    try {
      const signatureDataUrl = await blobToPngDataUrl(signatureBlob)
      const result = await submitRemoteContractSignature({
        token,
        signerName: cleanedName,
        signatureDataUrl,
        acceptedTerms: true,
      })
      onSigned(result)
    } catch (error) {
      setSubmitError(toErrorMessage(error))
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className="bg-surface-muted min-h-dvh px-3 py-5 sm:px-6 sm:py-8">
      <div className="mx-auto max-w-2xl space-y-4">
        {/* Agency header */}
        <Card>
          <CardBody className="space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 space-y-1">
                {agreement.agency.logoUrl ? (
                  <img
                    src={agreement.agency.logoUrl}
                    alt={agencyDisplay}
                    className="mb-2 max-h-14 max-w-[11rem] object-contain"
                  />
                ) : null}
                <h1 className="text-ink text-base font-bold sm:text-lg">{agencyDisplay}</h1>
                {isBilingual && agreement.agency.nameAr ? (
                  <p dir="rtl" className="text-ink text-sm font-semibold">
                    {agreement.agency.nameAr}
                  </p>
                ) : null}
                {agreement.agency.commercialRegistrationNo ? (
                  <p className="text-ink-subtle text-xs">
                    C.R. No.: {agreement.agency.commercialRegistrationNo}
                  </p>
                ) : null}
                {agreement.agency.addressLine ? (
                  <p className="text-ink-subtle text-xs">{agreement.agency.addressLine}</p>
                ) : null}
                {agreement.agency.phone || agreement.agency.email ? (
                  <p className="text-ink-subtle text-xs">
                    {[agreement.agency.phone, agreement.agency.email].filter(Boolean).join(' · ')}
                  </p>
                ) : null}
              </div>
              <div className="text-start sm:text-end">
                <Badge tone="info">
                  {agreement.contractNumber} · v{agreement.version}
                </Badge>
                <p className="text-ink mt-2 text-sm font-semibold">Car Rental Agreement</p>
                {isBilingual ? (
                  <p dir="rtl" className="text-ink-muted text-sm font-medium">
                    عقد تأجير سيارة
                  </p>
                ) : null}
              </div>
            </div>
          </CardBody>
        </Card>

        {/* Renter, Vehicle & Period Summary */}
        <Card>
          <CardBody className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="border-line bg-surface-muted rounded-lg border p-3">
                <p className="eyebrow text-ink-subtle text-[0.6875rem] uppercase">
                  Renter {isBilingual ? '· المستأجر' : ''}
                </p>
                <p className="text-ink mt-1 text-sm font-semibold">
                  {agreement.renter.displayName}
                </p>
                {isBilingual &&
                agreement.renter.nameAr &&
                agreement.renter.nameAr !== agreement.renter.displayName ? (
                  <p dir="rtl" className="text-ink-muted text-sm font-medium">
                    {agreement.renter.nameAr}
                  </p>
                ) : null}
              </div>

              <div className="border-line bg-surface-muted rounded-lg border p-3">
                <p className="eyebrow text-ink-subtle text-[0.6875rem] uppercase">
                  Vehicle {isBilingual ? '· المركبة' : ''}
                </p>
                <p className="text-ink mt-1 text-sm font-semibold">
                  {vehicleName || '—'}
                  {agreement.vehicle.plate ? ` · ${agreement.vehicle.plate}` : ''}
                </p>
                {isBilingual && agreement.vehicle.modelAr ? (
                  <p dir="rtl" className="text-ink-muted text-xs font-medium">
                    {agreement.vehicle.modelAr}
                  </p>
                ) : null}
                <p className="text-ink-subtle mt-0.5 text-xs">
                  {agreement.vehicle.odometerOut !== null
                    ? `${agreement.vehicle.odometerOut.toLocaleString()} km`
                    : '—'}{' '}
                  · Fuel: {formatFuel(agreement.vehicle.fuelOutPercent)}
                </p>
              </div>
            </div>

            <div className="border-line divide-line grid grid-cols-1 divide-y rounded-lg border sm:grid-cols-2 sm:divide-x sm:divide-y-0">
              <div className="p-3">
                <p className="text-ink-subtle text-xs">Pickup {isBilingual ? '· الاستلام' : ''}</p>
                <p className="text-ink mt-0.5 text-sm font-medium">
                  {fmtDate(agreement.rental.startsAt)}
                </p>
                {agreement.rental.pickupLocation ? (
                  <p className="text-ink-subtle text-xs">{agreement.rental.pickupLocation}</p>
                ) : null}
              </div>
              <div className="p-3">
                <p className="text-ink-subtle text-xs">
                  Return {isBilingual ? '· الإرجاع المتفق عليه' : ''}
                </p>
                <p className="text-ink mt-0.5 text-sm font-medium">
                  {fmtDate(agreement.rental.endsAt)}
                </p>
                {agreement.rental.returnLocation ? (
                  <p className="text-ink-subtle text-xs">{agreement.rental.returnLocation}</p>
                ) : null}
              </div>
            </div>

            {/* Charges & Totals */}
            <div className="border-line overflow-hidden rounded-lg border">
              <div className="divide-line divide-y">
                {agreement.pricing.lineItems.map((item, idx) => (
                  <div
                    key={`${item.description}-${idx}`}
                    className="flex items-center justify-between gap-3 px-3 py-2 text-xs sm:text-sm"
                  >
                    <span className="text-ink-muted min-w-0 flex-1 truncate">
                      {item.description}
                      {item.quantity > 1 ? ` × ${item.quantity}` : ''}
                    </span>
                    <span data-numeric="" className="text-ink shrink-0 font-medium tabular-nums">
                      {cash(item.amountMinor)}
                    </span>
                  </div>
                ))}
              </div>
              <div className="border-line bg-surface-muted space-y-1 border-t px-3 py-2.5 text-xs sm:text-sm">
                <div className="flex justify-between font-semibold text-ink">
                  <span>Total {isBilingual ? '· المجموع' : ''}</span>
                  <span data-numeric="" className="tabular-nums">
                    {cash(agreement.pricing.totalMinor)}
                  </span>
                </div>
                {agreement.pricing.depositMinor > 0 ? (
                  <div className="text-ink-muted flex justify-between">
                    <span>Security deposit {isBilingual ? '· مبلغ التأمين' : ''}</span>
                    <span data-numeric="" className="tabular-nums">
                      {cash(agreement.pricing.depositMinor)}
                    </span>
                  </div>
                ) : null}
                {agreement.pricing.amountPaidMinor > 0 ? (
                  <div className="text-ink-muted flex justify-between">
                    <span>Paid {isBilingual ? '· المدفوع' : ''}</span>
                    <span data-numeric="" className="tabular-nums">
                      {cash(agreement.pricing.amountPaidMinor)}
                    </span>
                  </div>
                ) : null}
                {agreement.pricing.balanceDueMinor > 0 ? (
                  <div className="text-ink flex justify-between font-medium">
                    <span>Balance due {isBilingual ? '· المتبقي' : ''}</span>
                    <span data-numeric="" className="tabular-nums">
                      {cash(agreement.pricing.balanceDueMinor)}
                    </span>
                  </div>
                ) : null}
              </div>
            </div>
          </CardBody>
        </Card>

        {/* Vehicle Check Report (bilingual agreements when marked) */}
        {isBilingual &&
        agreement.vehicle.vehicleCheckReport &&
        hasVehicleCheckReportData(
          normalizeVehicleCheckReport(agreement.vehicle.vehicleCheckReport),
        ) ? (
          <Card>
            <CardBody className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-ink text-sm font-semibold">Vehicle Check Report</h2>
                <span dir="rtl" className="text-ink text-sm font-semibold">
                  تقرير تفتيش للمركبة
                </span>
              </div>
              <VehicleCheckReportEditor
                value={normalizeVehicleCheckReport(agreement.vehicle.vehicleCheckReport)}
                mode="readonly"
              />
            </CardBody>
          </Card>
        ) : null}

        {/* Policies & Terms */}
        {visiblePolicies.length > 0 || agreement.terms.contractTerms || isBilingual ? (
          <Card>
            <CardBody className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-ink text-sm font-semibold">Terms & Conditions</h2>
                {isBilingual ? (
                  <span dir="rtl" className="text-ink text-sm font-semibold">
                    الشروط والأحكام
                  </span>
                ) : null}
              </div>

              {isBilingual && agreement.terms.accidentExcessMinor ? (
                <Alert tone="info">
                  I agree to pay an accident excess of{' '}
                  <strong>{cash(agreement.terms.accidentExcessMinor)}</strong> for each accident
                  encountered by me as mentioned in this agreement.
                </Alert>
              ) : null}

              {visiblePolicies.map(([labelEn, labelAr, text]) => (
                <div key={labelEn} className="text-xs leading-relaxed">
                  <p className="text-ink font-semibold">
                    {labelEn}
                    {isBilingual ? ` · ${labelAr}` : ''}
                  </p>
                  <p className="text-ink-muted whitespace-pre-line">{text}</p>
                </div>
              ))}

              {agreement.terms.contractTerms ? (
                <div className="border-line max-h-56 overflow-y-auto rounded-md border p-3 text-xs leading-relaxed">
                  <p className="text-ink-muted whitespace-pre-line">
                    {agreement.terms.contractTerms}
                  </p>
                </div>
              ) : null}

              {isBilingual ? (
                <div
                  dir="rtl"
                  className="border-line max-h-56 overflow-y-auto rounded-md border p-3 text-xs leading-relaxed"
                >
                  <p className="text-ink-muted whitespace-pre-line">
                    {agreement.terms.contractTermsAr ||
                      DEFAULT_BILINGUAL_CLAUSES.map((clause) => clause.ar).join('\n\n')}
                  </p>
                </div>
              ) : null}
            </CardBody>
          </Card>
        ) : null}

        {/* Signature Capture */}
        <Card>
          <CardBody>
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              <div className="flex items-center gap-2">
                <ShieldCheck className="text-brand-600 size-5 shrink-0" aria-hidden="true" />
                <div>
                  <h2 className="text-ink text-sm font-semibold">
                    Customer signature {isBilingual ? '· توقيع المستأجر' : ''}
                  </h2>
                  <p className="text-ink-subtle text-xs">
                    Confirm your name and draw your signature below to complete this agreement.
                  </p>
                </div>
              </div>

              <Field label="Full name" required>
                <Input
                  value={signerName}
                  onChange={(e) => setSignerName(e.target.value)}
                  maxLength={160}
                  autoComplete="name"
                />
              </Field>

              <RenterSignaturePad
                label="Draw your signature"
                hint="Use your finger on mobile or mouse on desktop."
                clearLabel="Clear"
                placeholderLabel="Sign inside this box"
                signedBadgeLabel="Ready"
                hasSignature={Boolean(signatureBlob)}
                onChange={setSignatureBlob}
                height={180}
              />

              <label
                htmlFor={acceptId}
                className="border-line bg-surface-muted flex cursor-pointer items-start gap-2.5 rounded-lg border p-3 text-xs sm:text-[0.8125rem]"
              >
                <input
                  id={acceptId}
                  type="checkbox"
                  checked={acceptedTerms}
                  onChange={(e) => setAcceptedTerms(e.target.checked)}
                  className="border-line-strong text-brand-600 focus:ring-brand-500 mt-0.5 size-4 shrink-0 rounded"
                />
                <span className="text-ink leading-snug">
                  I confirm that I have read and agree to the rental agreement details and terms &
                  conditions.
                  {isBilingual ? (
                    <span dir="rtl" className="text-ink-muted mt-1 block">
                      أقر بأنني قرأت وأوافق على تفاصيل عقد الإيجار والشروط والأحكام.
                    </span>
                  ) : null}
                </span>
              </label>

              {submitError ? <Alert tone="critical">{submitError}</Alert> : null}

              <Button
                type="submit"
                variant="primary"
                size="lg"
                className="min-h-11 w-full justify-center"
                isLoading={isSubmitting}
              >
                Sign & confirm agreement
              </Button>
            </form>
          </CardBody>
        </Card>
      </div>
    </div>
  )
}

export function ContractSigningPage() {
  useDocumentSeo({ title: 'Sign Rental Agreement', noIndex: true })
  const token = useContractSigningToken()
  const [submitted, setSubmitted] = useState<{
    signedAt: string
    contractNumber: string
    signerName: string
    agencyName: string
  } | null>(null)

  const previewQuery = useQuery<ContractSigningPreviewResult>({
    queryKey: ['contract-signing', 'preview', token],
    queryFn: () => previewContractSigning(token!),
    enabled: Boolean(token) && !submitted,
    retry: false,
  })

  if (!token) {
    return (
      <StatusCard
        icon={<AlertTriangle className="size-6" />}
        tone="critical"
        title="Signing link is invalid"
        subtitle="The contract signing link is missing or incomplete. Please ask the rental agency to send you the full link again."
      />
    )
  }

  if (submitted) {
    return (
      <StatusCard
        icon={<CheckCircle2 className="size-6" />}
        tone="positive"
        title="Agreement signed"
        subtitle="Thank you. Your signature has been recorded and attached to your rental agreement."
        details={[
          { label: 'Agency', value: submitted.agencyName },
          { label: 'Agreement', value: submitted.contractNumber },
          { label: 'Signed by', value: submitted.signerName },
          { label: 'Signed on', value: new Date(submitted.signedAt).toLocaleString() },
        ]}
      />
    )
  }

  if (previewQuery.isPending) {
    return <FullPageLoader label="Loading rental agreement..." />
  }

  if (previewQuery.isError) {
    return (
      <StatusCard
        icon={<AlertTriangle className="size-6" />}
        tone="critical"
        title="Link unavailable"
        subtitle={toErrorMessage(previewQuery.error)}
      />
    )
  }

  const data = previewQuery.data
  if (!data) {
    return <FullPageLoader label="Loading rental agreement..." />
  }

  if (data.state === 'already_signed') {
    return (
      <StatusCard
        icon={<FileCheck2 className="size-6" />}
        tone="positive"
        title="Agreement already signed"
        subtitle="This rental agreement has already been signed and recorded."
        details={[
          { label: 'Agency', value: data.summary.agencyName },
          { label: 'Agreement', value: data.summary.contractNumber },
          ...(data.summary.signerName
            ? [{ label: 'Signed by', value: data.summary.signerName }]
            : []),
        ]}
      />
    )
  }

  if (data.state === 'expired') {
    return (
      <StatusCard
        icon={<Clock className="size-6" />}
        tone="caution"
        title="Signing link expired"
        subtitle="This signing link has expired. Contact the rental agency to request a fresh link."
        details={[
          { label: 'Agency', value: data.summary.agencyName },
          { label: 'Agreement', value: data.summary.contractNumber },
        ]}
      />
    )
  }

  if (data.state === 'revoked') {
    return (
      <StatusCard
        icon={<AlertTriangle className="size-6" />}
        tone="caution"
        title="Signing link replaced or closed"
        subtitle="A newer agreement version or link was issued, or this link was closed. Contact the rental agency for an updated link."
        details={[
          { label: 'Agency', value: data.summary.agencyName },
          { label: 'Agreement', value: data.summary.contractNumber },
        ]}
      />
    )
  }

  if (data.state !== 'pending') {
    return null
  }

  const agencyDisplay = data.agreement.agency.legalName || data.agreement.agency.name
  return (
    <AgreementSigningForm
      agreement={data.agreement}
      token={token}
      onSigned={(result) => setSubmitted({ ...result, agencyName: agencyDisplay })}
    />
  )
}
