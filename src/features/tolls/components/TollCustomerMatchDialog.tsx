import { useMemo, useState } from 'react'

import { tollFineEditPath } from '@/app/routes/paths'
import { Button, ButtonLink, Dialog, DialogContent } from '@/components/ui'
import type { VehicleOption } from '@/features/expenses/api'
import { findMovementMatchForToll } from '@/features/movements/domain'
import { useVehicleMovementsForMatching } from '@/features/movements/queries'
import { useOrgRentalVehicleAssignments, useRentalBoardEntry } from '@/features/rentals/queries'
import { useOrganization } from '@/features/workspace/workspace-context'
import { formatDateTime } from '@/lib/datetime/format'
import { formatMoney } from '@/lib/money/money'
import type { RentalBoardEntry, TollAndFine } from '@/types/database'

import { findRentalMatchesForToll } from '../domain'
import { useVehicleRentalsForMatching } from '../queries'
import { type DisplayMatchKind, MatchedCustomerCard } from './MatchedCustomerCard'

export interface TollCustomerMatchDialogProps {
  readonly record: TollAndFine | null
  readonly vehicle?: VehicleOption
  readonly cachedRentals: readonly RentalBoardEntry[]
  readonly canUpdate: boolean
  readonly canBill: boolean
  readonly isBillingPending?: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly onBillToRental?: (record: TollAndFine, rental: RentalBoardEntry) => Promise<void> | void
}

export function TollCustomerMatchDialog({
  record,
  vehicle,
  cachedRentals,
  canUpdate,
  canBill,
  isBillingPending = false,
  onOpenChange,
  onBillToRental,
}: TollCustomerMatchDialogProps) {
  const organization = useOrganization()
  const [selectedCandidate, setSelectedCandidate] = useState<{
    tollId: string
    rentalId: string
  } | null>(null)
  const selectedCandidateId =
    record && selectedCandidate?.tollId === record.id ? selectedCandidate.rentalId : null

  const vehicleRentalsQuery = useVehicleRentalsForMatching(record?.vehicle_id)
  const vehicleMovementsQuery = useVehicleMovementsForMatching(record?.vehicle_id)
  const orgAssignmentsQuery = useOrgRentalVehicleAssignments()
  const linkedBoardQuery = useRentalBoardEntry(record?.rental_id ?? undefined)

  const combinedRentals = useMemo(() => {
    if (!record) return []
    const byId = new Map<string, RentalBoardEntry>()
    for (const r of vehicleRentalsQuery.data ?? []) {
      byId.set(r.id, r)
    }
    for (const r of cachedRentals) {
      if (r.vehicle_id === record.vehicle_id && !byId.has(r.id)) {
        byId.set(r.id, r)
      }
    }
    if (linkedBoardQuery.data && !byId.has(linkedBoardQuery.data.id)) {
      byId.set(linkedBoardQuery.data.id, linkedBoardQuery.data)
    }
    return Array.from(byId.values())
  }, [cachedRentals, linkedBoardQuery.data, record, vehicleRentalsQuery.data])

  const resolution = useMemo<{
    rental: RentalBoardEntry | null
    matchKind: DisplayMatchKind
    alternates: readonly RentalBoardEntry[]
  }>(() => {
    if (!record) {
      return { rental: null, matchKind: 'none', alternates: [] }
    }

    if (record.rental_id) {
      const linked = combinedRentals.find((r) => r.id === record.rental_id) ?? null
      if (linked) {
        return { rental: linked, matchKind: 'linked', alternates: [] }
      }
    }

    const result = findRentalMatchesForToll(
      combinedRentals,
      record.vehicle_id,
      record.occurred_at,
      organization.time_zone,
      orgAssignmentsQuery.data,
    )

    if (result.kind === 'none') {
      return { rental: null, matchKind: 'none', alternates: [] }
    }

    const picked = selectedCandidateId
      ? (result.sameDayRentals.find((r) => r.id === selectedCandidateId) ?? result.rental)
      : result.rental

    return {
      rental: picked,
      matchKind: result.kind,
      alternates: result.sameDayRentals,
    }
  }, [
    combinedRentals,
    orgAssignmentsQuery.data,
    organization.time_zone,
    record,
    selectedCandidateId,
  ])

  const movementResolution = useMemo(
    () =>
      record
        ? findMovementMatchForToll(
            vehicleMovementsQuery.data ?? [],
            record.vehicle_id,
            record.occurred_at,
            organization.time_zone,
          )
        : { movement: null, kind: 'none' as const },
    [organization.time_zone, record, vehicleMovementsQuery.data],
  )

  const isLoading =
    Boolean(record) &&
    ((Boolean(record?.rental_id) && !resolution.rental && linkedBoardQuery.isLoading) ||
      (!record?.rental_id &&
        ((vehicleRentalsQuery.isLoading && combinedRentals.length === 0) ||
          vehicleMovementsQuery.isLoading)))

  const vehicleLabel = vehicle
    ? `${vehicle.registration_plate} (${vehicle.make} ${vehicle.model})`
    : undefined

  const canQuickBill =
    Boolean(record) &&
    Boolean(resolution.rental) &&
    canBill &&
    !record?.rental_line_item_id &&
    (record?.status === 'unbilled' || record?.status === 'billed_to_rental') &&
    Boolean(onBillToRental)

  return (
    <Dialog
      open={record !== null}
      onOpenChange={(open) => {
        if (!open) setSelectedCandidate(null)
        onOpenChange(open)
      }}
    >
      <DialogContent
        size="md"
        title="Customer match for toll / fine"
        description={
          record
            ? `${vehicleLabel ? `${vehicleLabel} · ` : ''}${formatDateTime(
                new Date(record.occurred_at),
                { locale: organization.locale, timeZone: organization.time_zone },
              )}`
            : undefined
        }
        footer={
          record ? (
            <>
              {canUpdate ? (
                <ButtonLink size="sm" variant="secondary" to={tollFineEditPath(record.id)}>
                  Edit entry
                </ButtonLink>
              ) : null}
              {canQuickBill && resolution.rental && onBillToRental ? (
                <Button
                  size="sm"
                  variant="primary"
                  isLoading={isBillingPending}
                  onClick={() => void onBillToRental(record, resolution.rental!)}
                >
                  Bill to {resolution.rental.reference}
                </Button>
              ) : null}
              <Button size="sm" variant="ghost" onClick={() => onOpenChange(false)}>
                Close
              </Button>
            </>
          ) : undefined
        }
      >
        {record ? (
          <div className="space-y-4">
            <div className="border-line bg-surface flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-[0.8125rem]">
              <div className="min-w-0">
                <p className="text-ink truncate font-medium">{record.description}</p>
                {record.authority_or_plaza || record.reference_number ? (
                  <p className="text-ink-subtle truncate text-xs">
                    {[
                      record.authority_or_plaza,
                      record.reference_number ? `#${record.reference_number}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                ) : null}
              </div>
              <span data-numeric="" className="text-ink shrink-0 font-semibold tabular-nums">
                {formatMoney(record.amount_minor, record.currency, { locale: organization.locale })}
              </span>
            </div>

            <MatchedCustomerCard
              rental={resolution.rental}
              matchKind={resolution.matchKind}
              matchedMovement={movementResolution.movement}
              movementMatchKind={movementResolution.kind}
              isLoading={isLoading}
              vehicleLabel={vehicle?.registration_plate}
              occurredAtIso={record.occurred_at}
              alternateRentals={resolution.alternates}
              onSelectRental={(picked) =>
                setSelectedCandidate({ tollId: record.id, rentalId: picked.id })
              }
            />
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
