import { ArrowLeft, ExternalLink } from 'lucide-react'
import { type FormEvent, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'

import { paths, rentalDetailPath } from '@/app/routes/paths'
import {
  Alert,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  PageHeader,
  Select,
  Textarea,
  useToast,
} from '@/components/ui'
import { useCustomerList } from '@/features/customers/queries'
import { useCreatePaymentReceipt } from '@/features/finance/receipts'
import { RENTAL_STATUS_LABELS } from '@/features/rentals/lifecycle'
import {
  useRecordPayment,
  useRentalBoardEntry,
  useRentalContracts,
  useRentalList,
} from '@/features/rentals/queries'
import { PAYMENT_METHOD_OPTIONS } from '@/features/rentals/schemas'
import { useOrganization } from '@/features/workspace/workspace-context'
import { fromDateTimeLocalValue, toDateTimeLocalValue } from '@/lib/datetime/timezone'
import { useAppTranslation } from '@/lib/i18n/i18n'
import {
  formatCurrencyZeroPlaceholder,
  formatMoney,
  minorToDecimalString,
  parseMoneyToMinor,
} from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import type {
  PaymentMethod,
  PaymentPurpose,
  RentalBoardEntry,
  RentalStatus,
} from '@/types/database'

const RENTAL_SORT_PRIORITY: Record<RentalStatus, number> = {
  active: 0,
  reserved: 1,
  draft: 2,
  completed: 3,
  cancelled: 4,
}

function getRentalSuggestedMinor(rental: RentalBoardEntry, purpose: PaymentPurpose): number {
  if (purpose === 'deposit') {
    return Math.max(rental.deposit_minor - rental.deposit_held_minor, 0)
  }
  return Math.max(rental.balance_due_minor, 0)
}

function sortRentalsForReceipt(rentals: readonly RentalBoardEntry[]): RentalBoardEntry[] {
  return [...rentals].sort((a, b) => {
    const aHasDue = a.balance_due_minor > 0 || a.deposit_minor > a.deposit_held_minor ? 0 : 1
    const bHasDue = b.balance_due_minor > 0 || b.deposit_minor > b.deposit_held_minor ? 0 : 1
    if (aHasDue !== bHasDue) return aHasDue - bHasDue

    const aRank = RENTAL_SORT_PRIORITY[a.status] ?? 9
    const bRank = RENTAL_SORT_PRIORITY[b.status] ?? 9
    if (aRank !== bRank) return aRank - bRank

    return new Date(b.starts_at).getTime() - new Date(a.starts_at).getTime()
  })
}

function pickPreferredRental(
  rentals: readonly RentalBoardEntry[],
  purpose: PaymentPurpose,
): RentalBoardEntry | null {
  if (rentals.length === 0) return null
  const withSuggested = rentals.find((r) => getRentalSuggestedMinor(r, purpose) > 0)
  if (withSuggested) return withSuggested
  const live = rentals.find((r) => r.status === 'active' || r.status === 'reserved')
  if (live) return live
  if (rentals.length === 1) return rentals[0] ?? null
  return null
}

function rentalOptionLabel(
  rental: RentalBoardEntry,
  locale: string,
  includeCustomerName: boolean,
): string {
  const parts = [
    rental.reference,
    `${rental.vehicle_make} ${rental.vehicle_model} (${rental.vehicle_plate})`,
    RENTAL_STATUS_LABELS[rental.status],
  ]
  if (includeCustomerName && rental.customer_name) {
    parts.push(rental.customer_name)
  }
  if (rental.balance_due_minor > 0) {
    parts.push(`Due ${formatMoney(rental.balance_due_minor, rental.currency, { locale })}`)
  } else if (rental.deposit_minor > rental.deposit_held_minor) {
    parts.push(
      `Deposit due ${formatMoney(rental.deposit_minor - rental.deposit_held_minor, rental.currency, { locale })}`,
    )
  }
  return parts.join(' · ')
}

export function ReceiptNewPage() {
  const { locale: activeLocale } = useAppTranslation()
  const organization = useOrganization()
  const locale = activeLocale || organization.locale
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const toast = useToast()

  const prefillRentalId = searchParams.get('rentalId')?.trim() ?? ''
  const prefillCustomerId = searchParams.get('customerId')?.trim() ?? ''

  const [customerIdOverride, setCustomerIdOverride] = useState(prefillCustomerId)
  const [rentalSelectionMode, setRentalSelectionMode] = useState<'auto' | 'manual'>(
    prefillRentalId ? 'manual' : 'auto',
  )
  const [rentalIdOverride, setRentalIdOverride] = useState(prefillRentalId)
  const [purpose, setPurpose] = useState<PaymentPurpose>('rental_charge')
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const [amountOverride, setAmountOverride] = useState<string | null>(null)
  const [paidAtLocal, setPaidAtLocal] = useState(() =>
    toDateTimeLocalValue(new Date(), organization.time_zone),
  )
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)

  const prefillRentalQuery = useRentalBoardEntry(prefillRentalId || undefined)
  const customerId =
    customerIdOverride ||
    (prefillRentalQuery.data && prefillRentalQuery.data.status !== 'cancelled'
      ? prefillRentalQuery.data.customer_id
      : '')

  const customersQuery = useCustomerList({ page: 1, pageSize: 200, includeArchived: false })
  const orgRentalsQuery = useRentalList({ status: 'all', pageSize: 100, sort: 'starting_desc' })
  const customerRentalsQuery = useRentalList({
    status: 'all',
    pageSize: 100,
    sort: 'starting_desc',
    customerId: customerId || undefined,
  })

  const customers = useMemo(() => customersQuery.data?.rows ?? [], [customersQuery.data])

  const allRentals = useMemo(() => {
    const map = new Map<string, RentalBoardEntry>()
    const sources: Array<RentalBoardEntry | undefined | null> = [
      prefillRentalQuery.data,
      ...(customerRentalsQuery.data?.rows ?? []),
      ...(orgRentalsQuery.data?.rows ?? []),
    ]
    for (const row of sources) {
      if (row && row.status !== 'cancelled' && !map.has(row.id)) {
        map.set(row.id, row)
      }
    }
    return sortRentalsForReceipt(Array.from(map.values()))
  }, [prefillRentalQuery.data, customerRentalsQuery.data, orgRentalsQuery.data])

  const customerRentals = useMemo(
    () => (customerId ? allRentals.filter((r) => r.customer_id === customerId) : allRentals),
    [allRentals, customerId],
  )

  const rentalId = useMemo(() => {
    if (rentalSelectionMode === 'manual') return rentalIdOverride
    if (!customerId) return ''
    return pickPreferredRental(customerRentals, purpose)?.id ?? ''
  }, [rentalSelectionMode, rentalIdOverride, customerId, customerRentals, purpose])

  const createReceipt = useCreatePaymentReceipt()
  const recordRentalPayment = useRecordPayment(rentalId)

  const selectedRental = useMemo(
    () => (rentalId ? (allRentals.find((r) => r.id === rentalId) ?? null) : null),
    [allRentals, rentalId],
  )

  const currency = selectedRental?.currency ?? organization.default_currency

  const amountInput = useMemo(() => {
    if (amountOverride !== null) return amountOverride
    if (!selectedRental) return ''
    const suggested = getRentalSuggestedMinor(selectedRental, purpose)
    return suggested > 0 ? minorToDecimalString(suggested, selectedRental.currency) : ''
  }, [amountOverride, selectedRental, purpose])

  const customerOptions = useMemo(() => {
    const seen = new Set<string>()
    const opts: Array<{ value: string; label: string }> = [{ value: '', label: 'Select customer…' }]
    for (const c of customers) {
      seen.add(c.customer_id)
      opts.push({
        value: c.customer_id,
        label:
          c.name_ar && c.name_ar !== c.display_name
            ? `${c.display_name} (${c.name_ar})`
            : c.display_name,
      })
    }
    if (prefillRentalQuery.data && !seen.has(prefillRentalQuery.data.customer_id)) {
      opts.push({
        value: prefillRentalQuery.data.customer_id,
        label: prefillRentalQuery.data.customer_name,
      })
    }
    return opts
  }, [customers, prefillRentalQuery.data])

  const isPending = createReceipt.isPending || recordRentalPayment.isPending
  const returnPath =
    prefillRentalId && rentalId === prefillRentalId
      ? rentalDetailPath(prefillRentalId)
      : paths.receipts

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!customerId) {
      setError('Select the customer.')
      return
    }
    const minor = parseMoneyToMinor(amountInput, currency)
    if (minor === null || minor <= 0) {
      setError('Enter an amount greater than zero.')
      return
    }
    const parsedPaid = fromDateTimeLocalValue(paidAtLocal, organization.time_zone)
    if (!parsedPaid) {
      setError('Enter a valid receipt date and time.')
      return
    }

    try {
      const created = rentalId
        ? await recordRentalPayment.mutateAsync({
            amountMinor: minor,
            direction: 'inbound',
            purpose,
            method,
            paidAt: parsedPaid.toISOString(),
            reference: reference.trim() || null,
            notes: notes.trim() || null,
          })
        : await createReceipt.mutateAsync({
            customerId,
            rentalId: null,
            purpose,
            method,
            amountMinor: minor,
            currency,
            paidAt: parsedPaid.toISOString(),
            reference: reference.trim() || null,
            notes: notes.trim() || null,
          })

      toast.success(
        `Receipt ${created.receipt_number || ''} created`.trim(),
        `${formatMoney(created.amount_minor, created.currency, { locale })} recorded${selectedRental ? ` for ${selectedRental.reference}` : ''}.`,
      )
      void navigate(returnPath, { replace: true })
    } catch (err) {
      setError(toErrorMessage(err))
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Link
          to={returnPath}
          className="text-ink-muted hover:text-ink inline-flex items-center gap-1.5 text-[0.8125rem]"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          {prefillRentalId && selectedRental
            ? `Back to ${selectedRental.reference}`
            : 'Payment receipts'}
        </Link>
      </div>

      <PageHeader
        title="Create payment receipt"
        description="Record an inbound customer payment or security deposit and generate a sequential receipt number."
      />

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-6">
        {error ? <Alert tone="critical">{error}</Alert> : null}

        <Card>
          <CardHeader
            title="Customer & rental"
            description="Select the customer and link a rental (Draft, Reserved, Out, or Completed — even before a contract PDF is issued)."
          />
          <CardBody className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Customer" required>
                <Select
                  aria-label="Customer"
                  value={customerId}
                  onChange={(e) => {
                    const nextCustomerId = e.target.value
                    setCustomerIdOverride(nextCustomerId)
                    setRentalSelectionMode('auto')
                    setRentalIdOverride('')
                    setAmountOverride(null)
                  }}
                  options={customerOptions}
                />
              </Field>

              <Field
                label="Rental / contract (optional)"
                hint="All non-cancelled rentals are shown even without an issued contract PDF."
              >
                <Select
                  aria-label="Rental / contract"
                  value={rentalId}
                  onChange={(e) => {
                    const nextRentalId = e.target.value
                    setRentalSelectionMode('manual')
                    setRentalIdOverride(nextRentalId)
                    setAmountOverride(null)
                    if (nextRentalId) {
                      const match = allRentals.find((r) => r.id === nextRentalId)
                      if (match) {
                        setCustomerIdOverride(match.customer_id)
                      }
                    }
                  }}
                  options={[
                    { value: '', label: 'Standalone customer receipt (no rental)' },
                    ...customerRentals.map((r) => ({
                      value: r.id,
                      label: rentalOptionLabel(r, locale, !customerId),
                    })),
                  ]}
                />
              </Field>
            </div>

            {selectedRental ? (
              <SelectedRentalSummary
                rental={selectedRental}
                purpose={purpose}
                locale={locale}
                onFillSuggested={(minor) => {
                  setAmountOverride(minorToDecimalString(minor, selectedRental.currency))
                }}
              />
            ) : customerId && !customerRentalsQuery.isLoading && customerRentals.length === 0 ? (
              <p className="text-ink-subtle text-[0.75rem]">
                This customer has no non-cancelled rentals yet — saving as a standalone customer
                receipt.
              </p>
            ) : null}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Payment details" />
          <CardBody className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={`Amount (${currency})`} required>
                <Input
                  inputMode="decimal"
                  placeholder={formatCurrencyZeroPlaceholder(currency)}
                  value={amountInput}
                  onChange={(e) => setAmountOverride(e.target.value)}
                />
              </Field>
              <Field label="Method" required>
                <Select
                  aria-label="Method"
                  value={method}
                  onChange={(e) => setMethod(e.target.value as PaymentMethod)}
                  options={PAYMENT_METHOD_OPTIONS}
                />
              </Field>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Purpose">
                <Select
                  aria-label="Purpose"
                  value={purpose}
                  onChange={(e) => {
                    setPurpose(e.target.value as PaymentPurpose)
                  }}
                  options={[
                    { value: 'rental_charge', label: 'Rental charge' },
                    { value: 'deposit', label: 'Security deposit' },
                  ]}
                />
              </Field>
              <Field label="Received date & time" required>
                <Input
                  type="datetime-local"
                  value={paidAtLocal}
                  onChange={(e) => setPaidAtLocal(e.target.value)}
                />
              </Field>
            </div>

            <Field label="Reference / transaction #">
              <Input
                maxLength={80}
                placeholder="Card auth, bank ref, cheque #…"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
            </Field>

            <Field label="Notes">
              <Textarea
                rows={3}
                maxLength={500}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </Field>
          </CardBody>
        </Card>

        <div className="border-line flex items-center justify-end gap-2 border-t pt-4">
          <Button
            type="button"
            variant="ghost"
            onClick={() => void navigate(returnPath)}
            disabled={isPending}
          >
            Cancel
          </Button>
          <Button type="submit" variant="primary" isLoading={isPending}>
            Save receipt
          </Button>
        </div>
      </form>
    </div>
  )
}

function SelectedRentalSummary({
  rental,
  purpose,
  locale,
  onFillSuggested,
}: {
  rental: RentalBoardEntry
  purpose: PaymentPurpose
  locale: string
  onFillSuggested: (minor: number) => void
}) {
  const contractsQuery = useRentalContracts(rental.id)
  const latestContract = contractsQuery.data?.[0] ?? null
  const suggestedMinor = getRentalSuggestedMinor(rental, purpose)
  const remainingDeposit = Math.max(rental.deposit_minor - rental.deposit_held_minor, 0)

  return (
    <div className="border-line bg-surface-inset/50 rounded-lg border p-3.5 text-[0.8125rem]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to={rentalDetailPath(rental.id)}
            className="identifier text-brand-700 inline-flex items-center gap-1 font-semibold hover:underline"
          >
            {rental.reference}
            <ExternalLink className="size-3" aria-hidden="true" />
          </Link>
          <Badge tone="neutral">{RENTAL_STATUS_LABELS[rental.status]}</Badge>
          {latestContract ? (
            <Badge tone="positive">
              Contract {latestContract.contract_number} ({latestContract.status})
            </Badge>
          ) : (
            <Badge tone="neutral">Contract not issued yet</Badge>
          )}
        </div>
        {suggestedMinor > 0 ? (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => onFillSuggested(suggestedMinor)}
          >
            Use {purpose === 'deposit' ? 'remaining deposit' : 'balance due'} (
            {formatMoney(suggestedMinor, rental.currency, { locale })})
          </Button>
        ) : null}
      </div>

      <p className="text-ink-muted mt-1.5 text-[0.75rem]">
        {rental.vehicle_make} {rental.vehicle_model} ({rental.vehicle_plate})
      </p>

      <dl className="mt-2.5 grid grid-cols-2 gap-2 text-[0.75rem] sm:grid-cols-4">
        <div>
          <dt className="text-ink-subtle">Total charges</dt>
          <dd className="numeric text-ink font-medium">
            {formatMoney(rental.total_minor, rental.currency, { locale })}
          </dd>
        </div>
        <div>
          <dt className="text-ink-subtle">Paid to date</dt>
          <dd className="numeric text-ink font-medium">
            {formatMoney(rental.amount_paid_minor, rental.currency, { locale })}
          </dd>
        </div>
        <div>
          <dt className="text-ink-subtle">Balance due</dt>
          <dd
            className={
              rental.balance_due_minor > 0
                ? 'numeric text-ink font-semibold'
                : 'numeric text-positive-700 font-semibold'
            }
          >
            {formatMoney(rental.balance_due_minor, rental.currency, { locale })}
          </dd>
        </div>
        <div>
          <dt className="text-ink-subtle">Deposit held / agreed</dt>
          <dd className="numeric text-ink font-medium">
            {formatMoney(rental.deposit_held_minor, rental.currency, { locale })}
            {rental.deposit_minor > 0
              ? ` / ${formatMoney(rental.deposit_minor, rental.currency, { locale })}`
              : ''}
            {remainingDeposit > 0
              ? ` (${formatMoney(remainingDeposit, rental.currency, { locale })} due)`
              : ''}
          </dd>
        </div>
      </dl>
    </div>
  )
}
