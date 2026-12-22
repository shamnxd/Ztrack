/**
 * Public customer contract signing boundary.
 *
 * Customers receive a single-use link over WhatsApp or email to review their
 * issued rental agreement and sign it on their mobile phone without creating an
 * account. JWT verification is disabled at the gateway; authorization rests
 * strictly on a 256-bit CSPRNG token stored as a SHA-256 digest in
 * `public.rental_contract_signing_links`.
 *
 * Nothing here logs raw tokens, links, or signature payloads.
 */

import { createClient } from 'jsr:@supabase/supabase-js@2'

import { corsHeaders, serveWithCors } from '../_shared/cors.ts'

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders({ 'Referrer-Policy': 'no-referrer' }),
      'Content-Type': 'application/json',
    },
  })
}

function failure(category: string, message: string, status = 400): Response {
  return json({ ok: false, error: { category, message } }, status)
}

const rateHits = new Map<string, { count: number; resetAt: number }>()
const WINDOW_MS = 60_000
const MAX_HITS_PER_WINDOW = 40
const MAX_KEYS = 5_000

function callerKey(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for') ?? ''
  const parts = forwarded
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
  return parts.at(-1) ?? request.headers.get('cf-connecting-ip') ?? 'unknown'
}

function rateAllowed(key: string, now: number): boolean {
  if (rateHits.size >= MAX_KEYS) {
    for (const [k, v] of rateHits) {
      if (v.resetAt <= now) rateHits.delete(k)
    }
    if (rateHits.size >= MAX_KEYS) {
      const oldestKey = rateHits.keys().next().value
      if (oldestKey !== undefined) rateHits.delete(oldestKey)
    }
  }

  const existing = rateHits.get(key)
  if (!existing || existing.resetAt <= now) {
    rateHits.set(key, { count: 1, resetAt: now + WINDOW_MS })
    return true
  }
  if (existing.count >= MAX_HITS_PER_WINDOW) return false
  existing.count += 1
  return true
}

async function tokenDigestHex(token: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return (
    '\\x' +
    Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
  )
}

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

function decodeSignaturePng(dataUrl: string): Uint8Array | null {
  const prefix = 'data:image/png;base64,'
  if (!dataUrl.startsWith(prefix)) return null
  const base64 = dataUrl.slice(prefix.length).trim()
  if (!base64 || base64.length > 2_100_000) return null

  let binary: string
  try {
    binary = atob(base64)
  } catch {
    return null
  }

  if (binary.length < 100 || binary.length > 1_500_000) return null
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }

  for (let i = 0; i < PNG_MAGIC.length; i++) {
    if (bytes[i] !== PNG_MAGIC[i]) return null
  }

  return bytes
}

interface LinkWithContract {
  id: string
  organization_id: string
  rental_id: string
  contract_id: string
  expires_at: string
  used_at: string | null
  revoked_at: string | null
}

interface ContractRow {
  id: string
  organization_id: string
  rental_id: string
  contract_number: string
  version: number
  status: 'issued' | 'signed' | 'superseded' | 'voided'
  signed_at: string | null
  renter_signature_name: string | null
  snapshot: Record<string, unknown>
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

Deno.serve(
  serveWithCors(async (request) => {
    if (request.method !== 'POST') {
    return failure('method_not_allowed', 'Only POST requests are supported.', 405)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceKey) {
    return failure('not_configured', 'Contract signing is unavailable right now.', 500)
  }

  let body: Record<string, unknown>
  try {
    const parsed: unknown = await request.json()
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return failure('malformed_request', 'Request body must be a JSON object.')
    }
    body = parsed as Record<string, unknown>
  } catch {
    return failure('malformed_request', 'Invalid JSON request body.')
  }

  const action = body.action
  if (action !== 'preview' && action !== 'submit') {
    return failure('malformed_request', 'Unsupported action.')
  }

  const token = typeof body.token === 'string' ? body.token.trim() : ''
  if (token.length < 20 || token.length > 200) {
    return failure('not_found', 'That contract signing link is not valid.', 404)
  }

  if (!rateAllowed(`${action}:${callerKey(request)}`, Date.now())) {
    return failure('rate_limited', 'Too many requests. Wait a moment and try again.', 429)
  }

  const asService = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const digest = await tokenDigestHex(token)
  const { data: linkData, error: linkErr } = await asService
    .from('rental_contract_signing_links')
    .select('id, organization_id, rental_id, contract_id, expires_at, used_at, revoked_at')
    .eq('token_digest', digest)
    .maybeSingle()

  if (linkErr) {
    console.error('contract-signing link lookup failed', linkErr.code ?? linkErr.message)
    return failure('unexpected', 'Contract signing is temporarily unavailable. Please try again.', 500)
  }
  if (!linkData) {
    return failure('not_found', 'That contract signing link is not valid.', 404)
  }

  const link = linkData as LinkWithContract

  const { data: contractData, error: contractErr } = await asService
    .from('rental_contracts')
    .select(
      'id, organization_id, rental_id, contract_number, version, status, signed_at, renter_signature_name, snapshot',
    )
    .eq('id', link.contract_id)
    .maybeSingle()

  if (contractErr) {
    console.error(
      'contract-signing contract lookup failed',
      contractErr.code ?? contractErr.message,
    )
    return failure('unexpected', 'Contract signing is temporarily unavailable. Please try again.', 500)
  }
  if (!contractData) {
    return failure('not_found', 'That contract signing link is not valid.', 404)
  }

  const contract = contractData as ContractRow
  const snapshot = asRecord(contract.snapshot)
  const snapAgency = asRecord(snapshot.agency)
  const snapVehicle = asRecord(snapshot.vehicle)
  const snapRenter = asRecord(snapshot.renter)
  const snapRental = asRecord(snapshot.rental)
  const snapPricing = asRecord(snapshot.pricing)
  const snapHandover = asRecord(snapshot.handover)
  const snapTerms = asRecord(snapshot.terms)

  const agencyName = asString(snapAgency.legal_name) ?? asString(snapAgency.name) ?? 'Rental Agency'
  const agencyNameAr = asString(snapAgency.name_ar)

  if (contract.status === 'signed' || link.used_at) {
    if (action === 'submit') {
      return failure('conflict', 'This agreement has already been signed.', 409)
    }
    return json({
      ok: true,
      state: 'already_signed',
      summary: {
        contractNumber: contract.contract_number,
        version: contract.version,
        agencyName,
        agencyNameAr,
        signedAt: contract.signed_at ?? link.used_at,
        signerName: contract.renter_signature_name,
      },
    })
  }

  if (link.revoked_at || contract.status === 'superseded' || contract.status === 'voided') {
    if (action === 'submit') {
      return failure('rejected', 'This signing link is no longer active.', 403)
    }
    return json({
      ok: true,
      state: 'revoked',
      summary: {
        contractNumber: contract.contract_number,
        version: contract.version,
        agencyName,
        agencyNameAr,
      },
    })
  }

  if (new Date(link.expires_at).getTime() <= Date.now()) {
    if (action === 'submit') {
      return failure('rejected', 'This signing link has expired. Ask the agency for a new link.', 403)
    }
    return json({
      ok: true,
      state: 'expired',
      summary: {
        contractNumber: contract.contract_number,
        version: contract.version,
        agencyName,
        agencyNameAr,
        expiresAt: link.expires_at,
      },
    })
  }

  if (action === 'preview') {
    const logoPath = asString(snapAgency.logo_path)
    let logoUrl: string | null = null
    if (logoPath) {
      const signed = await asService.storage.from('organization-logos').createSignedUrl(logoPath, 600)
      if (!signed.error && signed.data?.signedUrl) {
        logoUrl = signed.data.signedUrl
      }
    }

    const lineItemsRaw = Array.isArray(snapPricing.line_items) ? snapPricing.line_items : []
    const lineItems = lineItemsRaw.map((entry) => {
      const item = asRecord(entry)
      return {
        description: asString(item.description) ?? 'Rental charge',
        quantity: asNumber(item.quantity) ?? 1,
        amountMinor: asNumber(item.amount_minor) ?? 0,
      }
    })

    const assignmentsRaw = Array.isArray(snapshot.vehicle_assignments)
      ? snapshot.vehicle_assignments.map((entry) => asRecord(entry))
      : []
    const activeVehicleId = asString(snapVehicle.id)
    const activeAssignment =
      assignmentsRaw.length > 0
        ? ([...assignmentsRaw]
            .reverse()
            .find((leg) => activeVehicleId !== null && asString(leg.vehicle_id) === activeVehicleId) ??
          assignmentsRaw[assignmentsRaw.length - 1] ??
          null)
        : null
    const effectiveOdometerOut =
      (activeAssignment ? asNumber(activeAssignment.odometer_out) : null) ??
      asNumber(snapHandover.pickup_odometer)
    const effectiveFuelOut =
      (activeAssignment ? asNumber(activeAssignment.fuel_out) : null) ??
      asNumber(snapHandover.pickup_fuel_percent)

    return json({
      ok: true,
      state: 'pending',
      agreement: {
        contractNumber: contract.contract_number,
        version: contract.version,
        expiresAt: link.expires_at,
        bilingualArabicEnabled:
          (asString(snapAgency.agreement_template) ??
            (snapAgency.bilingual_agreement_enabled ? 'bilingual_om' : 'standard')) ===
          'bilingual_om',
        locale: asString(snapAgency.locale) ?? 'en',
        timeZone: asString(snapAgency.time_zone) ?? 'UTC',
        agency: {
          name: asString(snapAgency.name) ?? agencyName,
          legalName: asString(snapAgency.legal_name),
          nameAr: agencyNameAr,
          commercialRegistrationNo: asString(snapAgency.commercial_registration_no),
          phone: asString(snapAgency.phone),
          email: asString(snapAgency.email),
          addressLine: [
            asString(snapAgency.address_line1),
            asString(snapAgency.city),
            asString(snapAgency.country_code),
          ]
            .filter(Boolean)
            .join(', ') || null,
          addressAr: asString(snapAgency.address_ar),
          logoUrl,
        },
        renter: {
          displayName: asString(snapRenter.display_name) ?? 'Customer',
          nameAr: asString(snapRenter.name_ar),
        },
        vehicle: {
          make: asString(snapVehicle.make) ?? '',
          model: asString(snapVehicle.model) ?? '',
          modelAr: asString(snapVehicle.model_ar),
          plate: asString(snapVehicle.registration_plate) ?? '',
          color: asString(snapVehicle.color),
          colorAr: asString(snapVehicle.color_ar),
          odometerOut: effectiveOdometerOut,
          fuelOutPercent: effectiveFuelOut,
          vehicleCheckReport:
            snapHandover.vehicle_check_report && typeof snapHandover.vehicle_check_report === 'object'
              ? snapHandover.vehicle_check_report
              : null,
        },
        rental: {
          startsAt: asString(snapRental.starts_at),
          endsAt: asString(snapRental.ends_at),
          pickupLocation: asString(snapRental.pickup_location),
          returnLocation: asString(snapRental.return_location),
          allowedKmTotal: asNumber(snapRental.allowed_km_total),
          notes: asString(snapRental.notes),
        },
        pricing: {
          currency: asString(snapPricing.currency) ?? 'USD',
          subtotalMinor: asNumber(snapPricing.subtotal_minor) ?? 0,
          discountMinor: asNumber(snapPricing.discount_minor) ?? 0,
          taxMinor: asNumber(snapPricing.tax_minor) ?? 0,
          totalMinor: asNumber(snapPricing.total_minor) ?? 0,
          depositMinor: asNumber(snapPricing.deposit_minor) ?? 0,
          amountPaidMinor: asNumber(snapPricing.amount_paid_minor) ?? 0,
          balanceDueMinor: asNumber(snapPricing.balance_due_minor) ?? 0,
          lineItems,
        },
        terms: {
          fuelPolicy: asString(snapTerms.fuel_policy),
          mileagePolicy: asString(snapTerms.mileage_policy),
          lateReturnPolicy: asString(snapTerms.late_return_policy),
          damagePolicy: asString(snapTerms.damage_policy),
          depositPolicy: asString(snapTerms.deposit_policy),
          contractTerms: asString(snapTerms.contract_terms),
          contractTermsAr: asString(snapTerms.contract_terms_ar),
          accidentExcessMinor: asNumber(snapTerms.accident_excess_minor),
          footer: asString(snapTerms.footer),
        },
      },
    })
  }

  // action === 'submit'
  const signerName = typeof body.signerName === 'string' ? body.signerName.trim().slice(0, 160) : ''
  if (signerName.length < 2) {
    return failure('malformed_request', 'Enter your full name to sign the agreement.')
  }

  if (body.acceptedTerms !== true) {
    return failure('malformed_request', 'Please confirm that you accept the rental agreement terms.')
  }

  const signatureDataUrl = typeof body.signatureDataUrl === 'string' ? body.signatureDataUrl : ''
  const pngBytes = decodeSignaturePng(signatureDataUrl)
  if (!pngBytes) {
    return failure('malformed_request', 'Draw your signature before submitting.')
  }

  const storagePath = `${contract.organization_id}/${contract.rental_id}/renter-signature-${crypto.randomUUID()}.png`
  const uploadRes = await asService.storage
    .from('rental-documents')
    .upload(storagePath, pngBytes, {
      contentType: 'image/png',
      cacheControl: '0',
      upsert: false,
    })

  if (uploadRes.error) {
    return failure('unexpected', 'Could not save your signature right now. Please try again.', 500)
  }

  const signedAt = new Date().toISOString()
  const { data: updatedContract, error: updateContractErr } = await asService
    .from('rental_contracts')
    .update({
      status: 'signed',
      signed_at: signedAt,
      renter_signature_name: signerName,
      renter_signature_path: storagePath,
      pdf_path: null,
      pdf_generated_at: null,
      pdf_byte_size: null,
      pdf_sha256: null,
    })
    .eq('id', contract.id)
    .eq('status', 'issued')
    .select('id')
    .maybeSingle()

  if (updateContractErr || !updatedContract) {
    await asService.storage.from('rental-documents').remove([storagePath])
    return failure('conflict', 'This agreement could not be signed or was already updated.', 409)
  }

  await asService
    .from('rental_contract_signing_links')
    .update({ used_at: signedAt })
    .eq('id', link.id)

  await asService
    .from('rental_contract_signing_links')
    .update({ revoked_at: signedAt })
    .eq('contract_id', contract.id)
    .neq('id', link.id)
    .is('used_at', null)
    .is('revoked_at', null)

  const renterId = asString(snapRenter.id)
  if (renterId) {
    await asService
      .from('customers')
      .update({ signature_path: storagePath })
      .eq('id', renterId)
      .eq('organization_id', contract.organization_id)
  }

    return json({
      ok: true,
      signedAt,
      contractNumber: contract.contract_number,
      signerName,
    })
  }),
)
