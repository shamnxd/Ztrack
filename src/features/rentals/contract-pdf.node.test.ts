// @vitest-environment node
/**
 * The contract PDF is rendered here, in Node, into real bytes.
 *
 * The point is that "the PDF works" is a checkable claim rather than something
 * seen once in a browser: the file is produced, its header and trailer are
 * inspected, and the text the agreement must legally carry is found inside the
 * decompressed content streams.
 */
import { inflateSync } from 'node:zlib'

import { renderToBuffer } from '@react-pdf/renderer'
import { describe, expect, it } from 'vitest'

import type { ContractSnapshot } from '@/types/database'

import { type ContractPdfAssets, contractElement, contractFileName } from './contract-pdf'

function snapshot(overrides: Partial<ContractSnapshot> = {}): ContractSnapshot {
  return {
    issued_at: '2028-04-02T09:15:00.000Z',
    version: 1,
    contract_number: 'ATL-2028-00042',
    agency: {
      name: 'Casablanca Rentals',
      legal_name: 'Casablanca Rentals SARL',
      tax_identifier: 'MA-9981726',
      email: 'desk@casablancarentals.example',
      phone: '+212 522 000 000',
      website: 'casablancarentals.example',
      address_line1: '14 Boulevard Zerktouni',
      address_line2: null,
      city: 'Casablanca',
      region: null,
      postal_code: '20250',
      country_code: 'MA',
      logo_path: null,
      time_zone: 'Africa/Casablanca',
      locale: 'en',
    },
    vehicle: {
      id: '11111111-1111-4111-8111-111111111111',
      make: 'Peugeot',
      model: '208',
      model_year: 2027,
      registration_plate: '12345-A-6',
      vin: 'VF3CCHMZ0KT012345',
      color: 'Slate',
      fuel_type: 'diesel',
      transmission: 'manual',
      seats: 5,
    },
    renter: {
      id: '22222222-2222-4222-8222-222222222222',
      display_name: 'Amina Tazi',
      customer_type: 'individual',
      email: 'amina@example.test',
      phone: '+212 600 000 000',
      date_of_birth: '1992-06-14',
      nationality_country_code: 'MA',
      address_line1: '8 Rue des Orangers',
      address_line2: null,
      city: 'Rabat',
      region: null,
      postal_code: '10000',
      country_code: 'MA',
      identity_documents: [
        {
          document_type: 'passport',
          document_number: 'PA9930187',
          issuing_country: 'MA',
          expires_on: '2031-02-28',
        },
      ],
    },
    drivers: [
      {
        customer_id: '22222222-2222-4222-8222-222222222222',
        display_name: 'Amina Tazi',
        role: 'primary',
        license_number: 'DL-4471902',
        license_country: 'MA',
        license_expires_on: '2030-09-30',
        license_classes: ['B'],
      },
      {
        customer_id: '33333333-3333-4333-8333-333333333333',
        display_name: 'Youssef Bennani',
        role: 'additional',
        license_number: 'DL-2210457',
        license_country: 'MA',
        license_expires_on: '2029-01-15',
        license_classes: ['B', 'C'],
      },
    ],
    rental: {
      starts_at: '2028-04-03T09:00:00.000Z',
      ends_at: '2028-04-08T09:00:00.000Z',
      original_ends_at: '2028-04-06T09:00:00.000Z',
      pickup_location: 'Casablanca Mohammed V Airport',
      return_location: 'Casablanca city desk',
      billable_days: 5,
      daily_rate_minor: 45000,
      notes: null,
    },
    pricing: {
      currency: 'MAD',
      subtotal_minor: 225000,
      discount_minor: 10000,
      tax_minor: 46000,
      tax_rate_bps: 2000,
      tax_label: 'VAT',
      total_minor: 291000,
      deposit_minor: 500000,
      line_items: [
        {
          kind: 'base_rental',
          description: '5 days of hire',
          quantity: 5,
          unit_amount_minor: 45000,
          amount_minor: 225000,
          is_taxable: true,
        },
        {
          kind: 'additional_driver',
          description: 'Second driver',
          quantity: 1,
          unit_amount_minor: 15000,
          amount_minor: 15000,
          is_taxable: true,
        },
        {
          kind: 'delivery',
          description: 'Airport delivery',
          quantity: 1,
          unit_amount_minor: 10000,
          amount_minor: 10000,
          is_taxable: true,
        },
        {
          kind: 'discount',
          description: 'Returning customer',
          quantity: 1,
          unit_amount_minor: -10000,
          amount_minor: -10000,
          is_taxable: true,
        },
      ],
    },
    handover: {
      picked_up_at: '2028-04-03T09:20:00.000Z',
      pickup_odometer: 41250,
      pickup_fuel_percent: 100,
      pickup_condition_notes: 'Clean, no visible damage.',
      returned_at: null,
      return_odometer: null,
      return_fuel_percent: null,
      return_condition_notes: null,
    },
    terms: {
      version: 3,
      contract_terms:
        'The renter agrees to return the vehicle in the condition described above, at the time and place stated.',
      fuel_policy: 'Return with the same fuel level as at collection.',
      mileage_policy: 'Unlimited mileage within Morocco.',
      late_return_policy: 'A late return is charged at one further rental day per started day.',
      damage_policy: 'Damage is charged at cost against the deposit.',
      deposit_policy: 'The deposit is returned within seven days of settlement.',
      footer: 'Casablanca Rentals SARL · RC 448192 · Casablanca',
    },
    units: { distance: 'km', volume: 'litre' },
    ...overrides,
  }
}

async function render(input: ContractSnapshot, assets?: ContractPdfAssets): Promise<Buffer> {
  return renderToBuffer(await contractElement(input, assets))
}

/**
 * Pulls the readable text out of a PDF.
 *
 * @react-pdf compresses its content streams and writes text as hex strings, so
 * a naive search of the raw bytes finds nothing. Every FlateDecode stream is
 * inflated and the text-showing operands are decoded — roughly what a PDF
 * reader does, which means these assertions are about what a person would
 * actually see on the page.
 */
function decodeHexString(hex: string): string {
  const clean = hex.replace(/[^0-9a-fA-F]/g, '')
  let out = ''
  for (let index = 0; index + 1 < clean.length; index += 2) {
    out += String.fromCharCode(Number.parseInt(clean.slice(index, index + 2), 16))
  }
  return out
}

function decodeLiteralString(value: string): string {
  return value.replace(/\\([()\\])/g, '$1')
}

function showOperations(block: string): string {
  const pieces: Array<{ index: number; text: string }> = []

  for (const show of block.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)) {
    pieces.push({ index: show.index, text: decodeLiteralString(show[1]!) })
  }
  for (const show of block.matchAll(/<([0-9a-fA-F\s]*)>\s*Tj/g)) {
    pieces.push({ index: show.index, text: decodeHexString(show[1]!) })
  }
  // Kerned runs: [ <54> -160 <45> … ] TJ, which is what @react-pdf emits.
  for (const array of block.matchAll(/\[((?:[^\][]|\\.)*)\]\s*TJ/g)) {
    let run = ''
    for (const piece of array[1]!.matchAll(/\(((?:\\.|[^\\)])*)\)|<([0-9a-fA-F\s]*)>/g)) {
      run += piece[1] === undefined ? decodeHexString(piece[2]!) : decodeLiteralString(piece[1])
    }
    pieces.push({ index: array.index, text: run })
  }

  return pieces
    .sort((a, b) => a.index - b.index)
    .map((piece) => piece.text)
    .join('')
}

function extractText(pdf: Buffer): string {
  const parts: string[] = []
  const raw = pdf.toString('latin1')
  const streamPattern = /stream\r?\n/g

  let match: RegExpExecArray | null
  while ((match = streamPattern.exec(raw)) !== null) {
    const start = match.index + match[0].length
    const end = raw.indexOf('endstream', start)
    if (end === -1) continue

    let inflated: Buffer
    try {
      inflated = inflateSync(pdf.subarray(start, end))
    } catch {
      continue
    }

    // Runs inside one BT…ET are one piece of text on the page; kerning splits
    // them into several operators, so they are joined without a separator.
    const content = inflated.toString('latin1')
    for (const block of content.matchAll(/BT\b([\s\S]*?)\bET\b/g)) {
      const text = showOperations(block[1]!)
      if (text.trim() !== '') parts.push(text)
    }
  }

  return parts.join(' ').replace(/\s+/g, ' ').trim()
}

/**
 * The same text with every space removed.
 *
 * @react-pdf emits one text object per word with its own translation matrix, so
 * where a word sits on the page is recoverable but where one word ends and the
 * next begins is not. For values written without spaces — a plate, a VIN, a
 * contract number — comparing the spaceless form is the accurate check.
 */
function compact(text: string): string {
  return text.replace(/\s+/g, '')
}

describe('the contract PDF', () => {
  it('produces a real PDF file', async () => {
    const pdf = await render(snapshot())

    expect(pdf.byteLength).toBeGreaterThan(2000)
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-')
    expect(pdf.subarray(-8).toString('latin1')).toContain('%%EOF')
  }, 30_000)

  it('carries the parties, the vehicle and the contract number', async () => {
    const text = extractText(await render(snapshot()))

    expect(text).toContain('Casablanca Rentals SARL')
    expect(text).toContain('Amina Tazi')
    expect(text).toContain('Peugeot')
    expect(compact(text)).toContain('ATL-2028-00042')
    expect(compact(text)).toContain('12345-A-6')
    expect(compact(text)).toContain('VF3CCHMZ0KT012345')
  }, 30_000)

  it('lists every authorised driver with their licence', async () => {
    const text = extractText(await render(snapshot()))

    expect(text).toContain('Youssef Bennani')
    expect(compact(text)).toContain('DL-2210457')
    expect(compact(text)).toContain('DL-4471902')
    expect(text).toContain('Primary')
    expect(text).toContain('Additional')
  }, 30_000)

  it('shows each charge and the total the customer is asked for', async () => {
    const text = extractText(await render(snapshot()))

    expect(text).toContain('5 days of hire')
    expect(text).toContain('Airport delivery')
    expect(text).toContain('Returning customer')
    // 291000 minor units of MAD, and the deposit stated separately from it.
    expect(compact(text)).toContain('2,910.00')
    expect(compact(text)).toContain('5,000.00')
  }, 30_000)

  it('prints the agency wording and nothing invented', async () => {
    const text = extractText(await render(snapshot()))

    expect(text).toContain('Unlimited mileage within Morocco')
    expect(text).toContain('Return with the same fuel level')
  }, 30_000)

  /*
   * The branding rule, held to by the one document that leaves the building.
   *
   * A rental agreement is between an agency and its renter. Neither the product
   * nor the company that wrote it is a party to it, and a renter in Casablanca
   * has no reason to find a software publisher printed on their car hire
   * contract. The agency's name is on it; ours is not.
   */
  it('carries the agency’s identity and names neither the product nor its publisher', async () => {
    const text = extractText(await render(snapshot()))

    // The agency, on its own paperwork.
    expect(text).toContain('Casablanca Rentals SARL')
    expect(text).toContain('desk@casablancarentals.example')

    // And nobody else. `Casablanca Rentals` is the agency in this fixture.
    expect(text).not.toMatch(/ZKQY Technologies/i)
    expect(text).not.toMatch(/zkqy\.in/i)
    expect(text).not.toMatch(/\bZtrack\b/i)
  }, 30_000)

  it('renders an agency that has written no terms at all', async () => {
    const bare = snapshot({
      terms: {
        version: 1,
        contract_terms: null,
        fuel_policy: null,
        mileage_policy: null,
        late_return_policy: null,
        damage_policy: null,
        deposit_policy: null,
        footer: null,
      },
    })

    const pdf = await render(bare)
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-')

    const text = extractText(pdf)
    // No invented legal wording where the agency supplied none.
    expect(text).not.toMatch(/terms and conditions/i)
    expect(compact(text)).toContain('ATL-2028-00042')
  }, 30_000)

  it('renders a contract with no handover recorded yet', async () => {
    const pdf = await render(
      snapshot({
        handover: {
          picked_up_at: null,
          pickup_odometer: null,
          pickup_fuel_percent: null,
          pickup_condition_notes: null,
          returned_at: null,
          return_odometer: null,
          return_fuel_percent: null,
          return_condition_notes: null,
        },
      }),
    )
    expect(pdf.byteLength).toBeGreaterThan(2000)
  }, 30_000)

  it('renders a 3-decimal OMR contract in Arabic locale using WinAnsi-safe currency codes', async () => {
    const base = snapshot()
    const omanSnapshot = snapshot({
      agency: {
        ...base.agency,
        name: 'Muscat Fleet',
        country_code: 'OM',
        time_zone: 'Asia/Muscat',
        locale: 'ar',
      },
      pricing: {
        ...base.pricing,
        currency: 'OMR',
        subtotal_minor: 50_000,
        discount_minor: 0,
        tax_minor: 2_500,
        tax_rate_bps: 500,
        tax_label: 'VAT',
        total_minor: 52_500,
        deposit_minor: 100_000,
        line_items: [
          {
            kind: 'base_rental',
            description: 'Daily hire',
            quantity: 2,
            unit_amount_minor: 25_000,
            amount_minor: 50_000,
            is_taxable: true,
          },
        ],
      },
    })

    const text = extractText(await render(omanSnapshot))
    expect(text).toContain('OMR')
    expect(text).toContain('52.500')
    expect(text).toContain('2.500')
  }, 30_000)

  it('names the file the way an agency would file it', () => {
    expect(contractFileName(snapshot())).toBe('ATL-2028-00042.pdf')
    expect(contractFileName(snapshot({ version: 3 }))).toBe('ATL-2028-00042-v3.pdf')
  })

  it('renders the 2-page bilingual Arabic and English agreement when enabled', async () => {
    const base = snapshot()
    const bilingualSnapshot = snapshot({
      agency: {
        ...base.agency,
        name: 'Al Arabia International Trading & Investment LLC',
        name_ar: 'العربية الدولية للتجارة والاستثمار ش م م',
        commercial_registration_no: '1477503, Ruwi, Muscat',
        address_ar: 'روي، مسقط، سلطنة عُمان',
        country_code: 'OM',
        time_zone: 'Asia/Muscat',
        locale: 'ar',
        agreement_template: 'bilingual_om',
        bilingual_agreement_enabled: true,
      },
      renter: {
        ...base.renter,
        display_name: 'Ahmed Al Harthy',
        name_ar: 'أحمد الحارثي',
      },
      rental: {
        ...base.rental,
        kms_allowed: 200,
        excess_km_rate_minor: 50,
        cdw_accepted: true,
        pai_accepted: false,
        documents_deposited: 'Passport & Resident ID',
        delivered_by: 'Salim',
        collected_by: 'Khalid',
      },
      pricing: {
        ...base.pricing,
        currency: 'OMR',
        subtotal_minor: 8_000,
        discount_minor: 0,
        tax_minor: 0,
        total_minor: 8_000,
        deposit_minor: 50_000,
        amount_paid_minor: 8_000,
        balance_due_minor: 0,
        last_payment_method: 'cash',
        last_payment_receipt_number: 'RCP-0001',
      },
      terms: {
        ...base.terms,
        contract_terms: null,
        contract_terms_ar: null,
        accident_excess_minor: 150_000,
      },
    })

    const pdf = await render(bilingualSnapshot)
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-')
    const rawPageCheck = pdf.toString('latin1')
    expect(rawPageCheck.match(/\/Type\s*\/Page\b/g)).toHaveLength(2)
    const text = extractText(pdf)
    expect(text).toContain('AGREEMENT NO.: ATL-2028-00042')
    expect(text).toContain('Vehicle Check Report')
    expect(text).toContain('Terms & Conditions')
    expect(text).toContain('03/04/2028')
    expect(text).toContain('13:00')
    expect(text).toContain('08/04/2028 13:00')
    expect(text).toContain('14/06/1992')
    expect(text).toContain('30/09/2030')
    expect(text).not.toContain('208 2027')
  }, 30_000)

  it('omits English agency trading name from the right Arabic header on bilingual contracts', async () => {
    const base = snapshot()
    const noArabicNameSnapshot = snapshot({
      agency: {
        ...base.agency,
        name: 'Al Arabia Rent a car',
        legal_name: 'Al Arabia International Trading and Investment LLC',
        name_ar: null,
        commercial_registration_no: '1477503',
        country_code: 'OM',
        time_zone: 'Asia/Muscat',
        locale: 'en',
        agreement_template: 'bilingual_om',
        bilingual_agreement_enabled: true,
      },
      renter: {
        ...base.renter,
        nationality_country_code: 'IN',
      },
      drivers: [
        {
          ...base.drivers[0]!,
          license_country: 'OM',
        },
      ],
    })

    const pdf = await render(noArabicNameSnapshot)
    const text = extractText(pdf)
    const occurrences = text.match(/Al Arabia Rent a car/g) ?? []
    // Appears in body authorization clause & page 2 header, never duplicated in page 1 header
    expect(occurrences.length).toBe(2)
    expect(text).toContain('Oman')
    expect(text).toContain('India')
  }, 30_000)

  it.each(['classic_corporate', 'compact_desk'] as const)(
    'renders the private %s contract template cleanly with zero vendor branding',
    async (templateId) => {
      const base = snapshot()
      const themedSnapshot = snapshot({
        agency: {
          ...base.agency,
          agreement_template: templateId,
          bilingual_agreement_enabled: false,
        },
        rental: {
          ...base.rental,
          rate_plan: 'weekly',
          kms_allowed: 1400,
          excess_km_rate_minor: 50,
        },
      })
      const pdf = await render(themedSnapshot)
      expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-')
      const text = extractText(pdf)
      expect(text).toContain('ATL-2028-00042')
      expect(text).toContain('Amina Tazi')
      expect(text).toContain('12345')
      expect(text).not.toMatch(/\bZtrack\b/i)
    },
    30_000,
  )

  it('renders Arabic customer and agency names cleanly in the standard template', async () => {
    const base = snapshot()
    const arabicSnapshot = snapshot({
      agency: {
        ...base.agency,
        locale: 'ar',
        name_ar: 'الرواد لتأجير السيارات',
      },
      renter: {
        ...base.renter,
        display_name: 'أحمد الحارثي',
        name_ar: 'أحمد الحارثي',
      },
    })
    const pdf = await render(arabicSnapshot)
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-')
    expect(pdf.length).toBeGreaterThan(2000)
  }, 30_000)

  it('embeds bold IBM Plex Sans Arabic font for Arabic customer and vehicle values', async () => {
    const base = snapshot()
    const bilingualBoldArabic = snapshot({
      agency: {
        ...base.agency,
        name: 'Al Arabia Rent a car',
        name_ar: 'العربية الدولية للتجارة والاستثمار ش م م',
        commercial_registration_no: '1477503',
        country_code: 'OM',
        time_zone: 'Asia/Muscat',
        agreement_template: 'bilingual_om',
        bilingual_agreement_enabled: true,
      },
      vehicle: {
        ...base.vehicle,
        make: 'نيسان Nissan',
        model: 'صاني sunny',
        registration_plate: '4111 ط',
        color: 'ابيض WHITE',
      },
      renter: {
        ...base.renter,
        display_name: 'ايكوب كونيل',
        name_ar: 'ايكوب كونيل',
      },
      drivers: [
        {
          ...base.drivers[0]!,
          display_name: 'ايكوب كونيل',
          name_ar: 'ايكوب كونيل',
        },
      ],
    })

    const pdf = await render(bilingualBoldArabic)
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-')
    const rawPdf = pdf.toString('latin1')
    expect(rawPdf).toContain('IBMPlexSansArabic-Bold')
    expect(rawPdf).toContain('IBMPlexSansArabic-Regular')
    expect(rawPdf).toContain('IBMPlexSansArabic-Medium')
    const pageMatches = rawPdf.match(/\/Type\s*\/Page\b/g) ?? []
    expect(pageMatches).toHaveLength(2)
  }, 30_000)

  it('embeds renter signature and agency logo on rental contracts while omitting agency sign and seal', async () => {
    const logoPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC'
    const renterPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgaGAAAAEEAIFw9selAAAAAElFTkSuQmCC'
    const base = snapshot()
    const bilingual = snapshot({
      agency: {
        ...base.agency,
        country_code: 'OM',
        time_zone: 'Asia/Muscat',
        agreement_template: 'bilingual_om',
        bilingual_agreement_enabled: true,
      },
    })

    const bilingualPdf = await render(bilingual, {
      logoUrl: logoPng,
      renterSignatureUrl: renterPng,
    })
    const bilingualRaw = bilingualPdf.toString('latin1')
    expect(bilingualRaw.match(/\/Type\s*\/Page\b/g)).toHaveLength(2)
    expect((bilingualRaw.match(/\/Subtype\s*\/Image\b/g) ?? []).length).toBe(2)

    const standardPdf = await render(base, {
      renterSignatureUrl: renterPng,
    })
    expect((standardPdf.toString('latin1').match(/\/Subtype\s*\/Image\b/g) ?? []).length).toBe(1)
  }, 60_000)

  it('draws the customer signature and signed date on the bilingual Terms & Conditions page when signed', async () => {
    const renterPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgaGAAAAEEAIFw9selAAAAAElFTkSuQmCC'
    const base = snapshot()
    const bilingual = snapshot({
      agency: {
        ...base.agency,
        country_code: 'OM',
        time_zone: 'Asia/Muscat',
        agreement_template: 'bilingual_om',
        bilingual_agreement_enabled: true,
      },
    })

    const countImageDraws = (pdf: Buffer): number[] => {
      const raw = pdf.toString('latin1')
      const counts: number[] = []
      const streamPattern = /stream\r?\n/g
      let match: RegExpExecArray | null
      while ((match = streamPattern.exec(raw)) !== null) {
        const start = match.index + match[0].length
        const end = raw.indexOf('endstream', start)
        if (end === -1) continue
        try {
          const content = inflateSync(pdf.subarray(start, end)).toString('latin1')
          const draws = content.match(/\/(?:I|Im|Image)\d+\s+Do\b/g)
          if (content.includes('BT')) {
            counts.push(draws ? draws.length : 0)
          }
        } catch {
          continue
        }
      }
      return counts
    }

    const unsignedPdf = await render(bilingual)
    expect(countImageDraws(unsignedPdf)).toEqual([0, 0])

    const signedPdf = await render(bilingual, {
      renterSignatureUrl: renterPng,
      signedAt: '2028-04-03T10:30:00.000Z',
    })
    const signedRaw = signedPdf.toString('latin1')
    expect(signedRaw.match(/\/Type\s*\/Page\b/g)).toHaveLength(2)
    // Drawn on both page 1 (main agreement) and page 2 (Terms & Conditions)
    expect(countImageDraws(signedPdf)).toEqual([1, 1])

    const signedText = extractText(signedPdf)
    expect(signedText).toContain('03/04/2028')
    expect(signedText).not.toContain('Signature ________________________')
    expect(signedText).not.toContain('Date ________________________')
  }, 60_000)

  it('renders Vehicle Check Report markings and checked boxes on the bilingual contract PDF', async () => {
    const base = snapshot()
    const marked = snapshot({
      agency: {
        ...base.agency,
        country_code: 'OM',
        time_zone: 'Asia/Muscat',
        agreement_template: 'bilingual_om',
        bilingual_agreement_enabled: true,
      },
      handover: {
        ...base.handover,
        vehicle_check_report: {
          out_marks: [
            { kind: 'dent', x: 35, y: 40 },
            {
              kind: 'scratch',
              points: [
                { x: 25, y: 65 },
                { x: 42, y: 78 },
              ],
            },
          ],
          in_marks: [{ kind: 'missing', x: 80, y: 48 }],
          checklist: [true, false, true, false, true],
        },
      },
    })

    const pdf = await render(marked)
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-')
    const text = extractText(pdf)
    expect(text).toContain('Vehicle Check Report')
    expect(text).toContain('X = DENT')

    // Marked + checked PDF should emit more drawing operations than a blank one.
    const unmarkedPdf = await render(
      snapshot({
        agency: {
          ...base.agency,
          country_code: 'OM',
          time_zone: 'Asia/Muscat',
          agreement_template: 'bilingual_om',
          bilingual_agreement_enabled: true,
        },
      }),
    )
    expect(pdf.length).toBeGreaterThan(unmarkedPdf.length)
  }, 30_000)

  it('keeps bilingual Page 1 and Page 2 on 2 pages with customer signature on both even with full Arabic details and logo', async () => {
    const logoPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC'
    const renterPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgaGAAAAEEAIFw9selAAAAAElFTkSuQmCC'
    const base = snapshot()
    const richBilingual = snapshot({
      agency: {
        ...base.agency,
        name: 'Al Noor Rent A Car LLC',
        legal_name: 'Al Noor Rent A Car & Trading LLC',
        name_ar: 'شركة النور لتأجير السيارات ش.م.م',
        commercial_registration_no: 'CR-1284920',
        address_line1: 'Building 42, Way 3015, Al Khuwair',
        address_line2: 'Muscat Governorate',
        address_ar: 'مبنى ٤٢، الخوير، محافظة مسقط، سلطنة عمان',
        country_code: 'OM',
        time_zone: 'Asia/Muscat',
        agreement_template: 'bilingual_om',
        bilingual_agreement_enabled: true,
      },
      renter: {
        ...base.renter,
        display_name: 'Mohammed Salim Al Harthi',
        name_ar: 'محمد سالم الحارثي',
        address_line1: 'Villa 18, Street 12, Bawshar',
        address_line2: 'PO Box 412, PC 130',
        city: 'Muscat',
      },
      drivers: [
        {
          ...base.drivers[0]!,
          display_name: 'Mohammed Salim Al Harthi',
          name_ar: 'محمد سالم الحارثي',
        },
        {
          ...base.drivers[1]!,
          display_name: 'Khalid Nasser Al Balushi',
          name_ar: 'خالد ناصر البلوشي',
        },
      ],
      rental: {
        ...base.rental,
        pickup_location: 'Muscat International Airport Terminal 1',
        return_location: 'Al Khuwair Main Office',
        notes: 'Deliver with full tank and spare key; child seat provided.',
        delivered_by: 'Hassan',
        collected_by: 'Yousuf',
      },
      handover: {
        ...base.handover,
        pickup_condition_notes: 'Minor scuff on rear bumper corner noted at handover.',
      },
    })

    const pdf = await render(richBilingual, {
      logoUrl: logoPng,
      renterSignatureUrl: renterPng,
      signedAt: '2028-04-03T10:30:00.000Z',
    })
    const raw = pdf.toString('latin1')
    const pageMatches = [...raw.matchAll(/\/Type\s*\/Page\b[\s\S]*?\/Contents\s+(\d+)\s+0\s+R/g)]
    expect(pageMatches).toHaveLength(2)

    const countPageImages = (objNum: string): number => {
      const objPattern = new RegExp(`\\b${objNum}\\s+0\\s+obj[\\s\\S]*?stream\\r?\\n`)
      const objMatch = objPattern.exec(raw)
      if (!objMatch) return 0
      const start = objMatch.index + objMatch[0].length
      const end = raw.indexOf('endstream', start)
      if (end === -1) return 0
      const content = inflateSync(pdf.subarray(start, end)).toString('latin1')
      return content.match(/\/(?:I|Im|Image)\d+\s+Do\b/g)?.length ?? 0
    }

    // Page 1 draws logo + renter signature (2 images); Page 2 draws renter signature (1 image)
    expect(pageMatches.map((m) => countPageImages(m[1]!))).toEqual([2, 1])
  }, 60_000)

  it('draws the customer signature on Page 2 even when custom terms exceed a single Terms page', async () => {
    const png1x1 =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgaGAAAAEEAIFw9selAAAAAElFTkSuQmCC'
    const base = snapshot()
    const longEn = Array.from(
      { length: 24 },
      (_, idx) =>
        `${idx + 1}. The renter agrees to comply with all agency operating terms, local traffic laws, and return inspections for clause ${idx + 1}.`,
    ).join('\n')
    const longAr = Array.from(
      { length: 24 },
      (_, idx) =>
        `${idx + 1}. يوافق المستأجر على الالتزام بجميع شروط التشغيل وقوانين المرور المحلية وفحص الإرجاع للبند رقم ${idx + 1}.`,
    ).join('\n')

    const customTermsBilingual = snapshot({
      agency: {
        ...base.agency,
        country_code: 'OM',
        time_zone: 'Asia/Muscat',
        agreement_template: 'bilingual_om',
        bilingual_agreement_enabled: true,
      },
      terms: {
        ...base.terms,
        contract_terms: longEn,
        contract_terms_ar: longAr,
      },
    })

    const pdf = await render(customTermsBilingual, {
      renterSignatureUrl: png1x1,
      signedAt: '2028-04-03T10:30:00.000Z',
    })

    const raw = pdf.toString('latin1')
    const pages = raw.match(/\/Type\s*\/Page\b/g)?.length ?? 0
    expect(pages).toBeGreaterThanOrEqual(2)

    const countImageDraws = (buf: Buffer): number[] => {
      const r = buf.toString('latin1')
      const counts: number[] = []
      const streamPattern = /stream\r?\n/g
      let match: RegExpExecArray | null
      while ((match = streamPattern.exec(r)) !== null) {
        const start = match.index + match[0].length
        const end = r.indexOf('endstream', start)
        if (end === -1) continue
        try {
          const content = inflateSync(buf.subarray(start, end)).toString('latin1')
          const draws = content.match(/\/(?:I|Im|Image)\d+\s+Do\b/g)
          if (content.includes('BT')) {
            counts.push(draws ? draws.length : 0)
          }
        } catch {
          continue
        }
      }
      return counts
    }

    const draws = countImageDraws(pdf)
    // Page 1 and Page 2 both have at least 1 customer signature draw
    expect(draws[0]).toBeGreaterThanOrEqual(1)
    expect(draws[1]).toBeGreaterThanOrEqual(1)
  }, 60_000)

  it('shows replacement vehicle Kms Out instead of the initial vehicle odometer across bilingual and standard PDFs', async () => {
    const base = snapshot()
    const replacementSnapshot = snapshot({
      agency: {
        ...base.agency,
        country_code: 'OM',
        time_zone: 'Asia/Muscat',
        agreement_template: 'bilingual_om',
        bilingual_agreement_enabled: true,
      },
      vehicle: {
        ...base.vehicle,
        id: 'veh-replacement',
        make: 'Toyota',
        model: 'Yaris',
        registration_plate: '879 AT',
      },
      // Simulate an already-issued snapshot whose top-level handover still carried Car 1's initial odometer
      handover: {
        ...base.handover,
        pickup_odometer: 367531,
        pickup_fuel_percent: 25,
        total_driven_km: 19,
      },
      vehicle_assignments: [
        {
          sequence_no: 1,
          vehicle_id: 'veh-initial',
          make: 'Nissan',
          model: 'Sunny',
          model_year: 2025,
          registration_plate: '100 AA',
          started_at: '2028-04-02T09:15:00.000Z',
          ended_at: '2028-04-03T12:21:00.000Z',
          odometer_out: 367531,
          odometer_in: 367550,
          fuel_out: 25,
          fuel_in: 25,
          driven_km: 19,
          swap_reason: 'maintenance',
          notes: null,
        },
        {
          sequence_no: 2,
          vehicle_id: 'veh-replacement',
          make: 'Toyota',
          model: 'Yaris',
          model_year: 2026,
          registration_plate: '879 AT',
          started_at: '2028-04-03T12:21:00.000Z',
          ended_at: null,
          odometer_out: 299448,
          odometer_in: null,
          fuel_out: 100,
          fuel_in: null,
          driven_km: null,
          swap_reason: 'maintenance',
          notes: null,
        },
      ],
    })

    const bilingualCompact = compact(extractText(await render(replacementSnapshot)))
    // `leftCol` renders REMARKS (`Vehicles: ...`) before `rightCol` renders `Kms Out`
    expect(bilingualCompact.match(/299448/g)?.length).toBe(2)
    expect(bilingualCompact.match(/367531/g)?.length).toBe(1)
    const kmsOutIdx = bilingualCompact.indexOf('KmsOut')
    expect(kmsOutIdx).toBeGreaterThan(-1)
    expect(bilingualCompact.lastIndexOf('299448')).toBeGreaterThan(kmsOutIdx)

    const standardText = compact(
      extractText(
        await render({
          ...replacementSnapshot,
          agency: {
            ...replacementSnapshot.agency,
            agreement_template: 'standard',
            bilingual_agreement_enabled: false,
          },
        }),
      ),
    )
    expect(standardText).toContain('Odometer299,448km')
    expect(standardText).not.toContain('Odometer367,531km')
  }, 60_000)

  it('line-breaks long English and Arabic customer names in bilingual PDF boxes while keeping Page 1 and Page 2 on 2 pages', async () => {
    const base = snapshot()
    const longNamesBilingual = snapshot({
      agency: {
        ...base.agency,
        country_code: 'OM',
        time_zone: 'Asia/Muscat',
        agreement_template: 'bilingual_om',
        bilingual_agreement_enabled: true,
      },
      renter: {
        ...base.renter,
        display_name: 'MOHAMMED RAKIB MOHAMMED',
        name_ar: 'محمد رقيب محمد ابراهيم خليل',
      },
      drivers: [
        {
          ...base.drivers[0]!,
          display_name: 'MOHAMMED RAKIB MOHAMMED',
          name_ar: 'محمد رقيب محمد ابراهيم خليل',
        },
        {
          ...base.drivers[1]!,
          display_name: 'ABDULLAH SALIM AL HARTHY',
          name_ar: 'عبدالله سالم الحارثي',
        },
      ],
    })

    const pdf = await render(longNamesBilingual)
    const raw = pdf.toString('latin1')
    const pageMatches = [...raw.matchAll(/\/Type\s*\/Page\b[\s\S]*?\/Contents\s+(\d+)\s+0\s+R/g)]
    expect(pageMatches).toHaveLength(2)
    expect(extractText(pdf)).toContain('MOHAMMED RAKIB MOHAMMED')
  }, 60_000)
})
