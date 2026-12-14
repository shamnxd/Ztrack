import { Building2, MessageCircle, Phone, UserRound } from 'lucide-react'
import { Link } from 'react-router-dom'

import { paths } from '@/app/routes/paths'
import { Badge, Skeleton } from '@/components/ui'
import type { ComplianceOptions } from '@/lib/compliance/expiry'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { formatMoney } from '@/lib/money/money'
import { cn } from '@/lib/utils/cn'
import type { CustomerDirectoryEntry } from '@/types/database'

import { ArchivedBadge, DriverLicenceBadge } from './CustomerBadges'
import { OutstandingCell } from './CustomerTable'

export interface CustomerCardListProps {
  customers: readonly CustomerDirectoryEntry[]
  compliance: ComplianceOptions
  locale: string
  defaultCurrency?: string
  isLoading?: boolean
}

function normalizeDialDigits(phone: string): string {
  return phone.replace(/[^\d+]/g, '')
}

function normalizeWhatsappDigits(phone: string): string {
  return phone.replace(/\D/g, '')
}

/**
 * The customer list below the table breakpoint.
 *
 * A compact list row rather than the table squeezed into a phone: the same
 * facts, ordered for a narrow screen, with name and phone leading because those
 * are what somebody at the counter is matching against.
 */
export function CustomerCardList({
  customers,
  compliance,
  locale,
  defaultCurrency,
  isLoading,
}: CustomerCardListProps) {
  const { t } = useAppTranslation()
  if (isLoading) {
    return (
      <ul className="divide-line divide-y lg:hidden">
        {Array.from({ length: 5 }).map((_, index) => (
          <li key={index} className="flex gap-3 px-4 py-3.5">
            <Skeleton className="size-9 shrink-0 rounded-full" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3.5 w-40" />
              <Skeleton className="h-3 w-28" />
              <Skeleton className="h-5 w-24 rounded-full" />
            </div>
          </li>
        ))}
      </ul>
    )
  }

  return (
    <ul className="divide-line divide-y lg:hidden">
      {customers.map((customer) => {
        const Icon = customer.customer_type === 'company' ? Building2 : UserRound
        const telNumber = customer.phone ? normalizeDialDigits(customer.phone) : ''
        const waNumber = customer.phone ? normalizeWhatsappDigits(customer.phone) : ''

        return (
          <li key={customer.customer_id} className={cn(customer.archived_at && 'opacity-60')}>
            <Link
              to={`${paths.customers}/${customer.customer_id}`}
              className="hover:bg-surface-muted flex gap-3 px-4 py-3.5 transition-colors"
            >
              <span
                aria-hidden="true"
                className="border-line bg-surface-inset text-ink-subtle flex size-9 shrink-0 items-center justify-center rounded-full border"
              >
                <Icon className="size-4" />
              </span>

              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-ink truncate text-[0.875rem] font-medium">
                      {customer.display_name}
                    </p>
                    {customer.name_ar && customer.name_ar !== customer.display_name ? (
                      <p dir="rtl" className="text-ink-subtle truncate text-[0.75rem]">
                        {customer.name_ar}
                      </p>
                    ) : null}
                  </div>
                  <span data-numeric="" className="shrink-0 text-[0.8125rem]">
                    {customer.outstanding_currency_count === 0 && defaultCurrency ? (
                      <span className="text-ink-subtle">
                        {formatMoney(0, defaultCurrency, { locale })}
                      </span>
                    ) : (
                      <OutstandingCell customer={customer} locale={locale} />
                    )}
                  </span>
                </div>

                <p className="text-ink-muted mt-0.5 truncate text-xs">
                  {customer.phone ??
                    customer.email ??
                    t('workspace.extra.fleetPeopleDeep.noContactDetails')}
                </p>

                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <DriverLicenceBadge customer={customer} compliance={compliance} />
                  {customer.active_rental_id ? (
                    <Badge tone="info" withDot>
                      {t('workspace.extra.fleetPeopleDeep.rentingNowLabel')}
                    </Badge>
                  ) : null}
                  {customer.archived_at ? <ArchivedBadge /> : null}
                </div>
              </div>
            </Link>

            {telNumber ? (
              <div className="border-line/60 flex items-center gap-2 border-t px-4 py-2 ps-16">
                <a
                  href={`tel:${telNumber}`}
                  className="border-line bg-surface text-ink hover:bg-surface-muted inline-flex min-h-11 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors"
                >
                  <Phone className="size-3.5" aria-hidden="true" />
                  {t('workspace.extra.fleetPeopleDeep.callBtn')}
                </a>
                {waNumber ? (
                  <a
                    href={`https://wa.me/${waNumber}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="border-line bg-surface text-ink hover:bg-surface-muted inline-flex min-h-11 items-center gap-1.5 rounded-md border px-3 text-xs font-medium transition-colors"
                  >
                    <MessageCircle className="size-3.5" aria-hidden="true" />
                    {t('workspace.extra.fleetPeopleDeep.whatsAppBtn')}
                  </a>
                ) : null}
              </div>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}
