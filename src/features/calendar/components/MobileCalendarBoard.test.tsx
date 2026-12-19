import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

import { dayOperations } from '@/features/calendar/schedule'
import type { RentalScheduleEntry, VehicleFleetEntry } from '@/types/database'

import { MobileCalendarBoard } from './MobileCalendarBoard'

const PARIS = 'Europe/Paris'
const NOW = new Date('2030-06-05T10:00:00Z')
const DAY_START = new Date('2030-06-05T00:00:00+02:00')
const DAY_END = new Date('2030-06-06T00:00:00+02:00')

const SAMPLE_RENTAL: RentalScheduleEntry = {
  id: 'rental-1',
  organization_id: 'org-1',
  reference: 'RNT-2030-00012',
  status: 'reserved',
  starts_at: '2030-06-05T08:00:00Z',
  ends_at: '2030-06-08T08:00:00Z',
  original_ends_at: null,
  pickup_location: 'Airport',
  return_location: null,
  picked_up_at: null,
  returned_at: null,
  extension_count: 0,
  currency: 'EUR',
  total_minor: 24000,
  balance_due_minor: 24000,
  deposit_held_minor: 0,
  payment_status: 'unpaid',
  vehicle_id: 'vehicle-1',
  vehicle_make: 'Peugeot',
  vehicle_model: '208',
  vehicle_plate: '12345-A-6',
  customer_id: 'customer-1',
  customer_name: 'Amina Tazi',
  primary_driver_id: 'customer-1',
  primary_driver_name: 'Amina Tazi',
  renter_is_not_driver: false,
  driver_count: 1,
  is_overdue: false,
  next_rental_id: null,
  next_rental_reference: null,
  next_rental_starts_at: null,
  turnaround_minutes: null,
  contract_version: null,
  contract_status: null,
  has_live_contract: false,
}

const BUSY_VEHICLE = {
  vehicle_id: 'vehicle-1',
  make: 'Peugeot',
  model: '208',
  registration_plate: '12345-A-6',
  daily_rate_minor: 8000,
  currency: 'EUR',
} as VehicleFleetEntry

const FREE_VEHICLE = {
  vehicle_id: 'vehicle-2',
  make: 'Toyota',
  model: 'Yaris',
  registration_plate: '99887-B-2',
  daily_rate_minor: 7000,
  currency: 'EUR',
} as VehicleFleetEntry

describe('MobileCalendarBoard', () => {
  it('renders unified week/expandable month picker, contextual schedule cards, and 1-tap Book without Grid', async () => {
    const user = userEvent.setup()
    const onAnchorChange = vi.fn()
    const onSelectEmptyRow = vi.fn()
    const onOpenRental = vi.fn()
    const onSearchChange = vi.fn()
    const operations = dayOperations([SAMPLE_RENTAL], DAY_START, DAY_END, NOW)

    render(
      <MemoryRouter>
        <MobileCalendarBoard
          anchor={DAY_START}
          selectedDay={DAY_START}
          selectedDayIso="2030-06-05"
          todayIso="2030-06-05"
          firstDayOfWeek={1}
          onAnchorChange={onAnchorChange}
          onToday={vi.fn()}
          vehicles={[BUSY_VEHICLE, FREE_VEHICLE]}
          rentals={[SAMPLE_RENTAL]}
          operations={operations}
          thumbnails={new Map()}
          search=""
          onSearchChange={onSearchChange}
          isLoading={false}
          canCreate
          showAvailability={false}
          onToggleAvailability={vi.fn()}
          onOpenRental={onOpenRental}
          onSelectEmptyRow={onSelectEmptyRow}
          locale="en-US"
          timeZone={PARIS}
          now={NOW}
        />
      </MemoryRouter>,
    )

    // Back link to Rentals + schedule-only layout (no List/Calendar toggle or Grid button)
    expect(screen.getByRole('link', { name: 'Rentals' })).toHaveAttribute('href', '/rentals')
    expect(screen.queryByRole('link', { name: 'List' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Grid' })).not.toBeInTheDocument()

    // Month heading appears without redundant standalone "Today" pill when already on today
    const monthToggle = screen.getByRole('button', { name: /June 2030/i })
    expect(monthToggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('button', { name: 'Today' })).not.toBeInTheDocument()

    // Shows contextual pickup badge, customer booking, balance hint & 1-tap Book on free car
    expect(screen.getByText('Amina Tazi')).toBeInTheDocument()
    expect(screen.getByText('Pickup 10:00')).toBeInTheDocument()
    expect(screen.getByText(/Free on this date \(1\)/i)).toBeInTheDocument()
    expect(screen.getByText('Toyota Yaris')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Book' }))
    expect(onSelectEmptyRow).toHaveBeenCalledTimes(1)

    // Expanding month picker reveals days later in June (e.g. June 25)
    await user.click(monthToggle)
    expect(monthToggle).toHaveAttribute('aria-expanded', 'true')
    await user.click(screen.getByRole('button', { name: '25' }))
    expect(onAnchorChange).toHaveBeenCalled()
  })
})
