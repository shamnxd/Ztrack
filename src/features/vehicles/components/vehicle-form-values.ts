import { minorToDecimalString } from '@/lib/money/money'

import type { VehicleFormInput } from '../schemas'

/**
 * Turns a fleet row back into form values.
 *
 * Takes `operational_status`, not `effective_status`: the form edits what the
 * agency decides about the vehicle, and occupancy is not editable.
 */
export function vehicleToFormInput(vehicle: {
  make: string
  model: string
  model_year: number | null
  registration_plate: string
  vin: string | null
  color: string | null
  category: string | null
  fuel_type: VehicleFormInput['fuelType']
  transmission: VehicleFormInput['transmission']
  seats: number | null
  odometer: number
  next_service_odometer?: number | null
  daily_rate_minor: number
  monthly_rate_minor?: number | null
  currency: string
  operational_status: VehicleFormInput['status']
  insurance_expires_on: string | null
  inspection_expires_on: string | null
  registration_expires_on: string | null
  next_service_on: string | null
  notes: string | null
}): VehicleFormInput {
  return {
    make: vehicle.make,
    model: vehicle.model,
    modelYear: vehicle.model_year === null ? '' : String(vehicle.model_year),
    registrationPlate: vehicle.registration_plate,
    vin: vehicle.vin ?? '',
    color: vehicle.color ?? '',
    category: vehicle.category ?? '',
    fuelType: vehicle.fuel_type,
    transmission: vehicle.transmission,
    seats: vehicle.seats === null ? '' : String(vehicle.seats),
    odometer: String(vehicle.odometer),
    nextServiceOdometer:
      vehicle.next_service_odometer !== null && vehicle.next_service_odometer !== undefined
        ? String(vehicle.next_service_odometer)
        : '',
    // Editing shows the amount the way it is stored, not a re-formatted string,
    // so saving without touching the field cannot round it.
    dailyRate: minorToDecimalString(vehicle.daily_rate_minor, vehicle.currency),
    monthlyRate:
      vehicle.monthly_rate_minor !== null && vehicle.monthly_rate_minor !== undefined
        ? minorToDecimalString(vehicle.monthly_rate_minor, vehicle.currency)
        : '',
    currency: vehicle.currency,
    status: vehicle.operational_status,
    insuranceExpiresOn: vehicle.insurance_expires_on ?? '',
    inspectionExpiresOn: vehicle.inspection_expires_on ?? '',
    registrationExpiresOn: vehicle.registration_expires_on ?? '',
    nextServiceOn: vehicle.next_service_on ?? '',
    notes: vehicle.notes ?? '',
  }
}
