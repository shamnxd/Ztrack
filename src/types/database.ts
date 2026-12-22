/**
 * TypeScript contract for the Supabase schema.
 *
 * Hand-authored to mirror `supabase/migrations/*.sql` exactly. Once you have the
 * Supabase CLI linked to the project you can regenerate it instead:
 *
 *     supabase gen types typescript --linked > src/types/database.ts
 *
 * Type mapping notes:
 *   - `bigint` (all `*_minor` columns) arrives as a JSON number. See
 *     `src/lib/money/money.ts` for why that is exact for our value range.
 *   - `timestamptz` arrives as an ISO 8601 string.
 *   - `date` arrives as `YYYY-MM-DD` with no zone — read it with
 *     `parseIsoDate(value, agencyTimeZone)`, never `new Date(value)`.
 *   - Generated columns (`display_name`, `balance_due_minor`, `payment_status`)
 *     appear in Row but never in Insert or Update.
 */

export type Json = string | number | boolean | null | { [key: string]: Json } | Json[]

export type VehicleCheckPoint = {
  readonly x: number
  readonly y: number
}

export type VehicleCheckMark =
  | {
      readonly kind: 'dent'
      readonly x: number
      readonly y: number
    }
  | {
      readonly kind: 'missing'
      readonly x: number
      readonly y: number
    }
  | {
      readonly kind: 'scratch'
      readonly points: ReadonlyArray<VehicleCheckPoint>
    }

export type VehicleCheckChecklist = readonly [boolean, boolean, boolean, boolean, boolean]

export type VehicleCheckReport = {
  readonly out_marks: ReadonlyArray<VehicleCheckMark>
  readonly in_marks: ReadonlyArray<VehicleCheckMark>
  readonly checklist: VehicleCheckChecklist
}

export type OrgRole = 'owner' | 'admin' | 'manager' | 'staff'
export type MemberStatus = 'active' | 'suspended'
/**
 * Every state a vehicle can be *shown* in. Only the operational subset is
 * stored — see VehicleOperationalStatus.
 */
export type VehicleStatus = 'available' | 'rented' | 'reserved' | 'maintenance' | 'unavailable'

/**
 * What an agency actually decides about a vehicle, and all `vehicles.status` may
 * hold (enforced by the vehicles_status_is_operational check constraint).
 * 'rented' and 'reserved' are derived from contracts, never written.
 */
export type VehicleOperationalStatus = 'available' | 'maintenance' | 'unavailable'

export const VEHICLE_OPERATIONAL_STATUSES: readonly VehicleOperationalStatus[] = [
  'available',
  'maintenance',
  'unavailable',
]
export type FuelType =
  'petrol' | 'diesel' | 'hybrid' | 'plug_in_hybrid' | 'electric' | 'lpg' | 'cng' | 'other'
export type TransmissionType = 'manual' | 'automatic'
export type CustomerType = 'individual' | 'company'
export type IdentityDocumentType = 'national_id' | 'passport' | 'residence_permit' | 'other'

/** What a customer can present. Driving licences share the table with identity and company registration documents. */
export type CustomerDocumentType =
  | 'national_id'
  | 'passport'
  | 'residence_permit'
  | 'driver_license'
  | 'international_driving_permit'
  | 'visa'
  | 'company_registration'
  | 'tax_id'
  | 'authorization_letter'
  | 'other'

export const CUSTOMER_DOCUMENT_TYPES: readonly CustomerDocumentType[] = [
  'national_id',
  'passport',
  'residence_permit',
  'driver_license',
  'international_driving_permit',
  'visa',
  'company_registration',
  'tax_id',
  'authorization_letter',
  'other',
]
export type RentalStatus = 'draft' | 'reserved' | 'active' | 'completed' | 'cancelled'
export type RentalPaymentStatus = 'unpaid' | 'partially_paid' | 'paid' | 'overpaid'
export type RentalDriverRole = 'primary' | 'additional'
export type PaymentDirection = 'inbound' | 'outbound'
export type PaymentMethod = 'cash' | 'card' | 'bank_transfer' | 'cheque' | 'online' | 'other'

export type GpsProvider =
  | 'wialon'
  | 'traccar'
  | 'flespi'
  | 'gpswox'
  | 'navixy'
  | 'tracksolid'
  | 'samsara'
  | 'geotab'
  | 'onestepgps'
  | 'loconav'
  | 'fleetx'
  | 'wheelseye'
export type GpsConnectionStatus =
  | 'never_connected'
  | 'healthy'
  | 'auth_error'
  | 'unreachable'
  | 'rate_limited'
  | 'provider_error'
  | 'disabled'
export type GpsUnitAvailability = 'present' | 'missing' | 'archived'
export type GpsMovementState = 'moving' | 'stopped'
export type GpsAssignmentRole = 'primary' | 'secondary'
export type GpsSyncOutcome =
  | 'success'
  | 'partial'
  | 'auth_error'
  | 'unreachable'
  | 'rate_limited'
  | 'provider_error'
  | 'aborted'
/** Derived from position age against the agency's own thresholds. */
export type GpsPositionFreshness = 'fresh' | 'stale' | 'very_stale' | 'unknown' | 'future'
/** Whether OUR synchronisation works — not whether the device is online. */
export type GpsSyncHealth =
  | 'healthy'
  | 'never_synced'
  | 'auth_error'
  | 'unreachable'
  | 'rate_limited'
  | 'provider_error'
  | 'disabled'
/** Telemetry a device is KNOWN to report. Absence means unknown, not absent. */
export type GpsCapability =
  | 'position'
  | 'speed'
  | 'heading'
  | 'altitude'
  | 'satellites'
  | 'ignition'
  | 'odometer'
  | 'engine_hours'
  | 'connectivity'
  | 'history'

export type VehicleAcquisitionMethod = 'cash' | 'financed' | 'leased' | 'other'
export type LenderKind =
  'bank' | 'finance_company' | 'leasing_company' | 'dealer' | 'private' | 'other'
export type FinancingAgreementType = 'loan' | 'lease' | 'installment_plan' | 'other'
export type FinancingAgreementStatus = 'draft' | 'active' | 'paid_off' | 'closed' | 'cancelled'
/** simple: only the payment and the dates are known. amortizing: the split is. */
export type FinancingMode = 'simple' | 'amortizing'
export type FinancingFrequency = 'weekly' | 'biweekly' | 'monthly' | 'quarterly'
export type FinancingPaymentPurpose = 'installment' | 'extra' | 'payoff' | 'fee'
export type FinancingPaymentStatus = 'recorded' | 'voided'
export type DriverType = 'chauffeur' | 'freelance' | 'commercial'
export type DriverStatus = 'active' | 'on_trip' | 'off_duty' | 'suspended'
export type ApBillStatus = 'unpaid' | 'partially_paid' | 'paid' | 'voided'
export type MaintenanceServiceType =
  'preventive' | 'repair' | 'tire' | 'inspection' | 'bodywork' | 'other'
export type MaintenanceStatus = 'scheduled' | 'in_progress' | 'completed' | 'cancelled'
export type TollFineKind = 'toll' | 'traffic_fine' | 'parking_fine' | 'late_fee' | 'other'
export type TollFineStatus =
  'unbilled' | 'billed_to_rental' | 'paid_by_agency' | 'disputed' | 'waived'
export type InvoiceDocumentType = 'tax_invoice' | 'credit_note'
export type InvoiceStatus = 'draft' | 'issued' | 'paid' | 'voided'
export type InvoicePresetId = 'classic' | 'modern' | 'minimal' | 'executive'
export type FinancingDocumentKind =
  'agreement' | 'statement' | 'payoff_letter' | 'receipt' | 'other'
export type FinancingChangeKind = 'correction' | 'status' | 'void'
export type FinancingInstallmentState =
  'upcoming' | 'due_today' | 'partially_paid' | 'paid' | 'overdue' | 'closed'
/** A deposit is the customer's money held; only a rental charge is revenue. */
export type PaymentPurpose = 'rental_charge' | 'deposit'
export type ContractStatus = 'issued' | 'signed' | 'superseded' | 'voided'
export type RentalRatePlan = 'daily' | 'weekly' | 'monthly'
export type RentalSwapReason = 'initial' | 'maintenance' | 'accident' | 'customer_request' | 'other'
export type RentalConditionPhase = 'pickup' | 'return'
export type RentalChargeKind =
  | 'base_rental'
  | 'additional_driver'
  | 'driver_charge'
  | 'delivery'
  | 'collection'
  | 'child_seat'
  | 'insurance'
  | 'cleaning'
  | 'late_return'
  | 'excess_mileage'
  | 'fuel'
  | 'damage'
  | 'adjustment'
  | 'discount'
  | 'other'
export const RENTAL_CHARGE_KINDS: readonly RentalChargeKind[] = [
  'base_rental',
  'additional_driver',
  'driver_charge',
  'delivery',
  'collection',
  'child_seat',
  'insurance',
  'cleaning',
  'late_return',
  'excess_mileage',
  'fuel',
  'damage',
  'adjustment',
  'discount',
  'other',
]
export type ExpenseAllocation = 'overhead' | 'vehicle' | 'rental'
export type ExpenseStatus = 'recorded' | 'voided'
export type ExpenseSource = 'manual' | 'import' | 'financing'
export type ExpenseDocumentKind = 'receipt' | 'invoice' | 'supporting' | 'other'
export type ExpenseChangeKind = 'correction' | 'void'

/** @deprecated Replaced by organization-scoped expense_categories rows. */
export type ExpenseCategory =
  | 'fuel'
  | 'maintenance'
  | 'repair'
  | 'insurance'
  | 'registration'
  | 'tax'
  | 'fine'
  | 'cleaning'
  | 'tolls'
  | 'parking'
  | 'accessories'
  | 'financing'
  | 'salary'
  | 'rent'
  | 'marketing'
  | 'other'
export type VehicleDocumentType =
  | 'insurance'
  | 'registration'
  | 'technical_inspection'
  | 'road_tax'
  | 'permit'
  | 'purchase_invoice'
  | 'lease_agreement'
  | 'other'
export type CommissionMode = 'per_day' | 'per_month' | 'flat'
export type AgreementTemplateId = 'standard' | 'classic_corporate' | 'compact_desk' | 'bilingual_om'
export type VehicleMovementType =
  'personal' | 'staff' | 'workshop' | 'delivery' | 'fuel_wash' | 'other'
export type VehicleMovementStatus = 'out' | 'returned' | 'cancelled'

/*
 * Row shapes are declared as type ALIASES, not interfaces, and that is load
 * bearing. Supabase's GenericTable requires Row/Insert/Update to satisfy
 * Record<string, unknown>; TypeScript grants that implicit index signature to
 * object type aliases but never to interfaces. Declaring these as interfaces
 * silently collapses every query result to `never`.
 */
type ProfileRow = {
  id: string
  full_name: string
  email: string | null
  phone: string | null
  avatar_path: string | null
  locale: string
  email_verified_at: string | null
  created_at: string
  updated_at: string
}

type OrganizationRow = {
  id: string
  name: string
  name_ar?: string | null
  slug: string
  legal_name: string | null
  tax_identifier: string | null
  commercial_registration_no?: string | null
  default_currency: string
  time_zone: string
  country_code: string | null
  locale: string
  email: string | null
  phone: string | null
  website: string | null
  address_line1: string | null
  address_line2: string | null
  address_ar?: string | null
  city: string | null
  region: string | null
  postal_code: string | null
  logo_path: string | null
  signature_path?: string | null
  seal_path?: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

type OrganizationMemberRow = {
  id: string
  organization_id: string
  user_id: string
  role: OrgRole
  permission_overrides: Record<string, boolean>
  status: MemberStatus
  job_title: string | null
  invited_by: string | null
  joined_at: string
  created_at: string
  updated_at: string
}

type OrganizationSettingsRow = {
  organization_id: string
  date_format: string
  time_format: string
  first_day_of_week: number
  distance_unit: string
  volume_unit: string
  default_deposit_minor: number
  rental_reference_prefix: string
  rental_reference_next: number
  rental_reference_include_year: boolean
  compliance_reminder_lead_days: number
  minimum_driver_age?: number
  /** Agency-authored contract wording. The product ships no legal text. */
  contract_terms: string | null
  fuel_policy: string | null
  mileage_policy: string | null
  late_return_policy: string | null
  damage_policy: string | null
  deposit_policy: string | null
  contract_footer: string | null
  /** Bumped by a trigger whenever any of the wording above changes. */
  terms_version: number
  /** Basis points. 20% is 2000. No jurisdiction is assumed. */
  tax_enabled?: boolean
  tax_rate_bps: number
  tax_label: string | null
  invoice_preset?: InvoicePresetId
  invoice_payment_details?: string | null
  invoice_footer?: string | null
  invoice_number_prefix?: string
  credit_note_prefix?: string
  invoice_number_next?: number
  invoice_number_include_year?: boolean
  agreement_template?: AgreementTemplateId
  contract_terms_ar?: string | null
  contract_accident_excess_minor?: number
  receipt_prefix?: string
  receipt_include_year?: boolean
  receipt_number_next?: number
  default_daily_km_limit?: number
  default_monthly_km_limit?: number
  default_monthly_km_days?: number
  default_excess_km_rate_minor?: number
  return_grace_minutes?: number
  quotation_prefix?: string
  quotation_next_number?: number
  quotation_terms?: string | null
  created_at: string
  updated_at: string
}

export type QuotationItem = {
  vehicle_id: string | null
  vehicle_model: string
  unit: string
  price_minor: number
}

type QuotationRow = {
  id: string
  organization_id: string
  quotation_number: string
  quote_date: string
  customer_id: string | null
  recipient_name: string
  recipient_name_ar: string | null
  currency: string
  items: QuotationItem[]
  terms: string | null
  notes: string | null
  converted_rental_id: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

type VehicleRow = {
  id: string
  organization_id: string
  make: string
  model: string
  model_year: number | null
  registration_plate: string
  vin: string | null
  color: string | null
  fuel_type: FuelType | null
  transmission: TransmissionType | null
  seats: number | null
  doors: number | null
  category: string | null
  odometer: number
  odometer_updated_at: string | null
  fuel_percent?: number | null
  daily_rate_minor: number
  monthly_rate_minor?: number | null
  currency: string
  status: VehicleOperationalStatus
  insurance_expires_on: string | null
  inspection_expires_on: string | null
  registration_expires_on: string | null
  next_service_on: string | null
  next_service_odometer: number | null
  acquired_on: string | null
  acquisition_price_minor: number | null
  acquisition_currency: string | null
  acquisition_method: VehicleAcquisitionMethod | null
  acquisition_supplier: string | null
  acquisition_notes: string | null
  notes: string | null
  created_by: string | null
  created_at: string
  updated_at: string
  archived_at: string | null
}

type VehicleDocumentRow = {
  id: string
  organization_id: string
  vehicle_id: string
  document_type: VehicleDocumentType
  document_number: string | null
  issuer: string | null
  issued_on: string | null
  expires_on: string | null
  file_path: string | null
  notes: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

type CustomerRow = {
  id: string
  organization_id: string
  customer_type: CustomerType
  first_name: string | null
  last_name: string | null
  company_name: string | null
  /** Generated column. */
  display_name: string
  name_ar?: string | null
  /** Generated: normalized bilingual search key. */
  name_search_normalized?: string | null
  email: string | null
  phone: string | null
  secondary_phone: string | null
  date_of_birth: string | null
  /** Nationality, distinct from the address country. */
  nationality_country_code: string | null
  preferred_locale: string | null
  /** Generated: digits only, for matching. Never displayed. */
  phone_normalized: string
  /** Generated: lowercased and trimmed. */
  email_normalized: string
  address_line1: string | null
  address_line2: string | null
  city: string | null
  region: string | null
  postal_code: string | null
  country_code: string | null
  tax_identifier?: string | null
  signature_path?: string | null
  notes: string | null
  created_by: string | null
  created_at: string
  updated_at: string
  archived_at: string | null
}

type VehicleImageRow = {
  id: string
  organization_id: string
  vehicle_id: string
  storage_path: string
  thumbnail_path: string | null
  content_type: 'image/png' | 'image/jpeg' | 'image/webp'
  byte_size: number
  width: number | null
  height: number | null
  is_primary: boolean
  sort_order: number
  caption: string | null
  uploaded_by: string | null
  created_at: string
  updated_at: string
}

/**
 * public.vehicle_fleet — the fleet read model.
 * Vehicle columns plus occupancy derived from contracts. Read-only.
 */
type VehicleFleetRow = {
  vehicle_id: string
  organization_id: string
  make: string
  model: string
  model_year: number | null
  registration_plate: string
  vin: string | null
  color: string | null
  category: string | null
  fuel_type: FuelType | null
  transmission: TransmissionType | null
  seats: number | null
  odometer: number
  fuel_percent?: number | null
  daily_rate_minor: number
  monthly_rate_minor?: number | null
  currency: string
  insurance_expires_on: string | null
  inspection_expires_on: string | null
  registration_expires_on: string | null
  next_service_on: string | null
  next_service_odometer?: number | null
  notes: string | null
  created_at: string
  updated_at: string
  archived_at: string | null
  operational_status: VehicleOperationalStatus
  current_rental_id: string | null
  current_rental_reference: string | null
  current_customer_id: string | null
  current_rental_ends_at: string | null
  next_rental_id: string | null
  next_rental_reference: string | null
  next_customer_id: string | null
  next_rental_starts_at: string | null
  effective_status: VehicleStatus
  is_available_now: boolean
  acquisition_method: VehicleAcquisitionMethod | null
  acquired_on: string | null
  acquisition_price_minor: number | null
  acquisition_currency: string | null
  acquisition_supplier: string | null
  acquisition_notes: string | null
}

export type FleetStatusCountsRow = {
  total: number
  available: number
  rented: number
  reserved: number
  maintenance: number
  unavailable: number
  archived: number
}

export type VehicleUsageRow = {
  rentals_count: number
  expenses_count: number
  financing_count: number
  documents_count: number
  images_count: number
  can_delete: boolean
}

type CustomerDocumentRow = {
  id: string
  organization_id: string
  customer_id: string
  document_type: CustomerDocumentType
  document_number: string
  /** Generated: uppercase alphanumerics only. Used for duplicate detection. */
  document_number_normalized: string
  issuing_country: string | null
  issued_on: string | null
  expires_on: string | null
  license_classes: string[] | null
  holder_name?: string | null
  notes: string | null
  file_path: string | null
  file_name: string | null
  file_mime_type: string | null
  file_size_bytes: number | null
  uploaded_by: string | null
  uploaded_at: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

/**
 * public.customer_directory — the customer list read model.
 * Carries validity and rental context, and deliberately no document numbers.
 */
type CustomerDirectoryRow = {
  customer_id: string
  organization_id: string
  customer_type: CustomerType
  display_name: string
  name_ar?: string | null
  first_name: string | null
  last_name: string | null
  company_name: string | null
  email: string | null
  phone: string | null
  secondary_phone: string | null
  date_of_birth: string | null
  nationality_country_code: string | null
  country_code: string | null
  city: string | null
  region: string | null
  postal_code: string | null
  address_line1: string | null
  address_line2: string | null
  preferred_locale: string | null
  notes: string | null
  created_at: string
  updated_at: string
  archived_at: string | null
  identity_document_count: number
  document_count: number
  identity_expires_on: string | null
  driver_license_id: string | null
  driver_license_country: string | null
  driver_license_issued_on: string | null
  driver_license_expires_on: string | null
  driver_license_classes: string[] | null
  has_driver_license: boolean
  rental_count: number
  first_rental_at: string | null
  last_rental_ends_at: string | null
  active_rental_id: string | null
  active_rental_reference: string | null
  active_rental_ends_at: string | null
  upcoming_rental_id: string | null
  upcoming_rental_reference: string | null
  upcoming_rental_starts_at: string | null
  outstanding_currency_count: number
  /** Null unless exactly one currency is involved — never a mixed-currency total. */
  outstanding_minor: number | null
  outstanding_currency: string | null
  name_search_normalized?: string | null
  tax_identifier?: string | null
}

export type CustomerRentalSummaryRow = {
  rental_count: number
  completed_count: number
  cancelled_count: number
  first_rental_at: string | null
  last_rental_ends_at: string | null
  active_rental_id: string | null
  upcoming_rental_id: string | null
}

export type CustomerFinancialSummaryRow = {
  currency: string
  rental_count: number
  charged_minor: number
  paid_minor: number
  outstanding_minor: number
  deposits_held_minor: number
}

export type CustomerDuplicateRow = {
  customer_id: string
  display_name: string
  archived_at: string | null
  match_reason: string
  match_strength: 'strong' | 'weak'
}

export type CustomerUsageRow = {
  rentals_count: number
  driver_on_count: number
  payments_count: number
  documents_count: number
  can_delete: boolean
}

type RentalRow = {
  id: string
  organization_id: string
  reference: string
  vehicle_id: string
  customer_id: string
  status: RentalStatus
  starts_at: string
  ends_at: string
  pickup_location: string | null
  return_location: string | null
  currency: string
  daily_rate_minor: number
  monthly_rate_minor?: number | null
  billable_days: number | null
  subtotal_minor: number
  extras_minor: number
  discount_minor: number
  tax_minor: number
  total_minor: number
  deposit_minor: number
  /** Rental charges settled. Deposits are excluded — see deposit_held_minor. */
  amount_paid_minor: number
  /** Refundable deposit actually held. Derived from payments; never revenue. */
  deposit_held_minor: number
  /** Generated column. */
  balance_due_minor: number
  /** Generated column. */
  payment_status: RentalPaymentStatus
  /** The rate applied to this contract, frozen against later agency changes. */
  tax_rate_bps: number
  tax_label: string | null
  pickup_odometer: number | null
  return_odometer: number | null
  pickup_fuel_percent: number | null
  return_fuel_percent: number | null
  picked_up_at: string | null
  returned_at: string | null
  pickup_condition_notes: string | null
  return_condition_notes: string | null
  pickup_recorded_by: string | null
  return_recorded_by: string | null
  confirmed_at: string | null
  /** The return date first agreed, kept when the hire is extended. */
  original_ends_at: string | null
  extension_count: number
  notes: string | null
  cancelled_at: string | null
  cancelled_by: string | null
  cancellation_reason: string | null
  completed_at: string | null
  assigned_driver_id?: string | null
  assigned_driver_daily_minor?: number
  commission_mode?: CommissionMode | null
  commission_rate_minor?: number
  commission_amount_minor?: number
  commission_payee_name?: string | null
  commission_vendor_id?: string | null
  commission_driver_id?: string | null
  rate_plan?: RentalRatePlan
  kms_allowed?: number | null
  excess_km_rate_minor?: number
  return_grace_minutes?: number
  cdw_accepted?: boolean | null
  pai_accepted?: boolean | null
  documents_deposited?: string | null
  documents_deposited_expiry?: string | null
  delivered_by?: string | null
  collected_by?: string | null
  vehicle_check_report?: VehicleCheckReport | null
  created_by: string | null
  created_at: string
  updated_at: string
}

/**
 * The frozen contract document.
 *
 * Written once by rental_issue_contract() and never updated, so the PDF renders
 * from this rather than from live rows: correcting a surname or re-plating a
 * vehicle must not silently rewrite an agreement somebody already signed.
 */
export type ContractSnapshot = {
  issued_at: string
  version: number
  contract_number: string
  agency: {
    name: string
    name_ar?: string | null
    legal_name: string | null
    tax_identifier: string | null
    commercial_registration_no?: string | null
    email: string | null
    phone: string | null
    website: string | null
    address_line1: string | null
    address_line2: string | null
    address_ar?: string | null
    city: string | null
    region: string | null
    postal_code: string | null
    country_code: string | null
    logo_path: string | null
    signature_path?: string | null
    seal_path?: string | null
    time_zone: string
    locale: string
    agreement_template?: AgreementTemplateId
    bilingual_agreement_enabled?: boolean
  }
  vehicle: {
    id: string
    make: string
    model: string
    model_year: number | null
    registration_plate: string
    vin: string | null
    color: string | null
    fuel_type: FuelType | null
    transmission: TransmissionType | null
    seats: number | null
  }
  vehicle_assignments?: ReadonlyArray<{
    sequence_no: number
    vehicle_id: string
    make: string
    model: string
    model_year: number | null
    registration_plate: string
    started_at: string
    ended_at: string | null
    odometer_out: number
    odometer_in: number | null
    fuel_out?: number | null
    fuel_in?: number | null
    driven_km: number | null
    swap_reason: RentalSwapReason
    notes: string | null
    vehicle_check_report?: VehicleCheckReport | null
  }>
  renter: {
    id: string
    display_name: string
    name_ar?: string | null
    customer_type: CustomerType
    email: string | null
    phone: string | null
    date_of_birth: string | null
    nationality_country_code: string | null
    address_line1: string | null
    address_line2: string | null
    city: string | null
    region: string | null
    postal_code: string | null
    country_code: string | null
    identity_documents: ReadonlyArray<{
      document_type: CustomerDocumentType
      document_number: string
      issuing_country: string | null
      issued_on?: string | null
      expires_on: string | null
    }>
  }
  drivers: ReadonlyArray<{
    customer_id: string
    display_name: string
    name_ar?: string | null
    nationality_country_code?: string | null
    role: RentalDriverRole
    license_number: string | null
    license_country: string | null
    license_issued_on?: string | null
    license_expires_on: string | null
    license_classes: string[] | null
  }>
  rental: {
    starts_at: string
    ends_at: string
    original_ends_at: string | null
    pickup_location: string | null
    return_location: string | null
    billable_days: number | null
    daily_rate_minor: number
    rate_plan?: RentalRatePlan
    kms_allowed?: number | null
    excess_km_rate_minor?: number
    cdw_accepted?: boolean | null
    pai_accepted?: boolean | null
    documents_deposited?: string | null
    documents_deposited_expiry?: string | null
    delivered_by?: string | null
    collected_by?: string | null
    notes: string | null
  }
  pricing: {
    currency: string
    subtotal_minor: number
    discount_minor: number
    tax_minor: number
    tax_rate_bps: number
    tax_label: string | null
    total_minor: number
    deposit_minor: number
    amount_paid_minor?: number
    balance_due_minor?: number
    refunded_minor?: number
    last_payment_method?: PaymentMethod | null
    last_payment_receipt_number?: string | null
    last_payment_reference?: string | null
    last_payment_paid_at?: string | null
    line_items: ReadonlyArray<{
      kind: RentalChargeKind
      description: string
      quantity: number
      unit_amount_minor: number
      amount_minor: number
      is_taxable: boolean
    }>
  }
  handover: {
    picked_up_at: string | null
    pickup_odometer: number | null
    pickup_fuel_percent: number | null
    pickup_condition_notes: string | null
    returned_at: string | null
    return_odometer: number | null
    return_fuel_percent: number | null
    return_condition_notes: string | null
    total_driven_km?: number | null
    vehicle_check_report?: VehicleCheckReport | null
  }
  terms: {
    version: number
    contract_terms: string | null
    contract_terms_ar?: string | null
    accident_excess_minor?: number
    fuel_policy: string | null
    mileage_policy: string | null
    late_return_policy: string | null
    damage_policy: string | null
    deposit_policy: string | null
    footer: string | null
  }
  units: { distance: string; volume: string }
}

/** One row of the rentals list, with the joined facts the screen shows. */
type RentalBoardRow = {
  id: string
  organization_id: string
  reference: string
  status: RentalStatus
  starts_at: string
  ends_at: string
  pickup_location: string | null
  return_location: string | null
  currency: string
  total_minor: number
  amount_paid_minor: number
  balance_due_minor: number
  deposit_minor: number
  deposit_held_minor: number
  payment_status: RentalPaymentStatus
  picked_up_at: string | null
  returned_at: string | null
  extension_count: number
  created_at: string
  vehicle_id: string
  vehicle_make: string
  vehicle_model: string
  vehicle_model_year: number | null
  vehicle_plate: string
  customer_id: string
  customer_name: string
  customer_type: CustomerType
  primary_driver_id: string | null
  primary_driver_name: string | null
  /** The renter pays; the primary driver drives. Often, but not always, one person. */
  renter_is_not_driver: boolean
  driver_count: number
  is_overdue: boolean
  contract_version: number | null
  contract_status: ContractStatus | null
  contract_pdf_path: string | null
  contract_signed_at: string | null
  vehicle_odometer?: number | null
  vehicle_fuel_percent?: number | null
  assigned_driver_id?: string | null
  assigned_driver_name?: string | null
  assigned_driver_daily_minor?: number
  customer_name_ar?: string | null
  commission_mode?: CommissionMode | null
  commission_rate_minor?: number
  commission_amount_minor?: number
  commission_payee_name?: string | null
  commission_vendor_id?: string | null
  commission_driver_id?: string | null
  rate_plan?: RentalRatePlan
  kms_allowed?: number | null
  excess_km_rate_minor?: number
  total_driven_km?: number | null
  vehicle_leg_count?: number
  customer_name_search_normalized?: string | null
  assigned_driver_name_ar?: string | null
  assigned_driver_name_search_normalized?: string | null
}

export type DriverConflictRow = {
  driver_id: string
  rental_id: string
  reference: string
  vehicle_plate: string | null
  starts_at: string
  ends_at: string
}

/**
 * public.rental_schedule — the fleet timeline's read model.
 *
 * Narrower than the board on purpose: a schedule block cannot show a charge
 * breakdown. It carries the two facts a timeline cannot derive for itself —
 * whether the hire is late, and what that vehicle is committed to next.
 */
type RentalScheduleRow = {
  id: string
  organization_id: string
  reference: string
  status: RentalStatus
  starts_at: string
  ends_at: string
  original_ends_at: string | null
  pickup_location: string | null
  return_location: string | null
  picked_up_at: string | null
  returned_at: string | null
  extension_count: number

  currency: string
  total_minor: number
  balance_due_minor: number
  deposit_held_minor: number
  payment_status: RentalPaymentStatus

  vehicle_id: string
  vehicle_make: string
  vehicle_model: string
  vehicle_plate: string

  customer_id: string
  customer_name: string
  primary_driver_id: string | null
  primary_driver_name: string | null
  renter_is_not_driver: boolean
  driver_count: number

  /** Active, past its return time, and not yet returned. Derived, never stored. */
  is_overdue: boolean

  next_rental_id: string | null
  next_rental_reference: string | null
  next_rental_starts_at: string | null
  /** Minutes between this hire ending and the next beginning; negative is impossible. */
  turnaround_minutes: number | null

  contract_version: number | null
  contract_status: ContractStatus | null
  /** A contract exists and has not been superseded, so a move must amend it. */
  has_live_contract: boolean
}

type RentalConflictRow = {
  rental_id: string
  reference: string
  status: RentalStatus
  starts_at: string
  ends_at: string
  customer_name: string
}

export type RentalUsageRow = {
  line_item_count: number
  payment_count: number
  contract_count: number
  photo_count: number
  driver_count: number
  can_delete: boolean
}

export type RentalDeleteImpactRow = {
  rental_status: RentalStatus
  line_item_count: number
  payment_count: number
  contract_count: number
  photo_count: number
  driver_count: number
  assignment_count: number
  invoice_count: number
  ap_bill_count: number
  toll_fine_count: number
  expense_count: number
}

type RentalLineItemRow = {
  id: string
  organization_id: string
  rental_id: string
  kind: RentalChargeKind
  description: string
  quantity: number
  unit_amount_minor: number
  /** Signed: a discount line is negative. */
  amount_minor: number
  currency: string
  is_taxable: boolean
  sort_order: number
  created_by: string | null
  created_at: string
  updated_at: string
}

type RentalContractRow = {
  id: string
  organization_id: string
  rental_id: string
  version: number
  contract_number: string
  /** The frozen document. Rendered from this alone; never rewritten. */
  snapshot: ContractSnapshot
  terms_version: number
  status: ContractStatus
  issued_at: string
  issued_by: string | null
  signed_at: string | null
  renter_signature_path: string | null
  renter_signature_name: string | null
  agency_signature_path: string | null
  agency_signature_name: string | null
  agency_seal_path?: string | null
  pdf_path: string | null
  pdf_generated_at: string | null
  pdf_sha256: string | null
  pdf_byte_size: number | null
  superseded_at: string | null
  supersede_reason: string | null
  created_at: string
  updated_at: string
}

type RentalConditionPhotoRow = {
  id: string
  organization_id: string
  rental_id: string
  phase: RentalConditionPhase
  storage_path: string
  content_type: string
  byte_size: number
  caption: string | null
  uploaded_by: string | null
  uploaded_at: string
}

type RentalDriverRow = {
  id: string
  organization_id: string
  rental_id: string
  customer_id: string
  driver_role: RentalDriverRole
  license_number: string | null
  license_country: string | null
  license_expires_on: string | null
  created_at: string
  updated_at: string
}

type RentalVehicleAssignmentRow = {
  id: string
  organization_id: string
  rental_id: string
  vehicle_id: string
  sequence_no: number
  started_at: string
  ended_at: string | null
  odometer_out: number
  odometer_in: number | null
  fuel_out: number | null
  fuel_in: number | null
  swap_reason: RentalSwapReason
  notes: string | null
  vehicle_check_report?: VehicleCheckReport | null
  created_by: string | null
  created_at: string
}

type PaymentRow = {
  id: string
  organization_id: string
  rental_id: string | null
  rental_line_item_id: string | null
  customer_id: string | null
  direction: PaymentDirection
  purpose: PaymentPurpose
  method: PaymentMethod
  amount_minor: number
  currency: string
  paid_at: string
  receipt_number?: string | null
  reference: string | null
  notes: string | null
  recorded_by: string | null
  /** Reversal, not deletion. Voided entries stay visible and count nowhere. */
  voided_at: string | null
  voided_by: string | null
  void_reason: string | null
  retention_group_id?: string | null
  created_at: string
  updated_at: string
}

type ExpenseRow = {
  id: string
  organization_id: string
  /** Set only for an allocation of 'vehicle'; a rental cost reads its car through the hire. */
  vehicle_id: string | null
  rental_id: string | null
  category_id: string
  vendor_id: string | null
  allocation: ExpenseAllocation
  status: ExpenseStatus
  source: ExpenseSource
  description: string | null
  /** Gross total paid. The tax below is part of it, never added to it. */
  amount_minor: number
  tax_amount_minor: number
  tax_rate_bps: number | null
  tax_label: string | null
  currency: string
  /** The business date. `created_at` is when the receipt was typed in. */
  incurred_on: string
  payment_method: PaymentMethod | null
  reference: string | null
  notes: string | null
  odometer: number | null
  voided_at: string | null
  voided_by: string | null
  void_reason: string | null
  /** Reserved for the Financing module; always null for a hand-recorded cost. */
  financing_plan_id: string | null
  ap_bill_payment_id: string | null
  maintenance_record_id: string | null
  toll_fine_id: string | null
  created_by: string | null
  created_at: string
  updated_by: string | null
  updated_at: string
}

type ExpenseCategoryRow = {
  id: string
  organization_id: string
  name: string
  description: string | null
  /** Stable handle for the seeded set, so a rename cannot break anything. */
  system_key: string | null
  is_system: boolean
  default_allocation: ExpenseAllocation | null
  sort_order: number
  archived_at: string | null
  created_at: string
  updated_at: string
}

type ExpenseVendorRow = {
  id: string
  organization_id: string
  name: string
  /** Generated: upper-cased with runs of whitespace collapsed. */
  name_normalized: string
  email: string | null
  phone: string | null
  tax_identifier: string | null
  address: string | null
  notes: string | null
  archived_at: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

type ExpenseAttachmentRow = {
  id: string
  organization_id: string
  expense_id: string
  kind: ExpenseDocumentKind
  storage_path: string
  file_name: string
  content_type: string
  byte_size: number
  sha256: string | null
  uploaded_by: string | null
  uploaded_at: string
}

/**
 * public.expense_ledger — one cost with its category, vendor, vehicle and
 * contract already resolved. The vehicle on a rental cost is read through the
 * hire, so the two can never disagree.
 */
type ExpenseLedgerRow = {
  id: string
  organization_id: string
  incurred_on: string
  description: string | null
  amount_minor: number
  tax_amount_minor: number
  net_amount_minor: number
  tax_rate_bps: number | null
  tax_label: string | null
  currency: string
  status: ExpenseStatus
  source: ExpenseSource
  allocation: ExpenseAllocation
  payment_method: PaymentMethod | null
  reference: string | null
  notes: string | null
  odometer: number | null
  category_id: string
  category_name: string
  category_system_key: string | null
  category_archived: boolean
  vendor_id: string | null
  vendor_name: string | null
  vendor_archived: boolean
  effective_vehicle_id: string | null
  vehicle_plate: string | null
  vehicle_make: string | null
  vehicle_model: string | null
  vehicle_archived: boolean
  rental_id: string | null
  rental_reference: string | null
  attachment_count: number
  voided_at: string | null
  void_reason: string | null
  created_by: string | null
  created_at: string
  updated_by: string | null
  updated_at: string
  ap_bill_payment_id: string | null
  maintenance_record_id: string | null
  toll_fine_id: string | null
}

/** One row per currency: this product never adds two together. */
export type ExpenseSummaryRow = {
  currency: string
  total_minor: number
  overhead_minor: number
  vehicle_minor: number
  rental_minor: number
  tax_minor: number
  expense_count: number
  voided_count: number
}

export type ExpenseCategoryBreakdownRow = {
  category_id: string
  category_name: string
  currency: string
  total_minor: number
  expense_count: number
}

/**
 * Revenue less the costs directly attributable to one vehicle. Excludes agency
 * overhead, financing and depreciation — a contribution, not a profit.
 */
export type VehicleOperatingSummaryRow = {
  currency: string
  rental_revenue_minor: number
  direct_expense_minor: number
  vehicle_expense_minor: number
  rental_expense_minor: number
  operating_contribution_minor: number
  rental_count: number
  expense_count: number
}

export type RentalExpenseSummaryRow = {
  currency: string
  total_minor: number
  expense_count: number
}

export type DuplicateExpenseRow = {
  expense_id: string
  incurred_on: string
  description: string | null
  amount_minor: number
  currency: string
  vendor_name: string | null
  match_reason: string
  match_strength: string
}

/**
 * One material edit: what moved, from what, to what, by whom, when.
 * Written by a trigger; the application can only read it.
 */
type ExpenseChangeEventRow = {
  id: string
  organization_id: string
  expense_id: string
  kind: ExpenseChangeKind
  changes: Record<string, { from: unknown; to: unknown }>
  changed_by: string | null
  changed_by_name?: string | null
  changed_at: string
  reason: string | null
}

export type DuplicateVendorRow = {
  vendor_id: string
  name: string
  archived_at: string | null
  match_reason: string
  match_strength: string
}

export type ExpenseUsageRow = {
  expense_count: number
  can_delete: boolean
}

/**
 * One financing arrangement for one vehicle.
 *
 * The nullable money columns are the point of the whole module. A NULL rate,
 * financed amount, instalment or balloon means the agency has not said — which
 * is a different fact from zero, and every total downstream treats it as one.
 */
type FinancingAgreementRow = {
  id: string
  organization_id: string
  vehicle_id: string
  lender_id: string
  agreement_type: FinancingAgreementType
  agreement_status: FinancingAgreementStatus
  mode: FinancingMode
  reference: string | null
  currency: string
  financed_amount_minor: number | null
  down_payment_amount_minor: number | null
  rate_bps: number | null
  installment_amount_minor: number | null
  installments_count: number | null
  payment_frequency: FinancingFrequency
  schedule_anchor_day: number
  balloon_minor: number | null
  starts_on: string
  ends_on: string | null
  first_payment_on: string | null
  payoff_on: string | null
  closure_reason: string | null
  schedule_revision: number
  notes: string | null
  activated_at: string | null
  closed_at: string | null
  closed_by: string | null
  created_by: string | null
  created_at: string
  updated_by: string | null
  updated_at: string
}

type LenderRow = {
  id: string
  organization_id: string
  name: string
  name_normalized: string
  kind: LenderKind
  email: string | null
  phone: string | null
  tax_identifier: string | null
  /** The agreement or customer number quoted to the lender. Never a credential. */
  account_reference: string | null
  address: string | null
  notes: string | null
  archived_at: string | null
  created_by: string | null
  created_at: string
  updated_by: string | null
  updated_at: string
}

type FinancingInstallmentRow = {
  id: string
  organization_id: string
  agreement_id: string
  sequence: number
  due_on: string
  expected_total_minor: number
  /** NULL when the split is unknown, which is normal for a payment plan. */
  expected_principal_minor: number | null
  expected_interest_minor: number | null
  expected_fees_minor: number
  remaining_principal_minor: number | null
  is_balloon: boolean
  revision: number
  created_at: string
}

/** principal + interest + fees + unallocated = amount, enforced by the database. */
type FinancingPaymentRow = {
  id: string
  organization_id: string
  agreement_id: string
  installment_id: string | null
  purpose: FinancingPaymentPurpose
  status: FinancingPaymentStatus
  paid_on: string
  currency: string
  amount_minor: number
  principal_minor: number
  interest_minor: number
  fees_minor: number
  unallocated_minor: number
  method: PaymentMethod | null
  reference: string | null
  notes: string | null
  voided_at: string | null
  voided_by: string | null
  void_reason: string | null
  recorded_by: string | null
  created_at: string
  updated_by: string | null
  updated_at: string
}

type FinancingDocumentRow = {
  id: string
  organization_id: string
  agreement_id: string
  kind: FinancingDocumentKind
  storage_path: string
  file_name: string
  content_type: string
  byte_size: number
  sha256: string | null
  document_on: string | null
  reference: string | null
  uploaded_by: string | null
  uploaded_at: string
}

type FinancingChangeEventRow = {
  id: string
  organization_id: string
  agreement_id: string
  payment_id: string | null
  kind: FinancingChangeKind
  changes: Record<string, { from: unknown; to: unknown }>
  reason: string | null
  changed_by: string | null
  changed_by_name?: string | null
  changed_at: string
}

/** One instalment with what has actually been allocated to it. */
export type FinancingInstallmentStatusRow = {
  id: string
  organization_id: string
  agreement_id: string
  sequence: number
  due_on: string
  expected_total_minor: number
  expected_principal_minor: number | null
  expected_interest_minor: number | null
  expected_fees_minor: number
  remaining_principal_minor: number | null
  is_balloon: boolean
  revision: number
  currency: string
  agreement_status: FinancingAgreementStatus
  paid_minor: number
  principal_paid_minor: number
  interest_paid_minor: number
  fees_paid_minor: number
  unallocated_paid_minor: number
  payment_count: number
  outstanding_minor: number
  is_overdue: boolean
  state: FinancingInstallmentState
}

export type FinancingAgreementOverviewRow = FinancingAgreementRow & {
  vehicle_plate: string
  vehicle_make: string
  vehicle_model: string
  vehicle_archived: boolean
  lender_name: string
  lender_kind: LenderKind
  lender_archived: boolean
  cash_paid_minor: number
  principal_paid_minor: number
  interest_paid_minor: number
  fees_paid_minor: number
  unallocated_minor: number
  payment_count: number
  /** Interest plus fees. Never principal, never the unallocated part. */
  financing_cost_minor: number
  /** False when some payment's composition is unknown. */
  cost_complete: boolean
  /** NULL whenever the arithmetic cannot support a figure. */
  remaining_principal_minor: number | null
  principal_known: boolean
  scheduled_total_minor: number
  remaining_scheduled_minor: number
  overdue_minor: number
  overdue_count: number
  installment_rows: number
  next_due_on: string | null
  next_due_minor: number | null
}

export type FinancingProjectedInstallment = {
  sequence: number
  due_on: string
  expected_total_minor: number
  expected_principal_minor: number | null
  expected_interest_minor: number | null
  remaining_principal_minor: number | null
  is_balloon: boolean
}

export type FinancingDueObligationRow = {
  installment_id: string
  agreement_id: string
  vehicle_id: string
  vehicle_plate: string
  vehicle_make: string
  vehicle_model: string
  lender_name: string
  reference: string | null
  currency: string
  sequence: number
  due_on: string
  expected_total_minor: number
  outstanding_minor: number
  is_balloon: boolean
  is_overdue: boolean
  days_until_due: number
  state: FinancingInstallmentState
}

export type VehicleFinancingSummaryRow = {
  currency: string
  agreement_count: number
  active_agreement_count: number
  cash_paid_minor: number
  principal_paid_minor: number
  interest_paid_minor: number
  fees_paid_minor: number
  unallocated_minor: number
  financing_cost_minor: number
  cost_complete: boolean
  remaining_principal_minor: number | null
  principal_known: boolean
  overdue_minor: number
  next_due_on: string | null
  next_due_minor: number | null
}

export type OrganizationFinancingSummaryRow = {
  currency: string
  agreement_count: number
  active_agreement_count: number
  draft_agreement_count: number
  cash_paid_minor: number
  principal_paid_minor: number
  interest_paid_minor: number
  fees_paid_minor: number
  unallocated_minor: number
  financing_cost_minor: number
  cost_complete: boolean
  remaining_principal_minor: number | null
  /** Active agreements whose balance cannot be derived. Never counted as zero. */
  unknown_principal_count: number
  overdue_minor: number
  overdue_count: number
  due_soon_minor: number
  due_soon_count: number
}

export type DuplicateLenderRow = {
  lender_id: string
  name: string
  archived_at: string | null
  match_reason: string
  match_strength: string
}

export type DuplicateFinancingPaymentRow = {
  payment_id: string
  paid_on: string
  amount_minor: number
  reference: string | null
  match_reason: string
  match_strength: string
}

export type FinancingUsageRow = {
  agreement_count: number
  can_delete: boolean
}

/**
 * A linked telematics account. Carries no credential: the token lives in
 * Supabase Vault and its reference lives in a table the browser cannot name.
 */
type GpsProviderConnectionRow = {
  id: string
  organization_id: string
  provider: GpsProvider
  label: string
  base_url: string
  status: GpsConnectionStatus
  /** Bumped on rotation and disconnect, so a superseded sync cannot report health. */
  generation: number
  account_label: string | null
  unit_count: number | null
  last_verified_at: string | null
  last_sync_started_at: string | null
  last_sync_success_at: string | null
  last_sync_duration_ms: number | null
  last_error_category: string | null
  last_error_message: string | null
  last_error_at: string | null
  disabled_at: string | null
  disabled_by: string | null
  created_by: string | null
  created_at: string
  updated_by: string | null
  updated_at: string
}

type GpsUnitRow = {
  id: string
  organization_id: string
  connection_id: string
  /** Opaque, always text: a provider's integers do not get to lose precision. */
  external_id: string
  name: string
  device_uid: string | null
  hardware: string | null
  availability: GpsUnitAvailability
  capabilities: GpsCapability[]
  metadata: Record<string, unknown>
  first_seen_at: string
  last_seen_at: string
  missing_since: string | null
  created_at: string
  updated_at: string
}

type GpsUnitAssignmentRow = {
  id: string
  organization_id: string
  vehicle_id: string
  unit_id: string
  role: GpsAssignmentRole
  assigned_at: string
  assigned_by: string | null
  unassigned_at: string | null
  unassigned_by: string | null
  note: string | null
}

/** One row per device: the last known position, never a telemetry archive. */
type GpsPositionRow = {
  unit_id: string
  organization_id: string
  observed_at: string
  received_at: string
  latitude: number | null
  longitude: number | null
  position_valid: boolean
  speed_kph: number | null
  heading_deg: number | null
  altitude_m: number | null
  satellites: number | null
  ignition: boolean | null
  movement: GpsMovementState | null
  provider_online: boolean | null
  odometer_km: number | null
  engine_hours: number | null
  metadata: Record<string, unknown>
  updated_at: string
}

type GpsSyncRunRow = {
  id: string
  organization_id: string
  connection_id: string
  started_at: string
  finished_at: string | null
  duration_ms: number | null
  outcome: GpsSyncOutcome | null
  unit_count: number | null
  position_count: number | null
  skipped_count: number | null
  error_category: string | null
  error_message: string | null
  triggered_by: string | null
}

/**
 * The map and list read model. Carries no customer identity — who is driving is
 * asked of Rentals, separately, when an authorised person opens a panel.
 */
export type GpsFleetRow = {
  vehicle_id: string
  organization_id: string
  vehicle_make: string
  vehicle_model: string
  vehicle_plate: string
  vehicle_archived: boolean
  assignment_id: string
  assigned_at: string
  unit_id: string
  unit_external_id: string
  unit_name: string
  unit_availability: GpsUnitAvailability
  capabilities: GpsCapability[]
  connection_id: string
  connection_label: string
  provider: GpsProvider
  connection_status: GpsConnectionStatus
  observed_at: string | null
  received_at: string | null
  latitude: number | null
  longitude: number | null
  position_valid: boolean | null
  speed_kph: number | null
  heading_deg: number | null
  altitude_m: number | null
  satellites: number | null
  ignition: boolean | null
  movement: GpsMovementState | null
  odometer_km: number | null
  engine_hours: number | null
  /** What the provider says about connectivity. NULL is unknown, not offline. */
  provider_online: boolean | null
  position_freshness: GpsPositionFreshness
  sync_health: GpsSyncHealth
  position_age_seconds: number | null
  current_rental_id: string | null
  current_rental_reference: string | null
  current_rental_ends_at: string | null
  vehicle_status: VehicleStatus
}

export type GpsUnitInventoryRow = {
  id: string
  organization_id: string
  connection_id: string
  connection_label: string
  provider: GpsProvider
  external_id: string
  name: string
  device_uid: string | null
  hardware: string | null
  availability: GpsUnitAvailability
  capabilities: GpsCapability[]
  first_seen_at: string
  last_seen_at: string
  missing_since: string | null
  assignment_id: string | null
  assigned_at: string | null
  vehicle_id: string | null
  vehicle_plate: string | null
  vehicle_make: string | null
  vehicle_model: string | null
  last_position_at: string | null
  provider_online: boolean | null
}

export type GpsAttentionSignalRow = {
  signal: 'connection_unhealthy' | 'position_stale' | 'no_position' | 'device_missing'
  severity: 'info' | 'warning' | 'critical'
  vehicle_id: string | null
  vehicle_plate: string | null
  unit_id: string | null
  connection_id: string | null
  detail: string
  since: string | null
}

/** A bounded historical track, fetched through the adapter and never stored. */
export type GpsTrackPoint = {
  observedAt: string
  latitude: number
  longitude: number
  speedKph?: number
  headingDeg?: number
  altitudeM?: number
  satellites?: number
}

export type GpsTrack = {
  points: GpsTrackPoint[]
  totalPoints: number
  truncated: boolean
  from: string
  to: string
}

// -----------------------------------------------------------------------------
// SaaS Billing & Subscriptions
//
// What an agency pays US. Not a rental payment, not a deposit, not a financing
// instalment — those live in their own modules and share nothing with these.
// -----------------------------------------------------------------------------

/** Mirrors public.subscription_status. */
export type SubscriptionStatus =
  | 'incomplete'
  | 'incomplete_expired'
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'canceled'
  | 'unpaid'
  | 'paused'

export type BillingInterval = 'day' | 'week' | 'month' | 'year'

/** free: a zero-price plan. razorpay: Razorpay charges it. manual: assigned by the admin. */
export type SubscriptionProvider = 'free' | 'razorpay' | 'manual'

export type PlatformPaymentStatus = 'created' | 'authorized' | 'captured' | 'failed' | 'refunded'

type DriverRow = {
  id: string
  organization_id: string
  full_name: string
  name_ar?: string | null
  name_search_normalized?: string | null
  phone: string | null
  email: string | null
  date_of_birth?: string | null
  driver_type: DriverType
  status: DriverStatus
  default_vehicle_id: string | null
  license_number: string | null
  license_class: string | null
  license_country: string | null
  license_issued_on: string | null
  license_expires_on: string | null
  commercial_permit_number: string | null
  commercial_permit_expires_on: string | null
  currency: string
  daily_allowance_minor: number
  notes: string | null
  archived_at: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

type ApBillRow = {
  id: string
  organization_id: string
  vendor_id: string | null
  driver_id: string | null
  vehicle_id: string | null
  category_id: string | null
  maintenance_record_id: string | null
  toll_fine_id?: string | null
  rental_id?: string | null
  payee_name: string
  bill_number: string | null
  description: string
  currency: string
  issued_on: string
  due_on: string
  total_minor: number
  amount_paid_minor: number
  balance_due_minor: number
  status: ApBillStatus
  notes: string | null
  void_reason: string | null
  voided_at: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

type ApBillPaymentRow = {
  id: string
  organization_id: string
  bill_id: string
  amount_minor: number
  currency: string
  paid_on: string
  method: PaymentMethod
  reference: string | null
  notes: string | null
  voided_at: string | null
  void_reason?: string | null
  voided_by?: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

type MaintenanceServiceComponentRow = {
  id: string
  organization_id: string
  name: string
  base_service_type: MaintenanceServiceType
  interval_km: number | null
  created_by: string | null
  created_at: string
  updated_at: string
}

type MaintenanceRecordRow = {
  id: string
  organization_id: string
  vehicle_id: string
  vendor_id: string | null
  component_id?: string | null
  service_type: MaintenanceServiceType
  status: MaintenanceStatus
  title: string
  description: string | null
  workshop_name: string | null
  scheduled_on: string | null
  completed_on: string | null
  odometer_km: number | null
  next_service_on: string | null
  next_service_odometer_km: number | null
  currency: string
  estimated_cost_minor: number
  actual_cost_minor: number
  notes: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

type TollAndFineRow = {
  id: string
  organization_id: string
  vehicle_id: string
  rental_id: string | null
  driver_id: string | null
  rental_line_item_id: string | null
  kind: TollFineKind
  status: TollFineStatus
  occurred_at: string
  due_on: string | null
  reference_number: string | null
  authority_or_plaza: string | null
  description: string
  currency: string
  amount_minor: number
  notes: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

type InvoiceRow = {
  id: string
  organization_id: string
  rental_id: string | null
  rental_line_item_id: string | null
  customer_id: string
  document_type: InvoiceDocumentType
  invoice_number: string
  status: InvoiceStatus
  currency: string
  issued_on: string
  due_on: string | null
  subtotal_minor: number
  tax_rate_bps: number
  tax_minor: number
  total_minor: number
  tax_label: string | null
  line_summary: string
  notes: string | null
  sac_code?: string | null
  place_of_supply?: string | null
  gst_mode?: 'auto' | 'cgst_sgst' | 'igst' | 'none'
  seller_gstin?: string | null
  customer_gstin?: string | null
  line_items?: unknown[]
  voided_at: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

export type PlanLimits = {
  max_vehicles?: number | null
  max_team_members?: number | null
  max_drivers?: number | null
  extra_vehicles?: number
  extra_team_members?: number
  extra_drivers?: number
  calendar?: boolean
  drivers?: boolean
  maintenance?: boolean
  compliance?: boolean
  tolls_and_fines?: boolean
  accounts_receivable?: boolean
  accounts_payable?: boolean
  invoices?: boolean
  security_deposits?: boolean
  expenses?: boolean
  financing?: boolean
  gps_tracking?: boolean
  reports?: boolean
  pdf_contracts?: boolean
  csv_exports?: boolean
  custom_branding?: boolean
  support?: boolean
  commission_pricing?: boolean
  bilingual_arabic_agreement?: boolean
  non_revenue_movements?: boolean
  finance_receipts?: boolean
  versioned_contracts?: boolean
  quotations?: boolean
}

type OrganizationFeatureOverridesRow = {
  organization_id: string
  overrides: Record<string, boolean | number | null>
  updated_by: string | null
  created_at: string
  updated_at: string
}

type VehicleMovementRow = {
  id: string
  organization_id: string
  vehicle_id: string
  driver_id: string | null
  operator_name: string
  operator_phone: string | null
  operator_search_normalized?: string | null
  movement_type: VehicleMovementType
  status: VehicleMovementStatus
  started_at: string
  ended_at: string | null
  odometer_out: number | null
  odometer_in: number | null
  fuel_out: number | null
  fuel_in: number | null
  purpose: string | null
  notes: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

/** The agency's own plan, as its owner sees it. */
export type AgencyPlanOverviewRow = {
  plan_id: string | null
  plan_name: string | null
  plan_description: string | null
  amount_minor: number | null
  currency: string | null
  billing_interval: BillingInterval | null
  trial_days: number
  features: string[]
  limits: PlanLimits
  vehicle_count: number
  member_count: number
  driver_count?: number
  status: SubscriptionStatus | null
  provider: SubscriptionProvider | null
  current_period_end: string | null
  pending_plan_id: string | null
  pending_plan_name: string | null
  pending_razorpay_subscription_id: string | null
  company_name: string | null
  support_email: string | null
  cancel_at_period_end?: boolean
  trial_used?: boolean
}

export type AgencyPlanRow = {
  id: string
  name: string
  description: string | null
  amount_minor: number
  currency: string
  billing_interval: BillingInterval
  trial_days: number
  badge_text: string | null
  is_highlighted: boolean
  features: string[]
  limits: PlanLimits
  is_default: boolean
  is_current: boolean
}

export type PublicPricingPlanRow = {
  id: string
  name: string
  description: string | null
  amount_minor: number
  currency: string
  billing_interval: BillingInterval
  interval_count: number
  trial_days: number
  badge_text: string | null
  is_highlighted: boolean
  is_default: boolean
  sort_order: number
  features: string[]
  limits: PlanLimits
}

export type AgencyPaymentRow = {
  id: string
  plan_name: string | null
  amount_minor: number
  currency: string
  status: PlatformPaymentStatus
  razorpay_payment_id: string
  failure_reason: string | null
  paid_at: string | null
  created_at: string
}

/** One agency, as the platform operator is allowed to see it. */
export type PlatformAgencyRow = {
  organization_id: string
  name: string
  owner_email: string | null
  signed_up_at: string
  plan_id: string | null
  plan_name: string | null
  amount_minor: number | null
  currency: string | null
  billing_interval: BillingInterval | null
  interval_count: number | null
  status: SubscriptionStatus | null
  provider: SubscriptionProvider | null
}

export type PlatformAgencyDetailRow = {
  organization_id: string
  name: string
  owner_name: string | null
  owner_email: string | null
  signed_up_at: string
  member_count: number
  vehicle_count: number
  plan_id: string | null
  plan_name: string | null
  amount_minor: number | null
  currency: string | null
  billing_interval: BillingInterval | null
  status: SubscriptionStatus | null
  provider: SubscriptionProvider | null
  razorpay_subscription_id: string | null
  current_period_end: string | null
  pending_plan_name: string | null
  cancel_at_period_end?: boolean
  trial_used_at?: string | null
}

export type PlatformAgencyWipeSummary = {
  organization_id: string
  vehicles_deleted: number
  customers_deleted: number
  drivers_deleted: number
  rentals_deleted: number
  movements_deleted: number
  invoices_deleted: number
  payments_deleted: number
  expenses_deleted: number
  ap_bills_deleted: number
  maintenance_deleted: number
  tolls_deleted: number
  financing_deleted: number
  gps_units_deleted: number
  notifications_deleted: number
  team_events_deleted: number
  storage_removed?: number
}

export type PlatformPlanRow = {
  id: string
  name: string
  description: string | null
  amount_minor: number
  currency: string
  billing_interval: BillingInterval
  interval_count: number
  trial_days: number
  badge_text: string | null
  is_highlighted: boolean
  features: string[]
  limits: PlanLimits
  is_active: boolean
  is_default: boolean
  sort_order: number
  subscriber_count: number
}

/** Monthly subscription value of paid plans in one currency, and what was collected this month. */
export type PlatformRevenueRow = {
  currency: string
  monthly_recurring_minor: number
  subscription_count: number
  collected_this_month_minor: number
}

export type PlatformDashboardRow = {
  total_agencies: number
  new_agencies_30d: number
  paying_agencies: number
  free_agencies: number
  attention_agencies: number
  failed_payments_30d: number
}

export type PlatformPaymentRow = {
  id: string
  organization_id: string
  organization_name: string
  plan_name: string | null
  amount_minor: number
  currency: string
  status: PlatformPaymentStatus
  razorpay_payment_id: string
  razorpay_subscription_id: string | null
  failure_reason: string | null
  paid_at: string | null
  created_at: string
}

export type PlatformFinanceEntryType =
  'expense' | 'asset_purchase' | 'income' | 'deposit' | 'withdrawal' | 'transfer'

export type PlatformAccountType = 'asset' | 'liability' | 'equity' | 'income' | 'expense'

export type PlatformAccountSubType =
  | 'cash'
  | 'bank'
  | 'gateway'
  | 'partner_wallet'
  | 'receivable'
  | 'tax_input'
  | 'fixed_asset'
  | 'accumulated_depreciation'
  | 'other_asset'
  | 'tax_payable'
  | 'payable'
  | 'other_liability'
  | 'capital'
  | 'drawings'
  | 'subscription_revenue'
  | 'other_income'
  | 'sales_refund'
  | 'operating_expense'
  | 'other'

export type PlatformAccountBalance = {
  currency: string
  debit_minor: number
  credit_minor: number
  balance_minor: number
}

export type PlatformFinanceAccountRow = {
  id: string
  code: string
  name: string
  account_type: PlatformAccountType
  sub_type: PlatformAccountSubType
  normal_balance: 'debit' | 'credit'
  partner_id: string | null
  partner_name: string | null
  bank_name: string | null
  account_number_last4: string | null
  default_currency: string
  is_system: boolean
  is_active: boolean
  notes: string | null
  created_at: string
  balances: PlatformAccountBalance[]
}

export type PlatformPartnerCurrencyBalance = {
  currency: string
  deposited_minor: number
  collections_minor: number
  transfers_in_minor: number
  spent_minor: number
  refunded_by_partner_minor: number
  withdrawn_minor: number
  transfers_out_minor: number
  balance_minor: number
}

export type PlatformFinancePartnerRow = {
  id: string
  name: string
  role_title: string | null
  email: string | null
  notes: string | null
  is_active: boolean
  created_at: string
  wallet_account_id: string | null
  balances: PlatformPartnerCurrencyBalance[]
}

export type PlatformFinanceEntryRow = {
  id: string
  entry_type: PlatformFinanceEntryType
  partner_id: string | null
  partner_name: string | null
  to_partner_id: string | null
  to_partner_name: string | null
  account_id: string | null
  account_name: string | null
  to_account_id: string | null
  to_account_name: string | null
  counter_account_id: string | null
  counter_account_name: string | null
  amount_minor: number
  tax_minor: number
  tax_label: string | null
  currency: string
  category: string | null
  description: string
  reference: string | null
  voucher_no: string | null
  entry_date: string
  created_at: string
}

export type PlatformFinanceSummaryRow = {
  currency: string
  collected_total_minor: number
  refunded_total_minor: number
  other_income_minor: number
  net_revenue_minor: number
  total_expenses_minor: number
  total_deposits_minor: number
  total_withdrawals_minor: number
  net_profit_minor: number
  cash_and_bank_balance_minor: number
  combined_partner_balance_minor: number
  accounts_receivable_minor: number
  accounts_payable_minor: number
  fixed_assets_minor: number
  net_tax_payable_minor: number
}

export type PlatformFinancePaymentRow = {
  id: string
  organization_id: string
  organization_name: string
  plan_id: string | null
  plan_name: string | null
  amount_minor: number
  refunded_amount_minor: number
  currency: string
  status: PlatformPaymentStatus
  source: 'razorpay' | 'manual'
  partner_id: string | null
  partner_name: string | null
  account_id: string | null
  account_name: string | null
  refund_partner_id: string | null
  refund_partner_name: string | null
  refund_account_id: string | null
  refund_account_name: string | null
  refund_reason: string | null
  refunded_at: string | null
  notes: string | null
  razorpay_payment_id: string
  razorpay_subscription_id: string | null
  failure_reason: string | null
  paid_at: string | null
  created_at: string
}

export type PlatformVoucherType =
  | 'expense'
  | 'asset_purchase'
  | 'income'
  | 'transfer'
  | 'capital'
  | 'drawing'
  | 'subscription_payment'
  | 'subscription_refund'
  | 'vendor_bill'
  | 'vendor_payment'
  | 'receivable_invoice'
  | 'receivable_payment'
  | 'journal'

export type PlatformBillStatus = 'open' | 'partial' | 'paid' | 'void'

export type PlatformFinanceBillRow = {
  id: string
  bill_no: string
  vendor_name: string
  bill_date: string
  due_date: string | null
  currency: string
  expense_account_id: string
  expense_account_name: string
  partner_id: string | null
  partner_name: string | null
  subtotal_minor: number
  tax_minor: number
  tax_label: string | null
  total_minor: number
  paid_minor: number
  balance_minor: number
  status: PlatformBillStatus
  description: string
  notes: string | null
  created_at: string
}

export type PlatformFinanceReceivableRow = {
  id: string
  organization_id: string | null
  organization_name: string | null
  customer_name: string
  invoice_no: string
  issue_date: string
  due_date: string | null
  currency: string
  income_account_id: string
  income_account_name: string
  subtotal_minor: number
  tax_minor: number
  tax_label: string | null
  total_minor: number
  collected_minor: number
  balance_minor: number
  status: PlatformBillStatus
  description: string
  notes: string | null
  created_at: string
}

export type PlatformCashFlowRow = {
  currency: string
  opening_cash_minor: number
  operating_inflow_minor: number
  operating_outflow_minor: number
  operating_net_minor: number
  investing_net_minor: number
  financing_inflow_minor: number
  financing_outflow_minor: number
  financing_net_minor: number
  net_cash_change_minor: number
  closing_cash_minor: number
}

export type PlatformTaxSummaryRow = {
  currency: string
  output_tax_minor: number
  input_tax_minor: number
  net_tax_payable_minor: number
}

export type PlatformFinanceJournalLine = {
  id: string
  account_id: string
  account_code: string
  account_name: string
  account_type: PlatformAccountType
  partner_id: string | null
  partner_name: string | null
  debit_minor: number
  credit_minor: number
  line_memo: string | null
}

export type PlatformFinanceJournalRow = {
  id: string
  voucher_no: string
  voucher_type: PlatformVoucherType
  entry_date: string
  currency: string
  partner_id: string | null
  partner_name: string | null
  source_entry_id: string | null
  source_payment_id: string | null
  reference: string | null
  narration: string
  total_minor: number
  lines: PlatformFinanceJournalLine[]
  created_at: string
}

export type PlatformAccountLedgerRow = {
  line_id: string
  journal_id: string
  voucher_no: string
  voucher_type: PlatformVoucherType
  entry_date: string
  currency: string
  narration: string
  reference: string | null
  counterparty_accounts: string | null
  partner_name: string | null
  debit_minor: number
  credit_minor: number
  opening_balance_minor: number
  running_balance_minor: number
}

export type PlatformTrialBalanceRow = {
  account_id: string
  code: string
  name: string
  account_type: PlatformAccountType
  sub_type: PlatformAccountSubType
  normal_balance: 'debit' | 'credit'
  currency: string
  period_debit_minor: number
  period_credit_minor: number
  closing_debit_minor: number
  closing_credit_minor: number
}

export type PlatformStatementRow = {
  section: 'pnl' | 'balance_sheet'
  account_id: string | null
  code: string
  name: string
  account_type: PlatformAccountType
  sub_type: string
  currency: string
  amount_minor: number
}

export type EmailVerificationMethod = 'link' | 'otp'

export type PlatformDemoAccountRow = {
  id: string
  organization_id: string | null
  user_id: string
  demo_email: string
  demo_label: string
  features_snapshot: Record<string, boolean>
  limits_snapshot: {
    max_vehicles?: number | null
    max_team_members?: number | null
    max_drivers?: number | null
  }
  expires_at: string
  created_at: string
}

export type PlatformSettingsRow = {
  company_name: string | null
  support_email: string | null
  last_webhook_at: string | null
  last_webhook_event: string | null
  require_email_verification: boolean
  email_verification_method?: EmailVerificationMethod
}

export type PlatformOperatorRow = {
  user_id: string
  claimed_at: string
}

/** An admin account, as listed inside the admin area. */
export type PlatformAdminRow = {
  user_id: string
  email: string | null
  full_name: string
  claimed_at: string
}

export type DemoRequestStatus = 'new' | 'contacted' | 'scheduled' | 'archived'

export type DemoRequestFleetSize = '1-10' | '11-30' | '31-100' | '100+'

export type PlatformDemoRequestRow = {
  id: string
  full_name: string
  email: string
  phone: string
  company_name: string
  fleet_size: DemoRequestFleetSize
  notes: string | null
  status: DemoRequestStatus
  created_at: string
  updated_at: string
}

export type SupportTicketCategory = 'general' | 'billing' | 'bug' | 'feature_request' | 'account'

export type SupportTicketPriority = 'low' | 'normal' | 'high' | 'urgent'

export type SupportTicketStatus =
  'open' | 'in_progress' | 'waiting_on_customer' | 'resolved' | 'closed'

export type SupportAuthorRole = 'agency' | 'admin'

export type AgencySupportTicketRow = {
  id: string
  ticket_number: string
  subject: string
  category: SupportTicketCategory
  priority: SupportTicketPriority
  status: SupportTicketStatus
  created_by: string
  creator_name: string
  creator_email: string | null
  comment_count: number
  last_reply_at: string
  last_reply_by_role: SupportAuthorRole
  has_unread: boolean
  resolved_at: string | null
  created_at: string
}

export type PlatformSupportTicketRow = AgencySupportTicketRow & {
  organization_id: string
  organization_name: string
}

export type SupportCommentRow = {
  id: string
  ticket_id: string
  author_id: string | null
  author_role: SupportAuthorRole
  author_name: string
  body: string
  attachment_path: string | null
  attachment_name: string | null
  attachment_content_type: string | null
  attachment_byte_size: number | null
  created_at: string
}

export type AgencySupportUnreadRow = {
  unread_count: number
  latest_reply_at: string | null
  latest_ticket: string | null
  latest_subject: string | null
  latest_author: string | null
}

export type PlatformSupportUnreadRow = {
  unread_count: number
  latest_reply_at: string | null
  latest_ticket: string | null
  latest_subject: string | null
  latest_agency: string | null
}

// -----------------------------------------------------------------------------
// Notifications & Reminders
//
// Nothing here is a sentence. A notification is a typed `kind` plus the facts
// it is about, and the interface writes the words — so wording can change, and
// a second language can be added, without rewriting anything that was stored.
// -----------------------------------------------------------------------------

export type NotificationCategory =
  'rentals' | 'compliance' | 'financing' | 'gps' | 'team' | 'billing'

/** Operational urgency, not decoration. */
export type NotificationSeverity = 'info' | 'attention' | 'urgent'

export type NotificationKind =
  | 'rental_pickup_due'
  | 'rental_return_due'
  | 'rental_return_overdue'
  | 'rental_balance_outstanding'
  | 'vehicle_compliance_due'
  | 'vehicle_compliance_expired'
  | 'vehicle_service_due'
  | 'vehicle_service_overdue'
  | 'financing_due'
  | 'financing_overdue'
  | 'gps_connection_unhealthy'
  | 'gps_position_stale'
  | 'team_invitation_accepted'
  | 'team_ownership_transferred'
  | 'team_role_changed'
  | 'team_member_removed'
  | 'billing_subscription_activated'
  | 'billing_payment_failed'
  | 'billing_payment_recovered'
  | 'billing_cancellation_scheduled'
  | 'billing_subscription_ended'
  | 'billing_plan_changed'
  | 'billing_attention_required'

/** Which slice of the feed to ask for. */
export type NotificationScope = 'active' | 'unread' | 'attention' | 'all'

export type NotificationRow = {
  /**
   * The episode this row is. Deterministic and derived from the source facts,
   * so read state survives a refresh and a materially new episode — a
   * rescheduled pickup, an escalation from due to overdue — gets its own.
   */
  fingerprint: string
  kind: NotificationKind
  category: NotificationCategory
  severity: NotificationSeverity
  subject_id: string | null
  subject_label: string | null
  secondary_id: string | null
  secondary_label: string | null
  /** The business instant this is about, never when the row was generated. */
  occurred_at: string | null
  due_on: string | null
  amount_minor: number | null
  currency: string | null
  action_path: string | null
  context: Json
  read_at: string | null
  dismissed_at: string | null
  snoozed_until: string | null
  total_count: number
}

export type NotificationPreferenceRow = {
  category: NotificationCategory
  muted: boolean
  available: boolean
}

// -----------------------------------------------------------------------------
// Team, invitations & membership
//
// Nothing here carries a token. `create_team_invitation` and
// `resend_team_invitation` return one, once, and it is never stored, never
// listed, and never returned again.
// -----------------------------------------------------------------------------

export type InvitationDelivery =
  | 'pending'
  /** An email API took the message. NOT a claim that anybody received it. */
  | 'accepted_by_provider'
  | 'failed'
  /** No provider configured; an administrator took a one-time link instead. */
  | 'manual_link'
  | 'not_configured'

/** Derived from accepted_at, revoked_at and expires_at. Never stored. */
export type InvitationState = 'pending' | 'accepted' | 'expired' | 'revoked'

export type TeamEventKind =
  | 'invitation_created'
  | 'invitation_resent'
  | 'invitation_revoked'
  | 'invitation_accepted'
  | 'invitation_link_revealed'
  | 'role_changed'
  | 'member_removed'
  | 'member_left'
  | 'ownership_transferred'

export type TeamMemberRow = {
  user_id: string
  display_name: string
  email: string | null
  role: OrgRole
  joined_at: string
  job_title: string | null
  is_self: boolean
  permission_overrides: Record<string, boolean>
}

export type TeamInvitationRow = {
  id: string
  email: string
  role: OrgRole
  state: InvitationState
  created_at: string
  expires_at: string
  last_sent_at: string | null
  send_count: number
  delivery_state: InvitationDelivery
  delivery_detail: string | null
  invited_by_name: string
  revoke_reason: string | null
  accepted_at: string | null
  /** Null until something has actually been sent. */
  resend_available_at: string | null
  total_count: number
  permission_overrides: Record<string, boolean>
}

export type TeamEventRow = {
  id: string
  event: TeamEventKind
  occurred_at: string
  actor_name: string
  target_name: string
  target_email: string | null
  previous_role: OrgRole | null
  new_role: OrgRole | null
  detail: string | null
  total_count: number
}

export type TeamSeatSummaryRow = {
  active_members: number
  owners: number
  admins: number
  managers: number
  staff: number
  open_invitations: number
  owner_user_id: string | null
}

/** The one-time result of minting or rotating an invitation token. */
export type TeamInvitationIssueRow = {
  invitation_id: string | null
  token: string | null
  expires_at: string | null
  outcome: 'created' | 'reissued' | 'already_member'
}

export type TeamInvitationMessageRow = {
  organization_name: string
  email: string
  role: OrgRole
  invited_by_name: string
  expires_at: string
}

export type AcceptInvitationRow = {
  organization_id: string
  organization_name: string
  role: OrgRole
  outcome: 'joined' | 'already_member'
}

// -----------------------------------------------------------------------------
// Reports & Fleet Analytics
//
// Every money figure below is per currency, because nothing in this product
// converts between them. A row is one currency's answer; two rows are two
// answers, never a total.
// -----------------------------------------------------------------------------

/** Period flows. Revenue is rental-charge cash; deposits are reported apart from it. */
export type ReportBusinessSummaryRow = {
  currency: string
  is_default_currency: boolean
  rental_revenue_minor: number
  rental_charges_in_minor: number
  rental_refunds_out_minor: number
  deposit_in_minor: number
  deposit_out_minor: number
  operating_expense_minor: number
  operating_expense_tax_minor: number
  operating_result_minor: number
  financing_cash_paid_minor: number
  financing_principal_minor: number
  financing_cost_minor: number
  financing_unallocated_minor: number
  /** False when some payment's composition was never stated. Cost is then a floor. */
  financing_cost_complete: boolean
  /** Operating result less financing cash. A management figure, not a profit. */
  after_financing_minor: number
  rental_payment_count: number
  expense_count: number
  financing_payment_count: number
}

/** Balances as at `computed_at`. Deliberately not period-filtered. */
export type ReportPositionSummaryRow = {
  currency: string
  is_default_currency: boolean
  computed_at: string
  outstanding_minor: number
  outstanding_rental_count: number
  deposits_held_minor: number
  deposits_rental_count: number
  /** NULL where the arithmetic cannot support a figure. Never render as zero. */
  remaining_principal_minor: number | null
  principal_known_count: number
  principal_unknown_count: number
  financing_overdue_minor: number
  financing_overdue_count: number
  open_payables_minor: number
  open_payables_count: number
  unbilled_tolls_minor: number
  unbilled_tolls_count: number
  overpaid_minor: number
  overpaid_rental_count: number
}

export type ReportSeriesRow = {
  bucket_start: string
  rental_revenue_minor: number
  operating_expense_minor: number
  operating_result_minor: number
  financing_cash_minor: number
}

export type ReportFleetRow = {
  vehicle_id: string
  registration_plate: string
  make: string
  model: string
  model_year: number | null
  archived_at: string | null
  acquired_on: string | null
  currency: string
  rental_revenue_minor: number
  vehicle_expense_minor: number
  rental_expense_minor: number
  direct_expense_minor: number
  operating_contribution_minor: number
  currency_conflict: boolean
  financing_cash_minor: number
  financing_cost_minor: number
  financing_cost_complete: boolean
  after_financing_minor: number
  hires_started: number
  hires_completed: number
  rented_days: number
  in_service_days: number
  /** NULL when the vehicle was not in service at all during the window. */
  utilisation_bps: number | null
  distance_units: number
  expense_count: number
  outstanding_minor: number
}

export type ReportUtilisationRow = {
  bucket_start: string
  vehicle_days_available: number
  vehicle_days_rented: number
  hires_started: number
  utilisation_bps: number | null
}

export type ReportExpenseDimension = 'category' | 'vendor' | 'allocation'

export type ReportExpenseRow = {
  dimension_id: string | null
  dimension_key: string | null
  dimension_label: string
  dimension_archived: boolean
  currency: string
  gross_minor: number
  tax_minor: number
  net_minor: number
  expense_count: number
  last_incurred_on: string | null
}

export type ReportRentalOperationsRow = {
  created: number
  confirmed: number
  started: number
  picked_up: number
  returned: number
  completed: number
  cancelled: number
  returned_late: number
  active_now: number
  reserved_now: number
  avg_billable_days: number | null
  avg_actual_hours: number | null
  extensions: number
  cancellation_bps: number | null
}

export type ReportRentalValueRow = {
  currency: string
  completed_count: number
  completed_total_minor: number
  avg_completed_value_minor: number | null
  avg_daily_value_minor: number | null
  revenue_minor: number
}

export type ReportCustomerCohortRow = {
  renters_in_period: number
  first_time_renters: number
  returning_renters: number
  repeat_rate_bps: number | null
  rentals_in_period: number
  rentals_per_renter: number | null
  customers_total: number
}

/** A reporting projection: a name and money, never a contact detail. */
export type ReportCustomerBalanceRow = {
  customer_id: string
  display_name: string
  customer_type: CustomerType
  archived_at: string | null
  currency: string
  rental_count: number
  charged_minor: number
  paid_minor: number
  outstanding_minor: number
  deposits_held_minor: number
  last_rental_starts_at: string | null
  total_rows: number
}

export type ReportCustomerRevenueRow = {
  customer_id: string
  display_name: string
  customer_type: CustomerType
  currency: string
  rental_count: number
  revenue_minor: number
}

export type ReportFinancingRow = {
  agreement_id: string
  reference: string | null
  vehicle_id: string
  registration_plate: string
  vehicle_archived: boolean
  lender_id: string
  lender_name: string
  agreement_type: FinancingAgreementType
  mode: FinancingMode
  currency: string
  cash_paid_minor: number
  principal_paid_minor: number
  financing_cost_minor: number
  unallocated_minor: number
  cost_complete: boolean
  remaining_principal_minor: number | null
  principal_known: boolean
  overdue_minor: number
  overdue_count: number
  next_due_on: string | null
  next_due_minor: number | null
}

/** A stamped snapshot. This deployment has no scheduler, so there is no history. */
export type ReportGpsCoverageRow = {
  computed_at: string
  fresh_minutes: number
  stale_minutes: number
  vehicles_total: number
  vehicles_tracked: number
  vehicles_untracked: number
  positions_fresh: number
  positions_stale: number
  positions_very_stale: number
  positions_future: number
  positions_unknown: number
  link_online: number
  link_offline: number
  /** The provider said nothing. Not the same as offline. */
  link_unreported: number
  devices_total: number
  devices_assigned: number
  devices_spare: number
  devices_missing: number
  connections_total: number
  connections_healthy: number
  last_sync_success_at: string | null
}

export type ReportComplianceRow = {
  document_kind: 'insurance' | 'inspection' | 'registration'
  lead_days: number
  expired: number
  due_soon: number
  valid: number
  /** No date on file. A data gap, counted apart from a breach. */
  unrecorded: number
}

export type OrganizationOverviewRow = {
  currency: string
  time_zone: string
  fleet_total: number
  fleet_available: number
  fleet_rented: number
  fleet_reserved: number
  fleet_maintenance: number
  fleet_unavailable: number
  customers_total: number
  rentals_total: number
  rentals_active: number
  rentals_upcoming: number
  rentals_completed_in_period: number
  revenue_minor: number
  expenses_minor: number
  profit_minor: number
  outstanding_minor: number
  deposits_held_minor: number
  excluded_currency_records: number
}

export type FinancialSeriesRow = {
  bucket_start: string
  revenue_minor: number
  expenses_minor: number
}

/** Columns a client may set on insert; the rest are defaulted or generated. */
type Insertable<Row, Required extends keyof Row, Omitted extends keyof Row = never> = Pick<
  Row,
  Required
> &
  Partial<Omit<Row, Required | Omitted>>

/** Columns a client may change; identity, provenance and generated columns are frozen by triggers. */
type Updatable<Row, Frozen extends keyof Row> = Partial<Omit<Row, Frozen>>

type ManagedColumns = 'created_at' | 'updated_at'
type GeneratedRentalColumns = 'balance_due_minor' | 'payment_status' | 'amount_paid_minor'

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: ProfileRow
        Insert: Insertable<ProfileRow, 'id', ManagedColumns>
        Update: Updatable<ProfileRow, 'id' | ManagedColumns>
        Relationships: []
      }
      organizations: {
        Row: OrganizationRow
        Insert: Insertable<OrganizationRow, 'name' | 'slug', 'id' | ManagedColumns>
        Update: Updatable<OrganizationRow, 'id' | 'slug' | 'created_by' | ManagedColumns>
        Relationships: []
      }
      platform_operators: {
        Row: PlatformOperatorRow
        Insert: Insertable<PlatformOperatorRow, 'user_id', 'claimed_at'>
        Update: Updatable<PlatformOperatorRow, 'user_id' | 'claimed_at'>
        Relationships: []
      }
      organization_members: {
        Row: OrganizationMemberRow
        Insert: Insertable<
          OrganizationMemberRow,
          'organization_id' | 'user_id',
          'id' | ManagedColumns
        >
        Update: Updatable<
          OrganizationMemberRow,
          'id' | 'organization_id' | 'user_id' | ManagedColumns
        >
        Relationships: []
      }
      organization_settings: {
        Row: OrganizationSettingsRow
        Insert: Insertable<OrganizationSettingsRow, 'organization_id', ManagedColumns>
        Update: Updatable<OrganizationSettingsRow, 'organization_id' | ManagedColumns>
        Relationships: []
      }
      quotations: {
        Row: QuotationRow
        Insert: Insertable<
          QuotationRow,
          'organization_id' | 'recipient_name' | 'currency' | 'items',
          'id' | 'created_by' | ManagedColumns
        >
        Update: Updatable<QuotationRow, 'id' | 'organization_id' | 'created_by' | ManagedColumns>
        Relationships: []
      }
      vehicles: {
        Row: VehicleRow
        Insert: Insertable<
          VehicleRow,
          'organization_id' | 'make' | 'model' | 'registration_plate' | 'currency',
          'id' | ManagedColumns
        >
        Update: Updatable<VehicleRow, 'id' | 'organization_id' | 'created_by' | ManagedColumns>
        Relationships: []
      }
      vehicle_documents: {
        Row: VehicleDocumentRow
        Insert: Insertable<
          VehicleDocumentRow,
          'organization_id' | 'vehicle_id' | 'document_type',
          'id' | ManagedColumns
        >
        Update: Updatable<
          VehicleDocumentRow,
          'id' | 'organization_id' | 'created_by' | ManagedColumns
        >
        Relationships: []
      }
      customer_documents: {
        Row: CustomerDocumentRow
        Insert: Insertable<
          CustomerDocumentRow,
          'organization_id' | 'customer_id' | 'document_type' | 'document_number',
          'id' | 'document_number_normalized' | ManagedColumns
        >
        Update: Updatable<
          CustomerDocumentRow,
          | 'id'
          | 'organization_id'
          | 'customer_id'
          | 'document_number_normalized'
          | 'created_by'
          | ManagedColumns
        >
        Relationships: []
      }
      vehicle_images: {
        Row: VehicleImageRow
        Insert: Insertable<
          VehicleImageRow,
          'organization_id' | 'vehicle_id' | 'storage_path' | 'content_type' | 'byte_size',
          'id' | ManagedColumns
        >
        Update: Updatable<
          VehicleImageRow,
          'id' | 'organization_id' | 'vehicle_id' | 'storage_path' | 'uploaded_by' | ManagedColumns
        >
        Relationships: []
      }
      customers: {
        Row: CustomerRow
        Insert: Insertable<
          CustomerRow,
          'organization_id',
          | 'id'
          | 'display_name'
          | 'phone_normalized'
          | 'email_normalized'
          | 'name_search_normalized'
          | ManagedColumns
        >
        Update: Updatable<
          CustomerRow,
          | 'id'
          | 'organization_id'
          | 'display_name'
          | 'phone_normalized'
          | 'email_normalized'
          | 'name_search_normalized'
          | 'created_by'
          | ManagedColumns
        >
        Relationships: []
      }
      rentals: {
        Row: RentalRow
        Insert: Insertable<
          RentalRow,
          'organization_id' | 'vehicle_id' | 'customer_id' | 'starts_at' | 'ends_at' | 'currency',
          'id' | 'reference' | GeneratedRentalColumns | ManagedColumns
        >
        Update: Updatable<
          RentalRow,
          | 'id'
          | 'organization_id'
          | 'reference'
          | 'created_by'
          | GeneratedRentalColumns
          | ManagedColumns
        >
        Relationships: []
      }
      rental_line_items: {
        Row: RentalLineItemRow
        Insert: Insertable<
          RentalLineItemRow,
          'organization_id' | 'rental_id' | 'description' | 'amount_minor',
          'id' | 'currency' | ManagedColumns
        >
        Update: Updatable<
          RentalLineItemRow,
          'id' | 'organization_id' | 'rental_id' | 'currency' | 'created_by' | ManagedColumns
        >
        Relationships: []
      }
      rental_contracts: {
        Row: RentalContractRow
        Insert: Insertable<
          RentalContractRow,
          'organization_id' | 'rental_id' | 'version' | 'contract_number' | 'snapshot',
          'id' | ManagedColumns
        >
        // Everything identifying the document is restored by a trigger on
        // update; only signature and PDF metadata are meant to be written here.
        Update: Updatable<
          RentalContractRow,
          | 'id'
          | 'organization_id'
          | 'rental_id'
          | 'version'
          | 'contract_number'
          | 'snapshot'
          | 'terms_version'
          | 'issued_at'
          | 'issued_by'
          | ManagedColumns
        >
        Relationships: []
      }
      rental_condition_photos: {
        Row: RentalConditionPhotoRow
        Insert: Insertable<
          RentalConditionPhotoRow,
          'organization_id' | 'rental_id' | 'phase' | 'storage_path' | 'content_type' | 'byte_size',
          'id' | 'uploaded_at'
        >
        Update: never
        Relationships: []
      }
      rental_drivers: {
        Row: RentalDriverRow
        Insert: Insertable<
          RentalDriverRow,
          'organization_id' | 'rental_id' | 'customer_id',
          'id' | ManagedColumns
        >
        Update: Updatable<RentalDriverRow, 'id' | 'organization_id' | 'rental_id' | ManagedColumns>
        Relationships: []
      }
      rental_vehicle_assignments: {
        Row: RentalVehicleAssignmentRow
        Insert: never
        Update: never
        Relationships: []
      }
      payments: {
        Row: PaymentRow
        Insert: Insertable<
          PaymentRow,
          'organization_id' | 'amount_minor' | 'currency',
          'id' | ManagedColumns
        >
        Update: Updatable<PaymentRow, 'id' | 'organization_id' | 'recorded_by' | ManagedColumns>
        Relationships: []
      }
      expenses: {
        Row: ExpenseRow
        Insert: Insertable<
          ExpenseRow,
          | 'organization_id'
          | 'category_id'
          | 'allocation'
          | 'amount_minor'
          | 'currency'
          | 'incurred_on',
          'id' | ManagedColumns
        >
        Update: Updatable<
          ExpenseRow,
          | 'id'
          | 'organization_id'
          | 'created_by'
          | 'voided_at'
          | 'voided_by'
          | 'financing_plan_id'
          | ManagedColumns
        >
        Relationships: []
      }
      expense_categories: {
        Row: ExpenseCategoryRow
        Insert: Insertable<ExpenseCategoryRow, 'organization_id' | 'name', 'id' | ManagedColumns>
        Update: Updatable<ExpenseCategoryRow, 'id' | 'organization_id' | ManagedColumns>
        Relationships: []
      }
      expense_vendors: {
        Row: ExpenseVendorRow
        Insert: Insertable<
          ExpenseVendorRow,
          'organization_id' | 'name',
          'id' | 'name_normalized' | ManagedColumns
        >
        Update: Updatable<
          ExpenseVendorRow,
          'id' | 'organization_id' | 'name_normalized' | 'created_by' | ManagedColumns
        >
        Relationships: []
      }
      expense_change_events: {
        Row: ExpenseChangeEventRow
        // Written only by app.record_expense_change(); there is no grant for it.
        Insert: never
        Update: never
        Relationships: []
      }
      expense_attachments: {
        Row: ExpenseAttachmentRow
        Insert: Insertable<
          ExpenseAttachmentRow,
          | 'organization_id'
          | 'expense_id'
          | 'storage_path'
          | 'file_name'
          | 'content_type'
          | 'byte_size',
          'id' | 'uploaded_at'
        >
        Update: never
        Relationships: []
      }
      financing_agreements: {
        Row: FinancingAgreementRow
        Insert: Insertable<
          FinancingAgreementRow,
          | 'organization_id'
          | 'vehicle_id'
          | 'lender_id'
          | 'currency'
          | 'starts_on'
          | 'schedule_anchor_day',
          'id' | ManagedColumns
        >
        Update: Updatable<
          FinancingAgreementRow,
          'id' | 'organization_id' | 'created_by' | ManagedColumns
        >
        Relationships: []
      }
      lenders: {
        Row: LenderRow
        Insert: Insertable<
          LenderRow,
          'organization_id' | 'name',
          'id' | 'name_normalized' | ManagedColumns
        >
        Update: Updatable<
          LenderRow,
          'id' | 'organization_id' | 'name_normalized' | 'created_by' | ManagedColumns
        >
        Relationships: []
      }
      financing_installments: {
        Row: FinancingInstallmentRow
        // Written only by financing_generate_schedule(); the application reads.
        Insert: never
        Update: never
        Relationships: []
      }
      financing_payments: {
        Row: FinancingPaymentRow
        Insert: Insertable<
          FinancingPaymentRow,
          'organization_id' | 'agreement_id' | 'paid_on' | 'currency' | 'amount_minor',
          'id' | ManagedColumns
        >
        Update: Updatable<
          FinancingPaymentRow,
          'id' | 'organization_id' | 'agreement_id' | 'recorded_by' | ManagedColumns
        >
        Relationships: []
      }
      financing_documents: {
        Row: FinancingDocumentRow
        Insert: Insertable<
          FinancingDocumentRow,
          | 'organization_id'
          | 'agreement_id'
          | 'storage_path'
          | 'file_name'
          | 'content_type'
          | 'byte_size',
          'id' | 'uploaded_at'
        >
        Update: never
        Relationships: []
      }
      gps_provider_connections: {
        Row: GpsProviderConnectionRow
        // Created and updated only by the trusted server-side integration.
        Insert: never
        Update: never
        Relationships: []
      }
      gps_units: {
        Row: GpsUnitRow
        Insert: never
        Update: never
        Relationships: []
      }
      gps_unit_assignments: {
        Row: GpsUnitAssignmentRow
        Insert: Insertable<GpsUnitAssignmentRow, 'organization_id' | 'vehicle_id' | 'unit_id', 'id'>
        Update: Updatable<GpsUnitAssignmentRow, 'id' | 'organization_id' | 'vehicle_id' | 'unit_id'>
        Relationships: []
      }
      gps_positions: {
        Row: GpsPositionRow
        // A position is evidence, not an assertion: only trusted server-side
        // code may write one.
        Insert: never
        Update: never
        Relationships: []
      }
      gps_sync_runs: {
        Row: GpsSyncRunRow
        Insert: never
        Update: never
        Relationships: []
      }
      financing_change_events: {
        Row: FinancingChangeEventRow
        // Written only by a trigger; there is no grant for anything else.
        Insert: never
        Update: never
        Relationships: []
      }
      drivers: {
        Row: DriverRow
        Insert: Insertable<
          DriverRow,
          'organization_id' | 'full_name' | 'currency',
          'id' | 'name_search_normalized' | 'created_by' | ManagedColumns
        >
        Update: Updatable<
          DriverRow,
          'id' | 'organization_id' | 'name_search_normalized' | 'created_by' | ManagedColumns
        >
        Relationships: []
      }
      ap_bills: {
        Row: ApBillRow
        Insert: Insertable<
          ApBillRow,
          'organization_id' | 'payee_name' | 'description' | 'currency' | 'due_on' | 'total_minor',
          'id' | 'amount_paid_minor' | 'balance_due_minor' | 'created_by' | ManagedColumns
        >
        Update: Updatable<
          ApBillRow,
          | 'id'
          | 'organization_id'
          | 'amount_paid_minor'
          | 'balance_due_minor'
          | 'created_by'
          | ManagedColumns
        >
        Relationships: []
      }
      ap_bill_payments: {
        Row: ApBillPaymentRow
        Insert: Insertable<
          ApBillPaymentRow,
          'organization_id' | 'bill_id' | 'amount_minor' | 'currency',
          'id' | 'created_by' | ManagedColumns
        >
        Update: Updatable<
          ApBillPaymentRow,
          'id' | 'organization_id' | 'bill_id' | 'created_by' | ManagedColumns
        >
        Relationships: []
      }
      maintenance_service_components: {
        Row: MaintenanceServiceComponentRow
        Insert: Insertable<
          MaintenanceServiceComponentRow,
          'organization_id' | 'name',
          'id' | 'created_by' | ManagedColumns
        >
        Update: Updatable<
          MaintenanceServiceComponentRow,
          'id' | 'organization_id' | 'created_by' | ManagedColumns
        >
        Relationships: []
      }
      maintenance_records: {
        Row: MaintenanceRecordRow
        Insert: Insertable<
          MaintenanceRecordRow,
          'organization_id' | 'vehicle_id' | 'title' | 'currency',
          'id' | 'created_by' | ManagedColumns
        >
        Update: Updatable<
          MaintenanceRecordRow,
          'id' | 'organization_id' | 'created_by' | ManagedColumns
        >
        Relationships: []
      }
      tolls_and_fines: {
        Row: TollAndFineRow
        Insert: Insertable<
          TollAndFineRow,
          | 'organization_id'
          | 'vehicle_id'
          | 'occurred_at'
          | 'description'
          | 'currency'
          | 'amount_minor',
          'id' | 'created_by' | ManagedColumns
        >
        Update: Updatable<TollAndFineRow, 'id' | 'organization_id' | 'created_by' | ManagedColumns>
        Relationships: []
      }
      invoices: {
        Row: InvoiceRow
        Insert: Insertable<
          InvoiceRow,
          | 'organization_id'
          | 'customer_id'
          | 'invoice_number'
          | 'currency'
          | 'total_minor'
          | 'line_summary',
          'id' | 'created_by' | ManagedColumns
        >
        Update: Updatable<InvoiceRow, 'id' | 'organization_id' | 'created_by' | ManagedColumns>
        Relationships: []
      }
      organization_feature_overrides: {
        Row: OrganizationFeatureOverridesRow
        Insert: Insertable<
          OrganizationFeatureOverridesRow,
          'organization_id',
          'updated_by' | ManagedColumns
        >
        Update: Updatable<OrganizationFeatureOverridesRow, 'organization_id' | ManagedColumns>
        Relationships: []
      }
      vehicle_movements: {
        Row: VehicleMovementRow
        Insert: Insertable<
          VehicleMovementRow,
          'organization_id' | 'vehicle_id' | 'operator_name',
          'id' | 'operator_search_normalized' | 'created_by' | ManagedColumns
        >
        Update: Updatable<
          VehicleMovementRow,
          'id' | 'organization_id' | 'operator_search_normalized' | 'created_by' | ManagedColumns
        >
        Relationships: []
      }
      /*
       * `notifications` was removed in 20260822100000. Its replacement is not a
       * table a client reads: conditions are derived on every call and personal
       * state is reached only through typed functions, so there is nothing here
       * to declare.
       */
    }
    Views: {
      vehicle_fleet: {
        Row: VehicleFleetRow
        Relationships: []
      }
      customer_directory: {
        Row: CustomerDirectoryRow
        Relationships: []
      }
      rental_board: {
        Row: RentalBoardRow
        Relationships: []
      }
      rental_schedule: {
        Row: RentalScheduleRow
        Relationships: []
      }
      expense_ledger: {
        Row: ExpenseLedgerRow
        Relationships: []
      }
      financing_agreement_overview: {
        Row: FinancingAgreementOverviewRow
        Relationships: []
      }
      financing_installment_status: {
        Row: FinancingInstallmentStatusRow
        Relationships: []
      }
      gps_fleet: {
        Row: GpsFleetRow
        Relationships: []
      }
      gps_unit_inventory: {
        Row: GpsUnitInventoryRow
        Relationships: []
      }
    }
    Functions: {
      create_organization: {
        Args: {
          p_name: string
          p_country?: string | null
          p_currency?: string | null
          p_time_zone?: string | null
          p_locale?: string | null
        }
        Returns: OrganizationRow
      }
      organization_overview: {
        Args: { p_organization_id: string; p_from: string; p_to: string }
        Returns: OrganizationOverviewRow[]
      }
      organization_financial_series: {
        Args: {
          p_organization_id: string
          p_from: string
          p_to: string
          p_granularity?: 'day' | 'week' | 'month'
        }
        Returns: FinancialSeriesRow[]
      }
      is_valid_time_zone: {
        Args: { p_time_zone: string }
        Returns: boolean
      }
      fleet_status_counts: {
        Args: { p_organization_id: string }
        Returns: FleetStatusCountsRow[]
      }
      vehicle_usage: {
        Args: { p_vehicle_id: string }
        Returns: VehicleUsageRow[]
      }
      customer_rental_summary: {
        Args: { p_customer_id: string }
        Returns: CustomerRentalSummaryRow[]
      }
      customer_financial_summary: {
        Args: { p_customer_id: string }
        Returns: CustomerFinancialSummaryRow[]
      }
      customer_usage: {
        Args: { p_customer_id: string }
        Returns: CustomerUsageRow[]
      }
      find_customer_duplicates: {
        Args: {
          p_organization_id: string
          p_email?: string | null
          p_phone?: string | null
          p_documents?: Json
          p_exclude_customer_id?: string | null
        }
        Returns: CustomerDuplicateRow[]
      }
      rental_billable_days: {
        Args: { p_starts_at: string; p_ends_at: string }
        Returns: number
      }
      rental_period_conflicts: {
        Args: {
          p_vehicle_id: string
          p_starts_at: string
          p_ends_at: string
          p_exclude_rental_id?: string | null
        }
        Returns: RentalConflictRow[]
      }
      driver_conflicts_between: {
        Args: {
          p_organization_id: string
          p_from: string
          p_to: string
          p_exclude_rental_id?: string | null
        }
        Returns: DriverConflictRow[]
      }
      organization_expense_summary: {
        Args: { p_organization_id: string; p_from: string; p_to: string }
        Returns: ExpenseSummaryRow[]
      }
      expense_category_breakdown: {
        Args: { p_organization_id: string; p_from: string; p_to: string }
        Returns: ExpenseCategoryBreakdownRow[]
      }
      vehicle_operating_summary: {
        Args: { p_vehicle_id: string; p_from: string; p_to: string }
        Returns: VehicleOperatingSummaryRow[]
      }
      rental_expense_summary: {
        Args: { p_rental_id: string }
        Returns: RentalExpenseSummaryRow[]
      }
      expense_void: {
        Args: { p_expense_id: string; p_reason?: string | null }
        Returns: ExpenseRow
      }
      find_duplicate_vendors: {
        Args: {
          p_organization_id: string
          p_name: string
          p_tax_identifier?: string | null
          p_exclude_vendor_id?: string | null
        }
        Returns: DuplicateVendorRow[]
      }
      find_duplicate_expenses: {
        Args: {
          p_organization_id: string
          p_vendor_id?: string | null
          p_reference?: string | null
          p_amount_minor?: number | null
          p_currency?: string | null
          p_incurred_on?: string | null
          p_exclude_expense_id?: string | null
        }
        Returns: DuplicateExpenseRow[]
      }
      expense_category_usage: {
        Args: { p_category_id: string }
        Returns: ExpenseUsageRow[]
      }
      financing_annuity_payment: {
        Args: {
          p_financed_minor: number
          p_rate_bps: number
          p_installments: number
          p_frequency: FinancingFrequency
          p_balloon_minor?: number
        }
        Returns: number
      }
      financing_projected_schedule: {
        Args: {
          p_mode: FinancingMode
          p_financed_minor: number | null
          p_rate_bps: number | null
          p_installments: number | null
          p_installment_minor: number | null
          p_first_payment_on: string
          p_anchor_day: number
          p_frequency: FinancingFrequency
          p_balloon_minor?: number
        }
        Returns: FinancingProjectedInstallment[]
      }
      financing_due_obligations: {
        Args: { p_organization_id: string; p_within_days?: number }
        Returns: FinancingDueObligationRow[]
      }
      vehicle_financing_summary: {
        Args: { p_vehicle_id: string; p_from: string; p_to: string }
        Returns: VehicleFinancingSummaryRow[]
      }
      organization_financing_summary: {
        Args: { p_organization_id: string; p_from: string; p_to: string }
        Returns: OrganizationFinancingSummaryRow[]
      }
      financing_generate_schedule: {
        Args: { p_agreement_id: string }
        Returns: number
      }
      financing_activate_agreement: {
        Args: { p_agreement_id: string }
        Returns: FinancingAgreementRow
      }
      financing_record_payment: {
        Args: {
          p_agreement_id: string
          p_paid_on: string
          p_amount_minor: number
          p_installment_id?: string | null
          p_principal_minor?: number | null
          p_interest_minor?: number | null
          p_fees_minor?: number | null
          p_purpose?: FinancingPaymentPurpose
          p_method?: PaymentMethod | null
          p_reference?: string | null
          p_notes?: string | null
        }
        Returns: FinancingPaymentRow
      }
      financing_apply_payment: {
        Args: {
          p_agreement_id: string
          p_paid_on: string
          p_amount_minor: number
          p_installment_id?: string | null
          p_principal_minor?: number | null
          p_interest_minor?: number | null
          p_fees_minor?: number | null
          p_purpose?: FinancingPaymentPurpose
          p_method?: PaymentMethod | null
          p_reference?: string | null
          p_notes?: string | null
          p_excess_mode?: 'cascade' | 'principal' | 'none'
        }
        Returns: FinancingPaymentRow
      }
      financing_void_payment: {
        Args: { p_payment_id: string; p_reason?: string | null }
        Returns: FinancingPaymentRow
      }
      financing_close_agreement: {
        Args: {
          p_agreement_id: string
          p_status: FinancingAgreementStatus
          p_reason?: string | null
          p_payoff_on?: string | null
        }
        Returns: FinancingAgreementRow
      }
      find_duplicate_lenders: {
        Args: {
          p_organization_id: string
          p_name: string
          p_tax_identifier?: string | null
          p_exclude_lender_id?: string | null
        }
        Returns: DuplicateLenderRow[]
      }
      find_duplicate_financing_payments: {
        Args: {
          p_agreement_id: string
          p_paid_on: string
          p_amount_minor: number
          p_reference?: string | null
          p_exclude_payment_id?: string | null
        }
        Returns: DuplicateFinancingPaymentRow[]
      }
      gps_assign_unit: {
        Args: { p_vehicle_id: string; p_unit_id: string; p_note?: string | null }
        Returns: GpsUnitAssignmentRow
      }
      gps_unassign_unit: {
        Args: { p_assignment_id: string }
        Returns: GpsUnitAssignmentRow
      }
      gps_attention_signals: {
        Args: { p_organization_id: string }
        Returns: GpsAttentionSignalRow[]
      }
      gps_resolve_tracked_vehicle: {
        Args: { p_vehicle_id: string }
        Returns: Array<{
          organization_id: string
          vehicle_id: string
          unit_id: string
          unit_external_id: string
          connection_id: string
          provider: GpsProvider
          base_url: string
          connection_status: GpsConnectionStatus
          generation: number
        }>
      }
      lender_usage: {
        Args: { p_lender_id: string }
        Returns: FinancingUsageRow[]
      }
      expense_vendor_usage: {
        Args: { p_vendor_id: string }
        Returns: ExpenseUsageRow[]
      }
      agency_plan_overview: {
        Args: { p_organization_id: string }
        Returns: AgencyPlanOverviewRow[]
      }
      agency_available_plans: {
        Args: { p_organization_id: string }
        Returns: AgencyPlanRow[]
      }
      agency_select_free_plan: {
        Args: { p_organization_id: string; p_plan_id: string }
        Returns: undefined
      }
      my_plan_selected_organizations: {
        Args: Record<string, never>
        Returns: string[]
      }
      my_agency_plan_limits: {
        Args: Record<string, never>
        Returns: { organization_id: string; limits: PlanLimits }[]
      }
      my_agency_subscription_states: {
        Args: Record<string, never>
        Returns: {
          organization_id: string
          status: SubscriptionStatus | null
          is_expired: boolean
          current_period_end: string | null
        }[]
      }
      agency_payment_history: {
        Args: { p_organization_id: string; p_limit?: number }
        Returns: AgencyPaymentRow[]
      }
      customer_nationality_countries: {
        Args: { p_organization_id: string }
        Returns: string[]
      }
      vehicle_makes: {
        Args: { p_organization_id: string }
        Returns: string[]
      }
      register_platform_operator: {
        Args: Record<string, never>
        Returns: undefined
      }
      public_pricing_plans: {
        Args: Record<string, never>
        Returns: PublicPricingPlanRow[]
      }
      platform_list_plans: {
        Args: Record<string, never>
        Returns: PlatformPlanRow[]
      }
      platform_create_plan: {
        Args: {
          p_name: string
          p_description: string | null
          p_amount_minor: number
          p_currency: string
          p_billing_interval: BillingInterval
          p_trial_days?: number
          p_badge_text?: string | null
          p_is_highlighted?: boolean
          p_features?: string[]
          p_limits?: PlanLimits
        }
        Returns: string
      }
      platform_update_plan: {
        Args: {
          p_plan_id: string
          p_name: string
          p_description: string | null
          p_sort_order: number | null
          p_trial_days?: number | null
          p_badge_text?: string | null
          p_is_highlighted?: boolean | null
          p_features?: string[] | null
          p_limits?: PlanLimits | null
        }
        Returns: undefined
      }
      platform_set_plan_active: {
        Args: { p_plan_id: string; p_active: boolean }
        Returns: undefined
      }
      platform_set_default_plan: {
        Args: { p_plan_id: string }
        Returns: undefined
      }
      platform_set_agency_plan: {
        Args: {
          p_organization_id: string
          p_plan_id: string | null
          p_status: SubscriptionStatus
          p_current_period_end?: string | null
        }
        Returns: undefined
      }
      platform_agency_directory: {
        Args: Record<string, never>
        Returns: PlatformAgencyRow[]
      }
      platform_agency_detail: {
        Args: { p_organization_id: string }
        Returns: PlatformAgencyDetailRow[]
      }
      platform_revenue_summary: {
        Args: Record<string, never>
        Returns: PlatformRevenueRow[]
      }
      platform_dashboard_summary: {
        Args: Record<string, never>
        Returns: PlatformDashboardRow[]
      }
      platform_list_payments: {
        Args: { p_status?: string | null; p_limit?: number; p_organization_id?: string | null }
        Returns: PlatformPaymentRow[]
      }
      platform_finance_list_accounts: {
        Args: { p_include_inactive?: boolean }
        Returns: PlatformFinanceAccountRow[]
      }
      platform_finance_upsert_account: {
        Args: {
          p_id?: string | null
          p_code: string
          p_name: string
          p_account_type?: string
          p_sub_type?: string
          p_bank_name?: string | null
          p_account_number_last4?: string | null
          p_default_currency?: string
          p_notes?: string | null
          p_is_active?: boolean
        }
        Returns: string
      }
      platform_finance_list_partners: {
        Args: Record<string, never>
        Returns: PlatformFinancePartnerRow[]
      }
      platform_finance_upsert_partner: {
        Args: {
          p_id?: string | null
          p_name: string
          p_role_title?: string | null
          p_email?: string | null
          p_notes?: string | null
          p_is_active?: boolean
        }
        Returns: string
      }
      platform_finance_delete_partner: {
        Args: { p_partner_id: string }
        Returns: boolean
      }
      platform_finance_list_entries: {
        Args: {
          p_entry_type?: string | null
          p_partner_id?: string | null
          p_currency?: string | null
          p_limit?: number
          p_account_id?: string | null
        }
        Returns: PlatformFinanceEntryRow[]
      }
      platform_finance_create_entry: {
        Args: {
          p_entry_type: string
          p_partner_id?: string | null
          p_to_partner_id?: string | null
          p_amount_minor: number
          p_currency: string
          p_category?: string | null
          p_description: string
          p_reference?: string | null
          p_entry_date?: string | null
          p_account_id?: string | null
          p_to_account_id?: string | null
          p_counter_account_id?: string | null
          p_tax_minor?: number
          p_tax_label?: string | null
        }
        Returns: string
      }
      platform_finance_delete_entry: {
        Args: { p_entry_id: string }
        Returns: boolean
      }
      platform_finance_summary: {
        Args: Record<string, never>
        Returns: PlatformFinanceSummaryRow[]
      }
      platform_finance_list_payments: {
        Args: { p_status?: string | null; p_organization_id?: string | null; p_limit?: number }
        Returns: PlatformFinancePaymentRow[]
      }
      platform_finance_record_payment: {
        Args: {
          p_organization_id: string
          p_plan_id?: string | null
          p_amount_minor: number
          p_currency: string
          p_paid_at?: string | null
          p_partner_id?: string | null
          p_reference?: string | null
          p_notes?: string | null
          p_account_id?: string | null
        }
        Returns: string
      }
      platform_finance_refund_payment: {
        Args: {
          p_payment_id: string
          p_refund_amount_minor?: number | null
          p_refund_reason?: string | null
          p_refund_partner_id?: string | null
          p_cancel_subscription?: boolean
          p_refund_account_id?: string | null
        }
        Returns: string
      }
      platform_finance_create_journal: {
        Args: {
          p_entry_date: string
          p_currency: string
          p_narration: string
          p_reference?: string | null
          p_lines: Json
        }
        Returns: string
      }
      platform_finance_delete_journal: {
        Args: { p_journal_id: string }
        Returns: boolean
      }
      platform_finance_list_journals: {
        Args: {
          p_from_date?: string | null
          p_to_date?: string | null
          p_voucher_type?: string | null
          p_account_id?: string | null
          p_currency?: string | null
          p_limit?: number
        }
        Returns: PlatformFinanceJournalRow[]
      }
      platform_finance_account_ledger: {
        Args: {
          p_account_id: string
          p_from_date?: string | null
          p_to_date?: string | null
          p_currency?: string | null
        }
        Returns: PlatformAccountLedgerRow[]
      }
      platform_finance_trial_balance: {
        Args: {
          p_from_date?: string | null
          p_as_of_date?: string | null
          p_currency?: string | null
        }
        Returns: PlatformTrialBalanceRow[]
      }
      platform_finance_statements: {
        Args: {
          p_from_date?: string | null
          p_as_of_date?: string | null
          p_currency?: string | null
        }
        Returns: PlatformStatementRow[]
      }
      platform_finance_cash_flow: {
        Args: {
          p_from_date?: string | null
          p_to_date?: string | null
          p_currency?: string | null
        }
        Returns: PlatformCashFlowRow[]
      }
      platform_finance_tax_summary: {
        Args: {
          p_from_date?: string | null
          p_to_date?: string | null
          p_currency?: string | null
        }
        Returns: PlatformTaxSummaryRow[]
      }
      platform_finance_get_lock_date: {
        Args: Record<string, never>
        Returns: string | null
      }
      platform_finance_set_lock_date: {
        Args: { p_lock_date?: string | null }
        Returns: string | null
      }
      platform_finance_list_bills: {
        Args: { p_status?: string | null; p_limit?: number }
        Returns: PlatformFinanceBillRow[]
      }
      platform_finance_create_bill: {
        Args: {
          p_vendor_name: string
          p_bill_no?: string | null
          p_bill_date?: string | null
          p_due_date?: string | null
          p_currency: string
          p_expense_account_id?: string | null
          p_subtotal_minor: number
          p_tax_minor?: number
          p_tax_label?: string | null
          p_description: string
          p_partner_id?: string | null
          p_notes?: string | null
        }
        Returns: string
      }
      platform_finance_pay_bill: {
        Args: {
          p_bill_id: string
          p_amount_minor: number
          p_account_id: string
          p_payment_date?: string | null
          p_partner_id?: string | null
          p_reference?: string | null
          p_notes?: string | null
        }
        Returns: string
      }
      platform_finance_delete_bill: {
        Args: { p_bill_id: string }
        Returns: boolean
      }
      platform_finance_list_receivables: {
        Args: { p_status?: string | null; p_limit?: number }
        Returns: PlatformFinanceReceivableRow[]
      }
      platform_finance_create_receivable: {
        Args: {
          p_customer_name: string
          p_organization_id?: string | null
          p_invoice_no?: string | null
          p_issue_date?: string | null
          p_due_date?: string | null
          p_currency: string
          p_income_account_id?: string | null
          p_subtotal_minor: number
          p_tax_minor?: number
          p_tax_label?: string | null
          p_description: string
          p_notes?: string | null
        }
        Returns: string
      }
      platform_finance_collect_receivable: {
        Args: {
          p_receivable_id: string
          p_amount_minor: number
          p_account_id: string
          p_payment_date?: string | null
          p_partner_id?: string | null
          p_reference?: string | null
          p_notes?: string | null
        }
        Returns: string
      }
      platform_finance_delete_receivable: {
        Args: { p_receivable_id: string }
        Returns: boolean
      }
      platform_demo_list: {
        Args: Record<string, never>
        Returns: PlatformDemoAccountRow[]
      }
      platform_cleanup_expired_demos: {
        Args: Record<string, never>
        Returns: number
      }
      platform_get_settings: {
        Args: Record<string, never>
        Returns: PlatformSettingsRow[]
      }
      platform_update_settings: {
        Args: {
          p_company_name: string | null
          p_support_email: string | null
          p_require_email_verification?: boolean | null
          p_email_verification_method?: EmailVerificationMethod | null
        }
        Returns: undefined
      }
      auth_signup_policy: {
        Args: Record<string, never>
        Returns: {
          require_email_verification: boolean
          email_verification_method: EmailVerificationMethod
        }[]
      }
      complete_my_email_verification: {
        Args: Record<string, never>
        Returns: string
      }
      platform_list_admins: {
        Args: Record<string, never>
        Returns: PlatformAdminRow[]
      }
      platform_grant_operator: {
        Args: { p_user_id: string }
        Returns: undefined
      }
      platform_revoke_operator: {
        Args: { p_user_id: string }
        Returns: undefined
      }
      submit_demo_request: {
        Args: {
          p_full_name: string
          p_email: string
          p_phone: string
          p_company_name: string
          p_fleet_size?: DemoRequestFleetSize
          p_notes?: string | null
        }
        Returns: undefined
      }
      platform_list_demo_requests: {
        Args: { p_status?: DemoRequestStatus | null; p_limit?: number }
        Returns: PlatformDemoRequestRow[]
      }
      platform_update_demo_request_status: {
        Args: { p_request_id: string; p_status: DemoRequestStatus }
        Returns: undefined
      }
      agency_list_support_tickets: {
        Args: { p_organization_id: string }
        Returns: AgencySupportTicketRow[]
      }
      agency_list_support_comments: {
        Args: { p_organization_id: string; p_ticket_id: string }
        Returns: SupportCommentRow[]
      }
      agency_create_support_ticket: {
        Args: {
          p_organization_id: string
          p_subject: string
          p_category?: SupportTicketCategory
          p_priority?: SupportTicketPriority
          p_message: string
          p_ticket_id?: string | null
          p_attachment_path?: string | null
          p_attachment_name?: string | null
          p_attachment_content_type?: string | null
          p_attachment_byte_size?: number | null
        }
        Returns: string
      }
      agency_reply_support_ticket: {
        Args: {
          p_organization_id: string
          p_ticket_id: string
          p_body: string
          p_attachment_path?: string | null
          p_attachment_name?: string | null
          p_attachment_content_type?: string | null
          p_attachment_byte_size?: number | null
        }
        Returns: string
      }
      agency_mark_support_ticket_read: {
        Args: { p_organization_id: string; p_ticket_id: string }
        Returns: undefined
      }
      agency_support_unread_summary: {
        Args: { p_organization_id: string }
        Returns: AgencySupportUnreadRow[]
      }
      agency_set_support_ticket_status: {
        Args: { p_organization_id: string; p_ticket_id: string; p_status: 'open' | 'resolved' }
        Returns: undefined
      }
      platform_list_support_tickets: {
        Args: { p_status?: SupportTicketStatus | null; p_limit?: number }
        Returns: PlatformSupportTicketRow[]
      }
      platform_list_support_comments: {
        Args: { p_ticket_id: string }
        Returns: SupportCommentRow[]
      }
      platform_reply_support_ticket: {
        Args: {
          p_ticket_id: string
          p_body: string
          p_status?: SupportTicketStatus | null
          p_attachment_path?: string | null
          p_attachment_name?: string | null
          p_attachment_content_type?: string | null
          p_attachment_byte_size?: number | null
        }
        Returns: string
      }
      platform_mark_support_ticket_read: {
        Args: { p_ticket_id: string }
        Returns: undefined
      }
      platform_support_unread_summary: {
        Args: Record<string, never>
        Returns: PlatformSupportUnreadRow[]
      }
      platform_update_support_ticket_status: {
        Args: { p_ticket_id: string; p_status: SupportTicketStatus }
        Returns: undefined
      }
      notification_feed: {
        Args: {
          p_organization_id: string
          p_scope?: NotificationScope
          p_limit?: number
          p_offset?: number
        }
        Returns: NotificationRow[]
      }
      notification_unread_count: {
        Args: { p_organization_id: string }
        Returns: number
      }
      notification_mark_read: {
        Args: { p_organization_id: string; p_fingerprint: string }
        Returns: void
      }
      notification_mark_all_read: {
        Args: { p_organization_id: string }
        Returns: number
      }
      notification_dismiss: {
        Args: { p_organization_id: string; p_fingerprint: string }
        Returns: void
      }
      notification_snooze: {
        Args: { p_organization_id: string; p_fingerprint: string; p_until: string }
        Returns: void
      }
      notification_preferences_for: {
        Args: { p_organization_id: string }
        Returns: NotificationPreferenceRow[]
      }
      notification_preference_set: {
        Args: {
          p_organization_id: string
          p_category: NotificationCategory
          p_muted: boolean
        }
        Returns: void
      }
      team_directory: {
        Args: { p_organization_id: string }
        Returns: TeamMemberRow[]
      }
      team_invitations: {
        Args: {
          p_organization_id: string
          p_include_history?: boolean
          p_limit?: number
          p_offset?: number
        }
        Returns: TeamInvitationRow[]
      }
      team_events: {
        Args: { p_organization_id: string; p_limit?: number; p_offset?: number }
        Returns: TeamEventRow[]
      }
      team_seat_summary: {
        Args: { p_organization_id: string }
        Returns: TeamSeatSummaryRow[]
      }
      team_invitation_message: {
        Args: { p_invitation_id: string }
        Returns: TeamInvitationMessageRow[]
      }
      create_team_invitation: {
        Args: {
          p_organization_id: string
          p_email: string
          p_role: OrgRole
          p_permission_overrides?: Record<string, boolean>
        }
        Returns: TeamInvitationIssueRow[]
      }
      resend_team_invitation: {
        Args: { p_invitation_id: string }
        Returns: TeamInvitationIssueRow[]
      }
      revoke_team_invitation: {
        Args: { p_invitation_id: string; p_reason?: string | null }
        Returns: void
      }
      record_invitation_delivery: {
        Args: { p_invitation_id: string; p_state: InvitationDelivery; p_detail?: string | null }
        Returns: void
      }
      accept_team_invitation: {
        Args: { p_token: string }
        Returns: AcceptInvitationRow[]
      }
      change_team_member_role: {
        Args: {
          p_organization_id: string
          p_user_id: string
          p_role: OrgRole
          p_permission_overrides?: Record<string, boolean> | null
        }
        Returns: void
      }
      remove_team_member: {
        Args: { p_organization_id: string; p_user_id: string }
        Returns: void
      }
      leave_organization: {
        Args: { p_organization_id: string }
        Returns: void
      }
      transfer_organization_ownership: {
        Args: { p_organization_id: string; p_user_id: string; p_outgoing_role?: OrgRole }
        Returns: void
      }
      report_business_summary: {
        Args: { p_organization_id: string; p_from: string; p_to: string }
        Returns: ReportBusinessSummaryRow[]
      }
      report_position_summary: {
        Args: { p_organization_id: string }
        Returns: ReportPositionSummaryRow[]
      }
      report_financial_series: {
        Args: {
          p_organization_id: string
          p_from: string
          p_to: string
          p_granularity: string
          p_currency: string
        }
        Returns: ReportSeriesRow[]
      }
      report_fleet_performance: {
        Args: { p_organization_id: string; p_from: string; p_to: string }
        Returns: ReportFleetRow[]
      }
      report_utilisation_series: {
        Args: {
          p_organization_id: string
          p_from: string
          p_to: string
          p_granularity: string
        }
        Returns: ReportUtilisationRow[]
      }
      report_expense_breakdown: {
        Args: {
          p_organization_id: string
          p_from: string
          p_to: string
          p_dimension: ReportExpenseDimension
        }
        Returns: ReportExpenseRow[]
      }
      report_rental_operations: {
        Args: { p_organization_id: string; p_from: string; p_to: string }
        Returns: ReportRentalOperationsRow[]
      }
      report_rental_values: {
        Args: { p_organization_id: string; p_from: string; p_to: string }
        Returns: ReportRentalValueRow[]
      }
      report_customer_cohorts: {
        Args: { p_organization_id: string; p_from: string; p_to: string }
        Returns: ReportCustomerCohortRow[]
      }
      report_customer_balances: {
        Args: {
          p_organization_id: string
          p_currency?: string | null
          p_limit?: number
          p_offset?: number
        }
        Returns: ReportCustomerBalanceRow[]
      }
      report_customer_revenue: {
        Args: { p_organization_id: string; p_from: string; p_to: string; p_limit?: number }
        Returns: ReportCustomerRevenueRow[]
      }
      report_financing_position: {
        Args: { p_organization_id: string }
        Returns: ReportFinancingRow[]
      }
      report_gps_coverage: {
        Args: { p_organization_id: string }
        Returns: ReportGpsCoverageRow[]
      }
      report_compliance_summary: {
        Args: { p_organization_id: string; p_lead_days?: number | null }
        Returns: ReportComplianceRow[]
      }
      rental_is_overdue: {
        Args: { p_status: RentalStatus; p_ends_at: string; p_returned_at: string | null }
        Returns: boolean
      }
      rental_reschedule: {
        Args: {
          p_rental_id: string
          p_starts_at: string
          p_ends_at: string
          p_vehicle_id?: string | null
          p_amend_contract?: boolean
        }
        Returns: RentalRow
      }
      rental_update_agreement: {
        Args: {
          p_rental_id: string
          p_customer_id: string
          p_starts_at: string
          p_ends_at: string
          p_daily_rate_minor: number
          p_monthly_rate_minor?: number | null
        }
        Returns: RentalRow
      }
      rental_usage: {
        Args: { p_rental_id: string }
        Returns: RentalUsageRow[]
      }
      rental_delete_impact: {
        Args: { p_rental_id: string }
        Returns: RentalDeleteImpactRow[]
      }
      rental_delete_record: {
        Args: { p_rental_id: string }
        Returns: undefined
      }
      rental_confirm: {
        Args: { p_rental_id: string }
        Returns: RentalRow
      }
      rental_check_out: {
        Args: {
          p_rental_id: string
          p_odometer: number
          p_fuel_percent?: number | null
          p_notes?: string | null
          p_picked_up_at?: string | null
        }
        Returns: RentalRow
      }
      rental_check_in: {
        Args: {
          p_rental_id: string
          p_odometer: number
          p_fuel_percent?: number | null
          p_notes?: string | null
          p_returned_at?: string | null
        }
        Returns: RentalRow
      }
      rental_complete: {
        Args: { p_rental_id: string }
        Returns: RentalRow
      }
      rental_reopen: {
        Args: { p_rental_id: string }
        Returns: RentalRow
      }
      rental_cancel: {
        Args: { p_rental_id: string; p_reason?: string | null }
        Returns: RentalRow
      }
      rental_extend: {
        Args: {
          p_rental_id: string
          p_new_ends_at: string
          p_charge_minor?: number
          p_charge_description?: string | null
          p_additional_days?: number | null
          p_kms_allowed?: number | null
        }
        Returns: RentalRow
      }
      rental_substitute_vehicle: {
        Args: { p_rental_id: string; p_vehicle_id: string }
        Returns: RentalRow
      }
      rental_swap_vehicle: {
        Args: {
          p_rental_id: string
          p_replacement_vehicle_id: string
          p_old_odometer_in: number
          p_new_odometer_out: number
          p_old_fuel_in?: number | null
          p_new_fuel_out?: number | null
          p_reason?: string
          p_notes?: string | null
          p_swapped_at?: string | null
          p_mark_old_maintenance?: boolean
        }
        Returns: RentalRow
      }
      rental_record_payment: {
        Args: {
          p_rental_id: string
          p_amount_minor: number
          p_direction: PaymentDirection
          p_purpose: PaymentPurpose
          p_method?: PaymentMethod
          p_paid_at?: string | null
          p_reference?: string | null
          p_notes?: string | null
        }
        Returns: PaymentRow
      }
      rental_void_payment: {
        Args: { p_payment_id: string; p_reason?: string | null }
        Returns: PaymentRow
      }
      rental_retain_deposit: {
        Args: {
          p_rental_id: string
          p_amount_minor: number
          p_notes?: string | null
          p_occurred_at?: string | null
        }
        Returns: PaymentRow
      }
      rental_create: {
        Args: {
          p_organization_id: string
          p_vehicle_id: string
          p_customer_id: string
          p_primary_driver_id: string
          p_additional_driver_ids: string[]
          p_starts_at: string
          p_ends_at: string
          p_pickup_location: string | null
          p_return_location: string | null
          p_currency: string
          p_daily_rate_minor: number
          p_billable_days: number
          p_deposit_minor: number
          p_tax_rate_bps: number
          p_tax_label: string | null
          p_notes: string | null
          p_lines: unknown
          p_confirm?: boolean
          p_assigned_driver_id?: string | null
          p_assigned_driver_daily_minor?: number
          p_rate_plan?: RentalRatePlan
          p_kms_allowed?: number | null
          p_excess_km_rate_minor?: number
          p_return_grace_minutes?: number | null
          p_monthly_rate_minor?: number | null
        }
        Returns: RentalRow
      }
      report_tax_summary: {
        Args: { p_organization_id: string; p_from: string; p_to: string }
        Returns: ReportTaxSummaryRow[]
      }
      organization_overview_tax_summary: {
        Args: { p_organization_id: string; p_from: string; p_to: string }
        Returns: OverviewTaxSummaryRow[]
      }
      expense_change_events_with_actor: {
        Args: { p_expense_id: string }
        Returns: Array<ExpenseChangeEventRow & { changed_by_name: string | null }>
      }
      rental_issue_contract: {
        Args: { p_rental_id: string; p_reason?: string | null }
        Returns: RentalContractRow
      }
      rental_delete_contract: {
        Args: { p_contract_id: string }
        Returns: undefined
      }
      create_contract_signing_link: {
        Args: { p_contract_id: string }
        Returns: Array<{ link_id: string; token: string; expires_at: string }>
      }
      vehicles_available_between: {
        Args: {
          p_organization_id: string
          p_from: string
          p_to: string
          p_exclude_rental_id?: string | null
        }
        Returns: string[]
      }
      platform_get_agency_feature_overrides: {
        Args: { p_organization_id: string }
        Returns: Record<string, boolean | number | null>
      }
      platform_set_agency_feature_overrides: {
        Args: { p_organization_id: string; p_overrides: Record<string, boolean | number | null> }
        Returns: Record<string, boolean | number | null>
      }
      platform_get_agency_contract_template: {
        Args: { p_organization_id: string }
        Returns: AgreementTemplateId
      }
      platform_set_agency_contract_template: {
        Args: { p_organization_id: string; p_template: AgreementTemplateId }
        Returns: AgreementTemplateId
      }
      platform_wipe_agency_data: {
        Args: { p_organization_id: string }
        Returns: PlatformAgencyWipeSummary
      }
      rental_set_commission: {
        Args: {
          p_rental_id: string
          p_mode: CommissionMode | null
          p_rate_minor: number
          p_amount_minor: number
          p_payee_name?: string | null
          p_vendor_id?: string | null
          p_driver_id?: string | null
        }
        Returns: RentalRow
      }
      quotation_update_settings: {
        Args: {
          p_organization_id: string
          p_prefix: string
          p_next_number: number
          p_terms?: string | null
        }
        Returns: OrganizationSettingsRow
      }
    }
    Enums: {
      org_role: OrgRole
      member_status: MemberStatus
      vehicle_status: VehicleStatus
      fuel_type: FuelType
      transmission_type: TransmissionType
      customer_type: CustomerType
      identity_document_type: IdentityDocumentType
      customer_document_type: CustomerDocumentType
      rental_status: RentalStatus
      rental_payment_status: RentalPaymentStatus
      rental_driver_role: RentalDriverRole
      payment_direction: PaymentDirection
      payment_purpose: PaymentPurpose
      payment_method: PaymentMethod
      rental_charge_kind: RentalChargeKind
      rental_rate_plan: RentalRatePlan
      rental_condition_phase: RentalConditionPhase
      contract_status: ContractStatus
      expense_category: ExpenseCategory
      expense_allocation: ExpenseAllocation
      expense_status: ExpenseStatus
      expense_source: ExpenseSource
      expense_document_kind: ExpenseDocumentKind
      expense_change_kind: ExpenseChangeKind
      vehicle_document_type: VehicleDocumentType
      vehicle_acquisition_method: VehicleAcquisitionMethod
      lender_kind: LenderKind
      financing_agreement_type: FinancingAgreementType
      financing_agreement_status: FinancingAgreementStatus
      financing_mode: FinancingMode
      financing_frequency: FinancingFrequency
      financing_payment_purpose: FinancingPaymentPurpose
      financing_payment_status: FinancingPaymentStatus
      financing_document_kind: FinancingDocumentKind
      financing_change_kind: FinancingChangeKind
      gps_provider: GpsProvider
      gps_connection_status: GpsConnectionStatus
      gps_unit_availability: GpsUnitAvailability
      gps_movement_state: GpsMovementState
      gps_assignment_role: GpsAssignmentRole
      gps_sync_outcome: GpsSyncOutcome
      notification_category: NotificationCategory
      notification_severity: NotificationSeverity
      vehicle_movement_type: VehicleMovementType
      vehicle_movement_status: VehicleMovementStatus
    }
    CompositeTypes: Record<never, never>
  }
}

export type Tables<T extends keyof Database['public']['Tables']> =
  Database['public']['Tables'][T]['Row']
export type TablesInsert<T extends keyof Database['public']['Tables']> =
  Database['public']['Tables'][T]['Insert']
export type TablesUpdate<T extends keyof Database['public']['Tables']> =
  Database['public']['Tables'][T]['Update']

export type Organization = Tables<'organizations'>
export type OrganizationMember = Tables<'organization_members'>
export type OrganizationSettings = Tables<'organization_settings'>
export type Profile = Tables<'profiles'>
export type Vehicle = Tables<'vehicles'>
export type Customer = Tables<'customers'>
export type Rental = Tables<'rentals'>
export type Payment = Tables<'payments'>
export type Expense = Tables<'expenses'>
export type FinancingAgreement = Tables<'financing_agreements'>
export type Lender = Tables<'lenders'>
export type FinancingInstallment = Tables<'financing_installments'>
export type FinancingPayment = Tables<'financing_payments'>
export type FinancingDocument = Tables<'financing_documents'>
export type FinancingChangeEvent = Tables<'financing_change_events'>
export type FinancingAgreementOverview =
  Database['public']['Views']['financing_agreement_overview']['Row']
export type FinancingInstallmentStatus =
  Database['public']['Views']['financing_installment_status']['Row']
export type GpsProviderConnection = Tables<'gps_provider_connections'>
export type GpsUnit = Tables<'gps_units'>
export type GpsUnitAssignment = Tables<'gps_unit_assignments'>
export type GpsPosition = Tables<'gps_positions'>
export type GpsSyncRun = Tables<'gps_sync_runs'>
export type GpsFleetEntry = Database['public']['Views']['gps_fleet']['Row']
export type GpsUnitInventory = Database['public']['Views']['gps_unit_inventory']['Row']
export type VehicleDocument = Tables<'vehicle_documents'>
export type VehicleImage = Tables<'vehicle_images'>
export type VehicleFleetEntry = Database['public']['Views']['vehicle_fleet']['Row']
export type CustomerDocument = Tables<'customer_documents'>
export type CustomerDirectoryEntry = Database['public']['Views']['customer_directory']['Row']
export type RentalLineItem = Tables<'rental_line_items'>
export type RentalContract = Tables<'rental_contracts'>
export type RentalConditionPhoto = Tables<'rental_condition_photos'>
export type RentalDriver = Tables<'rental_drivers'>
export type RentalVehicleAssignment = Tables<'rental_vehicle_assignments'>
export type RentalBoardEntry = Database['public']['Views']['rental_board']['Row']
export type RentalScheduleEntry = Database['public']['Views']['rental_schedule']['Row']
export type ExpenseCategoryRecord = Tables<'expense_categories'>
export type ExpenseVendor = Tables<'expense_vendors'>
export type ExpenseAttachment = Tables<'expense_attachments'>
export type ExpenseChangeEvent = Tables<'expense_change_events'>
export type ExpenseLedgerEntry = Database['public']['Views']['expense_ledger']['Row']
export type RentalConflict = RentalConflictRow
export type Driver = Tables<'drivers'>
export type ApBill = Tables<'ap_bills'>
export type ApBillPayment = Tables<'ap_bill_payments'>
export type MaintenanceServiceComponent = Tables<'maintenance_service_components'>
export type MaintenanceRecord = Tables<'maintenance_records'>
export type TollAndFine = Tables<'tolls_and_fines'>
export type ReportTaxSummaryRow = {
  currency: string
  is_default_currency: boolean
  gross_collected_minor: number
  output_tax_minor: number
  net_revenue_minor: number
  input_tax_minor: number
  net_tax_payable_minor: number
}
export type OverviewTaxSummaryRow = {
  currency: string
  gross_collected_minor: number
  output_tax_minor: number
  net_revenue_minor: number
}
export type InvoiceRecord = Tables<'invoices'>
export type VehicleMovement = Tables<'vehicle_movements'>
export type OrganizationFeatureOverride = Tables<'organization_feature_overrides'>
export type Quotation = Tables<'quotations'>
