import { ArrowLeft } from 'lucide-react'
import { type FormEvent, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import {
  Alert,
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
import { useRentalList } from '@/features/rentals/queries'
import { PAYMENT_METHOD_OPTIONS } from '@/features/rentals/schemas'
import { useShowArabicFields } from '@/features/workspace/useOrganizationSettings'
import { useOrganization } from '@/features/workspace/workspace-context'
import { fromDateTimeLocalValue, toDateTimeLocalValue } from '@/lib/datetime/timezone'
import {
  formatCurrencyZeroPlaceholder,
  formatMoney,
  minorToDecimalString,
  parseMoneyToMinor,
} from '@/lib/money/money'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { PaymentMethod, PaymentPurpose } from '@/types/database'

export function ReceiptNewPage() {
  const organization = useOrganization()
  const showArabicFields = useShowArabicFields()
  const navigate = useNavigate()
  const toast = useToast()
  const createReceipt = useCreatePaymentReceipt()

  const customersQuery = useCustomerList({ page: 1, pageSize: 200, includeArchived: false })
  const rentalsQuery = useRentalList({ page: 1, pageSize: 200 })

  const customers = useMemo(() => customersQuery.data?.rows ?? [], [customersQuery.data])
  const allRentals = useMemo(() => rentalsQuery.data?.rows ?? [], [rentalsQuery.data])

  const [customerId, setCustomerId] = useState('')
  const [rentalId, setRentalId] = useState('')
  const [purpose, setPurpose] = useState<PaymentPurpose>('rental_charge')
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const [amountInput, setAmountInput] = useState('')
  const [paidAtLocal, setPaidAtLocal] = useState(() =>
    toDateTimeLocalValue(new Date(), organization.time_zone),
  )
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)

  const customerRentals = useMemo(
    () =>
      customerId
        ? allRentals.filter((r) => r.customer_id === customerId && r.status !== 'cancelled')
        : allRentals.filter((r) => r.status !== 'cancelled'),
    [allRentals, customerId],
  )

  const currency = organization.default_currency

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
      const created = await createReceipt.mutateAsync({
        customerId,
        rentalId: rentalId || null,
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
        `${formatMoney(created.amount_minor, created.currency, { locale: organization.locale })} recorded.`,
      )
      void navigate(paths.receipts, { replace: true })
    } catch (err) {
      setError(toErrorMessage(err))
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <Link
          to={paths.receipts}
          className="text-ink-muted hover:text-ink inline-flex items-center gap-1.5 text-[0.8125rem]"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Payment receipts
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
            title="Payer & contract"
            description="Choose who made the payment and optionally link it to an active rental."
          />
          <CardBody className="grid gap-4 sm:grid-cols-2">
            <Field label="Customer" required>
              <Select
                value={customerId}
                onChange={(e) => {
                  setCustomerId(e.target.value)
                  setRentalId('')
                }}
                options={[
                  { value: '', label: 'Select customer…' },
                  ...customers.map((c) => ({
                    value: c.customer_id,
                    label:
                      showArabicFields && c.name_ar
                        ? `${c.display_name} (${c.name_ar})`
                        : c.display_name,
                  })),
                ]}
              />
            </Field>

            <Field
              label="Rental contract (optional)"
              hint="Leave standalone or link to reduce an open balance."
            >
              <Select
                value={rentalId}
                onChange={(e) => {
                  const nextRentalId = e.target.value
                  setRentalId(nextRentalId)
                  const match = allRentals.find((r) => r.id === nextRentalId)
                  if (match && !customerId) {
                    setCustomerId(match.customer_id)
                  }
                  if (match && match.balance_due_minor > 0 && amountInput.trim() === '') {
                    setAmountInput(minorToDecimalString(match.balance_due_minor, currency))
                  }
                }}
                options={[
                  { value: '', label: 'Standalone customer receipt (no rental)' },
                  ...customerRentals.map((r) => ({
                    value: r.id,
                    label: `${r.reference} · ${r.vehicle_plate}${
                      r.balance_due_minor > 0
                        ? ` (due ${formatMoney(r.balance_due_minor, r.currency, { locale: organization.locale })})`
                        : ''
                    }`,
                  })),
                ]}
              />
            </Field>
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
                  onChange={(e) => setAmountInput(e.target.value)}
                />
              </Field>
              <Field label="Method" required>
                <Select
                  value={method}
                  onChange={(e) => setMethod(e.target.value as PaymentMethod)}
                  options={PAYMENT_METHOD_OPTIONS}
                />
              </Field>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Purpose">
                <Select
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value as PaymentPurpose)}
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
            onClick={() => void navigate(paths.receipts)}
            disabled={createReceipt.isPending}
          >
            Cancel
          </Button>
          <Button type="submit" variant="primary" isLoading={createReceipt.isPending}>
            Save receipt
          </Button>
        </div>
      </form>
    </div>
  )
}
