import { MoreHorizontal, Trash2 } from 'lucide-react'
import { useState } from 'react'

import {
  Button,
  ConfirmDialog,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui'
import { formatMoney } from '@/lib/money/money'
import { computeTaxBreakdown } from '@/lib/money/tax'

import { CHARGE_KIND_LABELS, type Quote } from '../pricing'

export interface QuoteSummaryProps {
  quote: Quote
  locale: string
  depositMinor: number
  taxLabel: string | null
  countryCode?: string | null
  /** Optional advance paid towards rent at booking time. */
  advanceMinor?: number
  /** Omitted where the lines are not editable — a signed contract, for one. */
  onRemoveLine?: (index: number) => void
  /** Marks lines the desk cannot remove, such as the hire itself. */
  isRemovable?: (index: number) => boolean
}

/**
 * What the customer is being asked to pay, itemised.
 *
 * The deposit is shown apart from the total and never added to it. It is the
 * customer's money held against damage, not income — and a total that quietly
 * included it would be the single most expensive mistake this screen could make.
 */
export function QuoteSummary({
  quote,
  locale,
  depositMinor,
  taxLabel,
  countryCode,
  advanceMinor = 0,
  onRemoveLine,
  isRemovable,
}: QuoteSummaryProps) {
  const [removingIndex, setRemovingIndex] = useState<number | null>(null)
  const cash = (minor: number) => formatMoney(minor, quote.currency, { locale })
  const taxLines =
    quote.taxRateBps > 0 || quote.taxMinor > 0
      ? computeTaxBreakdown({
          taxMinor: quote.taxMinor,
          taxRateBps: quote.taxRateBps,
          taxLabel,
          countryCode,
        })
      : []

  const pendingLine = removingIndex !== null ? (quote.lines[removingIndex] ?? null) : null

  return (
    <div className="space-y-3">
      <ul className="divide-line divide-y">
        {quote.lines.map((line, index) => (
          <li key={`${line.kind}-${index}`} className="flex items-center gap-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="text-ink truncate text-[0.8125rem]">{line.description}</p>
              <p className="text-ink-subtle text-xs">
                {CHARGE_KIND_LABELS[line.kind]}
                {line.quantity !== 1 ? ` · ${line.quantity} × ${cash(line.unitAmountMinor)}` : ''}
                {line.isTaxable ? '' : ' · not taxed'}
              </p>
            </div>
            <span data-numeric="" className="text-ink shrink-0 text-[0.8125rem]">
              {cash(line.amountMinor)}
            </span>
            {onRemoveLine && (isRemovable?.(index) ?? true) ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="size-11 shrink-0 px-0 sm:size-7"
                    aria-label={`Actions for ${line.description}`}
                  >
                    <MoreHorizontal className="size-4" aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem tone="critical" onSelect={() => setRemovingIndex(index)}>
                    <Trash2 aria-hidden="true" />
                    Remove charge
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </li>
        ))}
        {quote.lines.length === 0 ? (
          <li className="text-ink-subtle py-4 text-center text-[0.8125rem]">
            Nothing charged yet.
          </li>
        ) : null}
      </ul>

      <dl className="border-line space-y-1 border-t pt-3">
        <div className="flex justify-between gap-3">
          <dt className="text-ink-muted text-[0.8125rem]">Rental</dt>
          <dd data-numeric="" className="text-ink text-[0.8125rem]">
            {cash(quote.subtotalMinor)}
          </dd>
        </div>
        {quote.extrasMinor > 0 ? (
          <div className="flex justify-between gap-3">
            <dt className="text-ink-muted text-[0.8125rem]">Extras</dt>
            <dd data-numeric="" className="text-ink text-[0.8125rem]">
              {cash(quote.extrasMinor)}
            </dd>
          </div>
        ) : null}
        {quote.discountMinor > 0 ? (
          <div className="flex justify-between gap-3">
            <dt className="text-ink-muted text-[0.8125rem]">Discount</dt>
            <dd data-numeric="" className="text-ink text-[0.8125rem]">
              −{cash(quote.discountMinor)}
            </dd>
          </div>
        ) : null}
        {taxLines.map((line) => (
          <div key={line.label} className="flex justify-between gap-3">
            <dt className="text-ink-muted text-[0.8125rem]">
              {line.label} ({line.rateText})
            </dt>
            <dd data-numeric="" className="text-ink text-[0.8125rem]">
              {cash(line.amountMinor)}
            </dd>
          </div>
        ))}

        <div className="border-line mt-2 flex justify-between gap-3 border-t pt-2">
          <dt className="text-ink text-[0.9375rem] font-semibold">Total</dt>
          <dd data-numeric="" className="text-ink text-[0.9375rem] font-semibold">
            {cash(quote.totalMinor)}
          </dd>
        </div>

        {advanceMinor > 0 ? (
          <>
            <div className="flex justify-between gap-3">
              <dt className="text-positive-700 text-[0.8125rem]">Advance paid</dt>
              <dd data-numeric="" className="text-positive-700 text-[0.8125rem]">
                −{cash(advanceMinor)}
              </dd>
            </div>
            <div className="border-line flex justify-between gap-3 border-t pt-2">
              <dt className="text-ink text-[0.875rem] font-semibold">Balance due</dt>
              <dd data-numeric="" className="text-ink text-[0.875rem] font-semibold">
                {cash(Math.max(quote.totalMinor - advanceMinor, 0))}
              </dd>
            </div>
          </>
        ) : null}

        {depositMinor > 0 ? (
          <div className="flex justify-between gap-3 pt-1">
            <dt className="text-ink-subtle text-[0.75rem]">Refundable deposit, held separately</dt>
            <dd data-numeric="" className="text-ink-subtle text-[0.75rem]">
              {cash(depositMinor)}
            </dd>
          </div>
        ) : null}
      </dl>

      {onRemoveLine ? (
        <ConfirmDialog
          open={removingIndex !== null && pendingLine !== null}
          onOpenChange={(open) => {
            if (!open) setRemovingIndex(null)
          }}
          title="Remove charge?"
          description={
            pendingLine
              ? `Remove "${pendingLine.description}" (${cash(pendingLine.amountMinor)}) from this contract?`
              : 'Remove this charge line from the contract?'
          }
          confirmLabel="Remove"
          tone="danger"
          onConfirm={() => {
            if (removingIndex !== null) {
              onRemoveLine(removingIndex)
              setRemovingIndex(null)
            }
          }}
        />
      ) : null}
    </div>
  )
}
