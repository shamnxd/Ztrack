import type { InvoicePdfData } from '@/features/finance/invoice-data'
import { INVOICE_STATUS_LABELS } from '@/features/finance/invoices'
import { formatDate, formatDateTime, parseIsoDate } from '@/lib/datetime/format'
import { formatMoney } from '@/lib/money/money'
import { computeTaxBreakdown } from '@/lib/money/tax'
import { cn } from '@/lib/utils/cn'

export interface InvoicePaperPreviewProps {
  data: InvoicePdfData
  className?: string
}

/**
 * Monochrome A4-proportioned invoice sheet mirroring `InvoiceDocument` so
 * agencies see the exact document hierarchy live in Settings and in the
 * invoice preview dialog without waiting for PDF compilation.
 */
export function InvoicePaperPreview({ data, className }: InvoicePaperPreviewProps) {
  const { agency, customer, rental } = data
  const locale = agency.locale || 'en'
  const timeZone = agency.timeZone || 'UTC'

  const cash = (minor: number) => formatMoney(minor, data.currency, { locale })

  const issuedFormatted = formatDate(
    parseIsoDate(data.issuedOn, timeZone) ?? new Date(data.issuedOn),
    { locale, timeZone },
  )
  const dueFormatted = data.dueOn
    ? formatDate(parseIsoDate(data.dueOn, timeZone) ?? new Date(data.dueOn), {
        locale,
        timeZone,
      })
    : null

  const minimalHeadline =
    data.documentType === 'credit_note'
      ? `Total credit ${cash(data.totalMinor)}`
      : data.status === 'paid' || data.balanceDueMinor === 0
        ? `${cash(data.totalMinor)} paid`
        : data.balanceDueMinor !== null
          ? `${cash(data.balanceDueMinor)}${dueFormatted ? ` due ${dueFormatted}` : ' due'}`
          : `${cash(data.totalMinor)}${dueFormatted ? ` due ${dueFormatted}` : ''}`

  const contactItems = [agency.phone, agency.email, agency.website].filter(Boolean)

  return (
    <div
      className={cn(
        'border-line border bg-white p-6 text-xs text-slate-900 shadow-xs sm:p-8',
        className,
      )}
    >
      {data.preset === 'minimal' ? (
        <div className="mb-6 flex flex-wrap items-start justify-between gap-6">
          <div>
            <h2 className="text-xl font-bold tracking-tight text-slate-900">
              {data.documentType === 'credit_note' ? 'Credit note' : 'Invoice'}
            </h2>
            <dl className="mt-2.5 w-60 space-y-1 text-xs">
              <div className="flex justify-between">
                <dt className="text-slate-500">Invoice number</dt>
                <dd className="font-semibold text-slate-900">{data.invoiceNumber}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Date of issue</dt>
                <dd className="font-semibold text-slate-900">{issuedFormatted}</dd>
              </div>
              {dueFormatted ? (
                <div className="flex justify-between">
                  <dt className="text-slate-500">Date due</dt>
                  <dd className="font-semibold text-slate-900">{dueFormatted}</dd>
                </div>
              ) : null}
              {rental ? (
                <div className="flex justify-between">
                  <dt className="text-slate-500">Contract</dt>
                  <dd className="font-semibold text-slate-900">{rental.reference}</dd>
                </div>
              ) : null}
              <div className="flex justify-between">
                <dt className="text-slate-500">Status</dt>
                <dd className="font-semibold text-slate-900">
                  {INVOICE_STATUS_LABELS[data.status]}
                </dd>
              </div>
            </dl>
          </div>
          <div className="text-end">
            {agency.logoUrl ? (
              <img
                src={agency.logoUrl}
                alt={`${agency.name} logo`}
                className="ms-auto max-h-9 max-w-32 object-contain"
              />
            ) : (
              <p className="text-sm font-bold text-slate-900">{agency.name}</p>
            )}
          </div>
        </div>
      ) : (
        <div
          className={cn(
            'mb-6 flex flex-wrap items-start justify-between gap-6 pb-4',
            data.preset === 'classic' && 'border-b border-slate-900',
            data.preset === 'modern' && 'border-t-2 border-slate-900 pt-4',
            data.preset === 'executive' && 'border border-slate-300 bg-slate-50 px-4 py-3',
          )}
        >
          <div className="space-y-0.5">
            {agency.logoUrl ? (
              <img
                src={agency.logoUrl}
                alt={`${agency.name} logo`}
                className="mb-2 max-h-9 max-w-32 object-contain"
              />
            ) : null}
            <p className="text-sm font-bold text-slate-900">{agency.legalName || agency.name}</p>
            {agency.addressLines.map((line, i) => (
              <p key={`ag-${i}`} className="text-slate-600">
                {line}
              </p>
            ))}
            {contactItems.length > 0 ? (
              <p className="text-slate-600">{contactItems.join(' · ')}</p>
            ) : null}
            {agency.taxIdentifier ? (
              <p className="pt-0.5 text-slate-800">Tax ID: {agency.taxIdentifier}</p>
            ) : null}
          </div>

          <div className="text-end">
            <p className="text-lg font-bold tracking-wide text-slate-900 uppercase">
              {data.documentType === 'credit_note' ? 'Credit note' : 'Invoice'}
            </p>
            <p className="mt-0.5 font-semibold text-slate-900">{data.invoiceNumber}</p>
            <p className="mt-1 text-slate-600">Issued: {issuedFormatted}</p>
            {dueFormatted ? <p className="text-slate-600">Due: {dueFormatted}</p> : null}
            {rental ? <p className="text-slate-600">Contract: {rental.reference}</p> : null}
            <p className="text-slate-600">Status: {INVOICE_STATUS_LABELS[data.status]}</p>
          </div>
        </div>
      )}

      {/* Parties */}
      <div
        className={cn(
          'mb-5 grid gap-6 sm:grid-cols-2',
          data.preset === 'modern' && 'border-y border-slate-300 py-3 sm:grid-cols-3',
          data.preset === 'executive' && 'border border-slate-300 p-3',
        )}
      >
        {data.preset === 'minimal' || data.preset === 'modern' ? (
          <div className="space-y-0.5">
            <p className="text-[10px] font-bold tracking-wider text-slate-500 uppercase">From</p>
            <p className="font-semibold text-slate-900">{agency.legalName || agency.name}</p>
            {agency.addressLines.map((line, i) => (
              <p key={`ag2-${i}`} className="text-slate-600">
                {line}
              </p>
            ))}
            {contactItems.length > 0 ? (
              <p className="text-slate-600">{contactItems.join(' · ')}</p>
            ) : null}
            {agency.taxIdentifier ? (
              <p className="text-slate-800">Tax ID: {agency.taxIdentifier}</p>
            ) : null}
          </div>
        ) : null}

        <div className="space-y-0.5">
          <p className="text-[10px] font-bold tracking-wider text-slate-500 uppercase">Bill to</p>
          <p className="font-semibold text-slate-900">{customer.displayName}</p>
          {customer.taxIdentifier ? (
            <p className="text-slate-700">GSTIN / Tax ID: {customer.taxIdentifier}</p>
          ) : null}
          {customer.addressLines.map((line, i) => (
            <p key={`cust-${i}`} className="text-slate-600">
              {line}
            </p>
          ))}
          {customer.email ? <p className="text-slate-600">{customer.email}</p> : null}
          {customer.phone ? <p className="text-slate-600">{customer.phone}</p> : null}
          {data.placeOfSupply ? (
            <p className="text-slate-700">Place of supply: {data.placeOfSupply}</p>
          ) : null}
        </div>

        {rental ? (
          <div className="space-y-0.5">
            <p className="text-[10px] font-bold tracking-wider text-slate-500 uppercase">
              Rental details
            </p>
            <p className="font-semibold text-slate-900">Contract {rental.reference}</p>
            {rental.vehicleLabel ? (
              <p className="text-slate-600">
                {rental.vehicleLabel}
                {rental.vehiclePlate ? ` · ${rental.vehiclePlate}` : ''}
              </p>
            ) : null}
            {rental.pickupAt ? (
              <p className="text-slate-600">
                Pickup: {formatDateTime(new Date(rental.pickupAt), { locale, timeZone })}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      {data.preset === 'minimal' ? (
        <p className="mb-4 text-base font-bold text-slate-900">{minimalHeadline}</p>
      ) : null}

      {/* Line items */}
      <div className="overflow-x-auto">
        <table
          className={cn(
            'w-full border-collapse',
            data.preset === 'executive' && 'border border-slate-300',
          )}
        >
          <thead>
            <tr
              className={cn(
                'text-[10px] font-bold tracking-wider text-slate-500 uppercase',
                data.preset === 'classic' && 'border-y border-slate-300 bg-slate-50',
                data.preset === 'executive' && 'border-b border-slate-300 bg-slate-50',
                (data.preset === 'minimal' || data.preset === 'modern') &&
                  'border-b border-slate-900',
              )}
            >
              {data.preset === 'executive' ? <th className="w-8 px-2 py-2 text-start">#</th> : null}
              <th className="px-2 py-2 text-start">Description</th>
              <th className="px-2 py-2 text-end">Qty</th>
              <th className="px-2 py-2 text-end">Unit price</th>
              <th className="px-2 py-2 text-end">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {data.lineItems.map((line, index) => (
              <tr key={`line-${index}`}>
                {data.preset === 'executive' ? (
                  <td className="px-2 py-2.5 text-slate-500">{index + 1}</td>
                ) : null}
                <td className="px-2 py-2.5">
                  <p className="font-medium text-slate-900">{line.description}</p>
                  {line.kindLabel || line.sacCode || !line.isTaxable ? (
                    <p className="text-[11px] text-slate-500">
                      {[
                        line.kindLabel,
                        line.sacCode ? `SAC ${line.sacCode}` : null,
                        line.isTaxable ? null : 'Non-taxable',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  ) : null}
                </td>
                <td className="numeric px-2 py-2.5 text-end text-slate-700">{line.quantity}</td>
                <td className="numeric px-2 py-2.5 text-end text-slate-700">
                  {cash(line.unitAmountMinor)}
                </td>
                <td className="numeric px-2 py-2.5 text-end font-semibold text-slate-900">
                  {cash(line.amountMinor)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Bottom split */}
      <div className="mt-5 grid gap-6 sm:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="space-y-3">
          {data.paymentDetails ? (
            <div>
              <p className="text-[10px] font-bold tracking-wider text-slate-500 uppercase">
                Payment instructions
              </p>
              <p className="mt-1 whitespace-pre-line text-slate-700">{data.paymentDetails}</p>
            </div>
          ) : null}
          {data.notes ? (
            <div>
              <p className="text-[10px] font-bold tracking-wider text-slate-500 uppercase">Notes</p>
              <p className="mt-1 whitespace-pre-line text-slate-700">{data.notes}</p>
            </div>
          ) : null}
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between">
            <span className="text-slate-600">Subtotal</span>
            <span className="numeric text-slate-900">{cash(data.subtotalMinor)}</span>
          </div>
          {data.taxRateBps > 0 || data.taxMinor > 0
            ? computeTaxBreakdown({
                taxMinor: data.taxMinor,
                taxRateBps: data.taxRateBps,
                taxLabel: data.taxLabel,
                countryCode: data.agency.countryCode,
                gstMode: data.gstMode,
              }).map((line) => (
                <div key={line.label} className="flex justify-between">
                  <span className="text-slate-600">
                    {line.label} ({line.rateText})
                  </span>
                  <span className="numeric text-slate-900">{cash(line.amountMinor)}</span>
                </div>
              ))
            : null}
          <div
            className={cn(
              'flex justify-between pt-2 text-sm font-bold text-slate-900',
              data.preset === 'classic' || data.preset === 'executive'
                ? 'border-t border-b-2 border-slate-900 pb-2'
                : 'border-t border-slate-900',
            )}
          >
            <span>{data.documentType === 'credit_note' ? 'Total credit' : 'Total'}</span>
            <span className="numeric">{cash(data.totalMinor)}</span>
          </div>
          {data.paidMinor !== null ? (
            <div className="flex justify-between pt-1">
              <span className="text-slate-600">Amount paid</span>
              <span className="numeric text-slate-900">{cash(data.paidMinor)}</span>
            </div>
          ) : null}
          {data.balanceDueMinor !== null ? (
            <div className="flex justify-between border-t border-slate-300 pt-1.5 font-bold text-slate-900">
              <span>Amount due</span>
              <span className="numeric">{cash(data.balanceDueMinor)}</span>
            </div>
          ) : null}
        </div>
      </div>

      {agency.signatureUrl || agency.sealUrl ? (
        <div className="mt-6 flex flex-col items-end">
          <p className="text-[10px] font-bold tracking-wider text-slate-500 uppercase">
            Authorised signatory
          </p>
          <div className="mt-2 flex items-center gap-3">
            {agency.signatureUrl ? (
              <img
                src={agency.signatureUrl}
                alt="Agency signature"
                className="max-h-14 max-w-40 object-contain"
              />
            ) : null}
            {agency.sealUrl ? (
              <img
                src={agency.sealUrl}
                alt="Agency seal"
                className="h-[69px] w-[69px] object-contain"
              />
            ) : null}
          </div>
          <p className="mt-1.5 min-w-36 border-t border-slate-300 pt-1 text-end text-[11px] text-slate-500">
            For {agency.legalName || agency.name}
          </p>
        </div>
      ) : null}

      {data.footer ? (
        <p className="mt-6 border-t border-slate-200 pt-3 text-[11px] text-slate-500">
          {data.footer}
        </p>
      ) : null}
    </div>
  )
}
