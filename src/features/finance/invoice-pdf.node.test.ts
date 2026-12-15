// @vitest-environment node
import { inflateSync } from 'node:zlib'

import { renderToBuffer } from '@react-pdf/renderer'
import { describe, expect, it } from 'vitest'

import { buildInvoicePdfData, type InvoicePdfData } from './invoice-data'
import { invoiceElement, invoiceFileName } from './invoice-pdf'
import { INVOICE_PRESETS } from './invoice-presets'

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

    const content = inflated.toString('latin1')
    for (const block of content.matchAll(/BT\b([\s\S]*?)\bET\b/g)) {
      const text = showOperations(block[1]!)
      if (text.trim() !== '') parts.push(text)
    }
  }
  return parts.join('\n')
}

function makeSampleData(overrides: Partial<InvoicePdfData> = {}): InvoicePdfData {
  return {
    preset: 'classic',
    documentType: 'tax_invoice',
    invoiceNumber: 'INV-2026-00012',
    status: 'issued',
    currency: 'INR',
    issuedOn: '2026-12-03',
    dueOn: '2026-12-10',
    agency: {
      name: 'Kochi Fleet Co',
      legalName: 'Kochi Fleet Services Pvt Ltd',
      taxIdentifier: '32AABCK1234F1Z5',
      email: 'billing@kochifleet.example',
      phone: '+91 484 555 0100',
      website: 'kochifleet.example',
      addressLines: ['42 MG Road', 'Ernakulam, Kochi, 682016', 'IN'],
      timeZone: 'Asia/Kolkata',
      locale: 'en-IN',
      logoUrl: null,
    },
    customer: {
      displayName: 'Rohan Nair',
      email: 'rohan@example.test',
      phone: '+91 98470 00001',
      addressLines: ['18 Panampilly Nagar', 'Kochi, Kerala, 682036', 'IN'],
    },
    rental: {
      reference: 'RNT-0002',
      vehicleLabel: 'Toyota Innova Hycross 2025',
      vehiclePlate: 'KL-07-CT-4821',
      pickupAt: '2026-12-01T08:04:00.000Z',
      returnAt: '2026-12-05T08:04:00.000Z',
    },
    lineItems: [
      {
        description: 'Toyota Innova Hycross · 4 days rental',
        kindLabel: 'Rental rate',
        quantity: 4,
        unitAmountMinor: 450000,
        amountMinor: 1800000,
        isTaxable: true,
      },
      {
        description: 'Airport pickup delivery fee',
        kindLabel: 'Fee',
        quantity: 1,
        unitAmountMinor: 120000,
        amountMinor: 120000,
        isTaxable: true,
      },
    ],
    lineSummary: 'Toyota Innova Hycross 4 days + airport delivery',
    subtotalMinor: 1920000,
    taxRateBps: 1800,
    taxLabel: 'GST',
    taxMinor: 345600,
    totalMinor: 2265600,
    paidMinor: 1000000,
    balanceDueMinor: 1265600,
    notes: 'Thank you for riding with us.',
    paymentDetails: 'NEFT / IMPS: HDFC Bank A/C 502000112233 · IFSC HDFC0000123',
    footer: 'Subject to Ernakulam jurisdiction.',
    ...overrides,
  }
}

describe('invoice PDF generator', () => {
  it.each(INVOICE_PRESETS.map((p) => p.id))(
    'renders a valid A4 PDF for the %s preset with agency, client, line items, and totals',
    async (preset) => {
      const element = await invoiceElement(makeSampleData({ preset }))
      const pdf = await renderToBuffer(element)

      expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-')
      expect(pdf.byteLength).toBeGreaterThan(2000)

      const text = extractText(pdf)
      expect(text).toContain('INV-2026-00012')
      expect(text).toContain('Kochi Fleet Services Pvt Ltd')
      expect(text).toContain('32AABCK1234F1Z5')
      expect(text).toContain('Rohan Nair')
      expect(text).toContain('RNT-0002')
      expect(text).toContain('GST')
      // Uses PDF-safe INR code rather than a broken glyph in WinAnsi Helvetica
      expect(text).toContain('INR')
      expect(text).toContain('HDFC Bank')
      expect(text).toContain('Subject to Ernakulam jurisdiction.')

      // Never prints software vendor branding on agency invoices
      expect(text).not.toMatch(/\bZtrack\b/i)
      expect(text).not.toMatch(/ZKQY/i)
      // Prints Invoice rather than Tax Invoice even when tax applies
      expect(text).not.toMatch(/tax invoice/i)
      expect(text).toMatch(/\binvoice\b/i)
    },
    30_000,
  )

  it('renders credit notes with Credit note header cleanly', async () => {
    const element = await invoiceElement(
      makeSampleData({
        preset: 'modern',
        documentType: 'credit_note',
        invoiceNumber: 'CN-2026-00004',
        paidMinor: null,
        balanceDueMinor: null,
        totalMinor: -250000,
      }),
    )
    const pdf = await renderToBuffer(element)
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-')
    const text = extractText(pdf)
    expect(text).toContain('CREDIT NOTE')
    expect(text).toContain('CN-2026-00004')
  }, 30_000)

  it('builds normalized invoice snapshot with fallback line item when unlinked', () => {
    const data = buildInvoicePdfData({
      invoice: {
        id: 'inv-1',
        organization_id: 'org-1',
        rental_id: null,
        rental_line_item_id: null,
        customer_id: 'cust-1',
        document_type: 'tax_invoice',
        invoice_number: 'INV-2026-009',
        status: 'draft',
        currency: 'USD',
        issued_on: '2026-12-01',
        due_on: '2026-12-15',
        subtotal_minor: 50000,
        tax_rate_bps: 1000,
        tax_minor: 5000,
        total_minor: 55000,
        tax_label: 'VAT',
        line_summary: 'Chauffeur airport transfer',
        notes: null,
        voided_at: null,
        created_by: null,
        created_at: '2026-12-01T00:00:00Z',
        updated_at: '2026-12-01T00:00:00Z',
      },
      organization: {
        name: 'Metro Hire',
        legal_name: null,
        tax_identifier: null,
        email: null,
        phone: null,
        website: null,
        address_line1: null,
        address_line2: null,
        city: null,
        region: null,
        postal_code: null,
        country_code: null,
        time_zone: 'UTC',
        locale: 'en-US',
      },
      customerNameFallback: 'Acme Corp',
      templatePrefs: {
        invoicePreset: 'executive',
        invoicePaymentDetails: 'Wire to Chase #9981',
        invoiceFooter: 'Net 15 days',
      },
    })

    expect(data.preset).toBe('executive')
    expect(data.customer.displayName).toBe('Acme Corp')
    expect(data.lineItems).toHaveLength(1)
    expect(data.lineItems[0]?.description).toBe('Chauffeur airport transfer')
    expect(data.paymentDetails).toBe('Wire to Chase #9981')
    expect(invoiceFileName(data)).toBe('INV-2026-009.pdf')
  })

  it('splits India GST into CGST and SGST rows inside the invoice PDF', async () => {
    const sample = makeSampleData()
    const element = await invoiceElement({
      ...sample,
      agency: { ...sample.agency, countryCode: 'IN' },
    })
    const pdf = await renderToBuffer(element)
    const text = extractText(pdf)
    expect(text).toContain('CGST')
    expect(text).toContain('SGST')
  }, 30_000)

  it('renders an Arabic RTL OMR minimal invoice PDF cleanly with WinAnsi-safe formatting', async () => {
    const sample = makeSampleData()
    const element = await invoiceElement({
      ...sample,
      preset: 'minimal',
      currency: 'OMR',
      subtotalMinor: 50_000,
      taxMinor: 2_500,
      taxRateBps: 500,
      totalMinor: 52_500,
      balanceDueMinor: 52_500,
      agency: {
        ...sample.agency,
        name: 'Muscat Fleet',
        countryCode: 'OM',
        timeZone: 'Asia/Muscat',
        locale: 'ar',
      },
    })
    const pdf = await renderToBuffer(element)
    const text = extractText(pdf)
    expect(text).toContain('OMR')
    expect(text).toContain('52.500')
  }, 30_000)

  it('embeds uploaded agency signature and seal onto invoice PDFs', async () => {
    const logoPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC'
    const sigPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgaGAAAAEEAIFw9selAAAAAElFTkSuQmCC'
    const sealPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC'

    const sample = makeSampleData()
    const element = await invoiceElement({
      ...sample,
      agency: {
        ...sample.agency,
        logoUrl: logoPng,
        signatureUrl: sigPng,
        sealUrl: sealPng,
      },
    })
    const pdf = await renderToBuffer(element)
    const raw = pdf.toString('latin1')
    expect((raw.match(/\/Subtype\s*\/Image\b/g) ?? []).length).toBeGreaterThanOrEqual(3)
    const text = extractText(pdf)
    expect(text).toMatch(/AUTHORISED SIGNATORY/i)
    expect(text.match(/AUTHORISED SIGNATORY/gi)).toHaveLength(1)
  }, 30_000)
})
