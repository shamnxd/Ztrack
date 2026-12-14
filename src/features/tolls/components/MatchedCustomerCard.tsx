import {
  ArrowUpRight,
  Building2,
  CalendarClock,
  FileText,
  Mail,
  MapPin,
  Phone,
  SearchX,
  User,
} from 'lucide-react'
import { Link } from 'react-router-dom'

import { customerDetailPath, driverEditPath, paths, rentalDetailPath } from '@/app/routes/paths'
import { Badge, Button, ButtonLink, Skeleton } from '@/components/ui'
import { useCustomer } from '@/features/customers/queries'
import { MOVEMENT_TYPE_LABELS } from '@/features/movements/domain'
import { RentalStatusBadge } from '@/features/rentals/components/RentalBadges'
import { useOrganization, usePermission } from '@/features/workspace/workspace-context'
import { formatDateTime } from '@/lib/datetime/format'
import { getCountryName } from '@/lib/i18n/regions'
import { cn } from '@/lib/utils/cn'
import type { RentalBoardEntry, VehicleMovement } from '@/types/database'

import type { TollMatchKind } from '../domain'

export type DisplayMatchKind = 'linked' | TollMatchKind

const MATCH_BADGE: Record<
  DisplayMatchKind,
  { label: string; tone: 'positive' | 'caution' | 'info' }
> = {
  linked: { label: 'Linked contract', tone: 'info' },
  exact: { label: 'Exact time match', tone: 'positive' },
  same_day: { label: 'Same-day rental', tone: 'caution' },
  none: { label: 'No match', tone: 'caution' },
}

export interface MatchedCustomerCardProps {
  readonly rental: RentalBoardEntry | null
  readonly matchKind: DisplayMatchKind
  readonly matchedMovement?: VehicleMovement | null
  readonly movementMatchKind?: 'exact' | 'same_day' | 'none'
  readonly isLoading?: boolean
  readonly vehicleLabel?: string
  readonly occurredAtIso?: string | null
  readonly alternateRentals?: readonly RentalBoardEntry[]
  readonly onSelectRental?: (rental: RentalBoardEntry) => void
  readonly showUseContractAction?: boolean
  readonly onUseContract?: (rental: RentalBoardEntry) => void
  readonly className?: string
}

/**
 * Displays the customer who had a vehicle on a toll/fine date along with a direct
 * link to their profile, or an explicit "Not able to find records" state.
 */
export function MatchedCustomerCard({
  rental,
  matchKind,
  matchedMovement = null,
  movementMatchKind = 'none',
  isLoading = false,
  vehicleLabel,
  occurredAtIso,
  alternateRentals = [],
  onSelectRental,
  showUseContractAction = false,
  onUseContract,
  className,
}: MatchedCustomerCardProps) {
  const organization = useOrganization()
  const canViewCustomers = usePermission('customers.view')
  const canViewRentals = usePermission('rentals.view')
  const customerQuery = useCustomer(canViewCustomers && rental ? rental.customer_id : undefined)

  const dateOptions = { locale: organization.locale, timeZone: organization.time_zone }

  if (isLoading) {
    return (
      <div
        className={cn('border-line bg-surface-muted/60 rounded-lg border p-4 space-y-3', className)}
      >
        <div className="flex items-center justify-between gap-3">
          <Skeleton className="h-5 w-44" />
          <Skeleton className="h-8 w-28" />
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-4 w-44" />
        </div>
      </div>
    )
  }

  if (!rental || matchKind === 'none') {
    if (matchedMovement && movementMatchKind !== 'none') {
      const movedStart = formatDateTime(new Date(matchedMovement.started_at), dateOptions)
      const movedEnd = matchedMovement.ended_at
        ? formatDateTime(new Date(matchedMovement.ended_at), dateOptions)
        : 'Still out'
      return (
        <div
          role="status"
          className={cn(
            'border-line bg-surface-muted/50 space-y-3 rounded-lg border p-4',
            className,
          )}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-ink text-[0.875rem] font-semibold">
                  {matchedMovement.operator_name}
                </p>
                <Badge tone="info">
                  Non-revenue ({MOVEMENT_TYPE_LABELS[matchedMovement.movement_type]})
                </Badge>
                <Badge tone={movementMatchKind === 'exact' ? 'positive' : 'caution'}>
                  {movementMatchKind === 'exact' ? 'Exact time match' : 'Same-day movement'}
                </Badge>
              </div>
              <p className="text-ink-muted text-xs">
                {movedStart} – {movedEnd}
                {matchedMovement.operator_phone ? ` · ${matchedMovement.operator_phone}` : ''}
              </p>
              {matchedMovement.purpose ? (
                <p className="text-ink-subtle text-xs">{matchedMovement.purpose}</p>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {matchedMovement.driver_id ? (
                <ButtonLink
                  size="sm"
                  variant="secondary"
                  to={driverEditPath(matchedMovement.driver_id)}
                >
                  View driver
                  <ArrowUpRight className="size-3.5" aria-hidden="true" />
                </ButtonLink>
              ) : null}
              <ButtonLink
                size="sm"
                variant="secondary"
                to={`${paths.vehicleMovements}?vehicleId=${encodeURIComponent(matchedMovement.vehicle_id)}&kind=non_revenue`}
              >
                View movement log
              </ButtonLink>
            </div>
          </div>
        </div>
      )
    }

    const parsedDate = occurredAtIso ? new Date(occurredAtIso) : null
    const formattedWhen =
      parsedDate && !Number.isNaN(parsedDate.getTime())
        ? formatDateTime(parsedDate, dateOptions)
        : null

    return (
      <div
        role="status"
        className={cn(
          'border-line bg-surface-muted/70 flex items-start gap-3 rounded-lg border p-4',
          className,
        )}
      >
        <span className="bg-surface border-line text-ink-subtle flex size-9 shrink-0 items-center justify-center rounded-full border">
          <SearchX className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 space-y-1">
          <p className="text-ink text-[0.875rem] font-semibold">Not able to find records</p>
          <p className="text-ink-muted text-[0.8125rem] leading-5">
            {vehicleLabel && formattedWhen
              ? `No customer rental or non-revenue movement matched ${vehicleLabel} on ${formattedWhen}.`
              : 'No customer rental or non-revenue movement matched this vehicle on the selected date.'}
          </p>
        </div>
      </div>
    )
  }

  const customer = customerQuery.data
  const displayName = customer?.display_name ?? rental.customer_name
  const customerType = customer?.customer_type ?? rental.customer_type
  const matchMeta = MATCH_BADGE[matchKind]

  const startIso = rental.picked_up_at ?? rental.starts_at
  const endIso = rental.returned_at ?? rental.ends_at
  const formattedPeriod = `${formatDateTime(new Date(startIso), dateOptions)} – ${formatDateTime(new Date(endIso), dateOptions)}`

  const locationParts = [
    customer?.city,
    customer?.country_code ? getCountryName(customer.country_code, organization.locale) : null,
  ].filter(Boolean)
  const locationLabel =
    locationParts.length > 0
      ? locationParts.join(', ')
      : customer?.nationality_country_code
        ? `Nationality: ${getCountryName(customer.nationality_country_code, organization.locale)}`
        : null

  const otherCandidates = alternateRentals.filter((candidate) => candidate.id !== rental.id)

  return (
    <div
      className={cn('border-line bg-surface-muted/50 space-y-3 rounded-lg border p-4', className)}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <span className="bg-surface border-line text-ink-muted mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-full border">
            {customerType === 'company' ? (
              <Building2 className="size-4" aria-hidden="true" />
            ) : (
              <User className="size-4" aria-hidden="true" />
            )}
          </span>
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="text-ink truncate text-[0.9375rem] font-semibold">{displayName}</p>
              <Badge tone={matchMeta.tone}>{matchMeta.label}</Badge>
              <RentalStatusBadge status={rental.status} returnedAt={rental.returned_at} />
            </div>
            <p className="text-ink-subtle text-xs">
              {customerType === 'company' ? 'Company customer' : 'Individual customer'}
              {customer?.rental_count ? ` · ${customer.rental_count} rentals` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {showUseContractAction && onUseContract ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => onUseContract(rental)}
            >
              Use this contract
            </Button>
          ) : null}
          {canViewCustomers ? (
            <ButtonLink
              size="sm"
              variant="primary"
              to={customerDetailPath(rental.customer_id)}
              trailingIcon={<ArrowUpRight />}
            >
              View profile
            </ButtonLink>
          ) : null}
        </div>
      </div>

      {customerQuery.isPending ? (
        <div className="grid gap-2 pt-1 sm:grid-cols-2">
          <Skeleton className="h-4 w-40" />
          <Skeleton className="h-4 w-48" />
        </div>
      ) : (
        <dl className="border-line grid gap-x-6 gap-y-2 border-t pt-3 text-[0.8125rem] sm:grid-cols-2">
          <div className="flex items-center gap-2">
            <Phone className="text-ink-subtle size-3.5 shrink-0" aria-hidden="true" />
            <dt className="sr-only">Phone</dt>
            <dd className="text-ink min-w-0 truncate">
              {customer?.phone ? (
                <a href={`tel:${customer.phone}`} className="hover:text-brand-700 hover:underline">
                  {customer.phone}
                </a>
              ) : (
                <span className="text-ink-subtle">No phone on file</span>
              )}
              {customer?.secondary_phone ? (
                <span className="text-ink-subtle"> · {customer.secondary_phone}</span>
              ) : null}
            </dd>
          </div>

          <div className="flex items-center gap-2">
            <Mail className="text-ink-subtle size-3.5 shrink-0" aria-hidden="true" />
            <dt className="sr-only">Email</dt>
            <dd className="text-ink min-w-0 truncate">
              {customer?.email ? (
                <a
                  href={`mailto:${customer.email}`}
                  className="hover:text-brand-700 hover:underline"
                >
                  {customer.email}
                </a>
              ) : (
                <span className="text-ink-subtle">No email on file</span>
              )}
            </dd>
          </div>

          <div className="flex items-center gap-2">
            <FileText className="text-ink-subtle size-3.5 shrink-0" aria-hidden="true" />
            <dt className="sr-only">Contract</dt>
            <dd className="min-w-0 truncate">
              {canViewRentals ? (
                <Link
                  to={rentalDetailPath(rental.id)}
                  className="identifier text-brand-700 font-medium hover:underline"
                >
                  {rental.reference}
                </Link>
              ) : (
                <span className="identifier font-medium">{rental.reference}</span>
              )}
              {rental.renter_is_not_driver && rental.primary_driver_name ? (
                <span className="text-ink-subtle"> · Driver: {rental.primary_driver_name}</span>
              ) : null}
            </dd>
          </div>

          <div className="flex items-center gap-2">
            <CalendarClock className="text-ink-subtle size-3.5 shrink-0" aria-hidden="true" />
            <dt className="sr-only">Rental period</dt>
            <dd className="text-ink-muted min-w-0 truncate text-xs">{formattedPeriod}</dd>
          </div>

          {locationLabel ? (
            <div className="flex items-center gap-2 sm:col-span-2">
              <MapPin className="text-ink-subtle size-3.5 shrink-0" aria-hidden="true" />
              <dt className="sr-only">Location</dt>
              <dd className="text-ink-muted min-w-0 truncate text-xs">{locationLabel}</dd>
            </div>
          ) : null}
        </dl>
      )}

      {otherCandidates.length > 0 && onSelectRental ? (
        <div className="border-line flex flex-wrap items-center gap-1.5 border-t pt-2.5 text-xs">
          <span className="text-ink-subtle">Other rentals on that day:</span>
          {otherCandidates.map((candidate) => (
            <button
              key={candidate.id}
              type="button"
              onClick={() => onSelectRental(candidate)}
              className="bg-surface border-line hover:border-brand-400 text-ink rounded-md border px-2 py-1 font-medium transition-colors"
            >
              {candidate.reference} · {candidate.customer_name}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}
