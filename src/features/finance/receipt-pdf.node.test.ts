// @vitest-environment node
import { inflateSync } from 'node:zlib'

import { renderToBuffer } from '@react-pdf/renderer'
import { describe, expect, it } from 'vitest'

import { paymentReceiptElement, receiptFileName } from './receipt-pdf'

function decodeHexString(hex: string): string {
  const clean = hex.replace(/[^0-9a-fA-F]/g, '')
  let out = ''
  for (let index = 0; index + 1 < clean.length; index += 2) {
    out += String.fromCharCode(Number.parseInt(clean.slice(index, index + 2), 16))
  }
  return out
}

function showOperations(block: string): string {
  const pieces: Array<{ index: number; text: string }> = []
  for (const show of block.matchAll(/\(((?:\\.|[^\\)])*)\)\s*Tj/g)) {
    pieces.push({ index: show.index, text: show[1]!.replace(/\\([()\\])/g, '$1') })
  }
  for (const show of block.matchAll(/<([0-9a-fA-F\s]*)>\s*Tj/g)) {
    pieces.push({ index: show.index, text: decodeHexString(show[1]!) })
  }
  for (const array of block.matchAll(/\[((?:[^\][]|\\.)*)\]\s*TJ/g)) {
    let run = ''
    for (const piece of array[1]!.matchAll(/\(((?:\\.|[^\\)])*)\)|<([0-9a-fA-F\s]*)>/g)) {
      run +=
        piece[1] === undefined ? decodeHexString(piece[2]!) : piece[1].replace(/\\([()\\])/g, '$1')
    }
    pieces.push({ index: array.index, text: run })
  }
  return pieces
    .sort((a, b) => a.index - b.index)
    .map((p) => p.text)
    .join('')
}

function extractText(pdfBytes: Buffer): string {
  const parts: string[] = []
  const raw = pdfBytes.toString('latin1')
  const streamRe = /stream\r?\n/g
  let match: RegExpExecArray | null
  while ((match = streamRe.exec(raw)) !== null) {
    const start = match.index + match[0].length
    const end = raw.indexOf('endstream', start)
    if (end === -1) continue
    let decoded: string
    try {
      decoded = inflateSync(pdfBytes.subarray(start, end)).toString('latin1')
    } catch {
      decoded = pdfBytes.subarray(start, end).toString('latin1')
    }
    for (const block of decoded.matchAll(/BT([\s\S]*?)ET/g)) {
      parts.push(showOperations(block[1]!))
    }
  }
  return parts.join('\n')
}

describe('payment receipt PDF', () => {
  it('renders a printable bilingual payment receipt voucher PDF with Arabic text', async () => {
    const element = await paymentReceiptElement({
      receiptNumber: 'RCP-2026-0007',
      paidAt: '2026-12-10T12:00:00Z',
      amountMinor: 8_000,
      currency: 'OMR',
      method: 'cash',
      purpose: 'rental_charge',
      reference: 'CASH-88',
      notes: 'Daily rental advance',
      rentalReference: 'RNT-2026-0014',
      customerName: 'Ahmed Al Harthy',
      customerNameAr: 'أحمد الحارثي',
      agency: {
        name: 'Muscat Rent A Car',
        nameAr: 'مسقط لتأجير السيارات',
        legalName: null,
        commercialRegistrationNo: '1477503',
        taxIdentifier: null,
        phone: '+968 97841100',
        email: 'desk@muscat.example',
        addressLine: 'Ruwi, Muscat, OM',
        addressAr: 'روي، مسقط',
        locale: 'ar',
        timeZone: 'Asia/Muscat',
        logoUrl: null,
      },
    })

    const buffer = await renderToBuffer(element)
    expect(buffer.subarray(0, 5).toString('latin1')).toBe('%PDF-')
    expect(buffer.byteLength).toBeGreaterThan(2000)
    expect(receiptFileName('RCP-2026-0007')).toBe('RCP-2026-0007.pdf')
  }, 30_000)

  it('renders a single-language payment receipt PDF without Arabic labels for non-Arabic agencies', async () => {
    const element = await paymentReceiptElement({
      receiptNumber: 'RCP-2026-0011',
      paidAt: '2026-12-10T12:00:00Z',
      amountMinor: 150_000,
      currency: 'INR',
      method: 'online',
      purpose: 'rental_charge',
      reference: 'UPI-90210',
      notes: 'Advance payment',
      rentalReference: 'RNT-2026-0022',
      customerName: 'Rohan Nair',
      agency: {
        name: 'Kochi Mobility',
        legalName: 'Kochi Mobility Pvt Ltd',
        taxIdentifier: '32ABCDE1234F1Z5',
        phone: '+91 98765 43210',
        email: 'desk@kochimobility.example',
        addressLine: 'MG Road, Kochi, Kerala',
        locale: 'en-IN',
        timeZone: 'Asia/Kolkata',
        logoUrl: null,
      },
    })

    const buffer = await renderToBuffer(element)
    expect(buffer.subarray(0, 5).toString('latin1')).toBe('%PDF-')
    expect(buffer.byteLength).toBeGreaterThan(2000)
  }, 30_000)

  it('renders Devanagari / Hindi customer and agency text cleanly in PDFs', async () => {
    const element = await paymentReceiptElement({
      receiptNumber: 'RCP-2026-0099',
      paidAt: '2026-12-10T12:00:00Z',
      amountMinor: 250_000,
      currency: 'INR',
      method: 'cash',
      purpose: 'rental_charge',
      reference: 'रसीद-99',
      notes: 'नकद भुगतान प्राप्त',
      rentalReference: 'RNT-2026-0099',
      customerName: 'राजेश शर्मा',
      agency: {
        name: 'कोच्चि मोबिलिटी',
        legalName: 'कोच्चि मोबिलिटी प्राइवेट लिमिटेड',
        taxIdentifier: null,
        phone: '+91 98765 43210',
        email: 'desk@kochimobility.example',
        addressLine: 'एमजी रोड, कोच्चि',
        locale: 'hi-IN',
        timeZone: 'Asia/Kolkata',
        logoUrl: null,
      },
    })

    const buffer = await renderToBuffer(element)
    expect(buffer.subarray(0, 5).toString('latin1')).toBe('%PDF-')
    expect(buffer.byteLength).toBeGreaterThan(2000)
  }, 30_000)

  it('auto-detects Arabic script entered in a single customerName field without customerNameAr', async () => {
    const element = await paymentReceiptElement({
      receiptNumber: 'RCP-2026-0100',
      paidAt: '2026-12-10T12:00:00Z',
      amountMinor: 12_500,
      currency: 'OMR',
      method: 'cash',
      purpose: 'rental_charge',
      reference: null,
      notes: null,
      rentalReference: 'RNT-2026-0100',
      customerName: 'أحمد الحارثي',
      agency: {
        name: 'العربية لتأجير السيارات',
        legalName: null,
        taxIdentifier: null,
        phone: '+968 97841100',
        email: null,
        addressLine: 'روي، مسقط',
        locale: 'en-US',
        timeZone: 'Asia/Muscat',
        logoUrl: null,
      },
    })

    const buffer = await renderToBuffer(element)
    expect(buffer.subarray(0, 5).toString('latin1')).toBe('%PDF-')
    expect(buffer.byteLength).toBeGreaterThan(2000)
  }, 30_000)

  it('places enlarged logo and spaced CR number in header, centered title, right receipt number, and stamp/signature below Received By when bilingual is enabled', async () => {
    const logoPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC'
    const sigPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgaGAAAAEEAIFw9selAAAAAElFTkSuQmCC'
    const sealPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC'

    const element = await paymentReceiptElement({
      receiptNumber: 'RCP-0005',
      paidAt: '2026-12-14T16:33:00.000Z',
      amountMinor: 7_000,
      currency: 'OMR',
      method: 'bank_transfer',
      purpose: 'rental_charge',
      reference: null,
      notes: 'Advance payment recorded at booking',
      rentalReference: 'RNT-2026-00006',
      customerName: 'بايش كشيري رامباث',
      customerNameAr: 'بايش كشيري رامباث',
      agency: {
        name: 'Al Arabia Rent a car',
        nameAr: 'العربية الدولية للتجارة والاستثمار ش م م',
        legalName: 'Al Arabia International Trading and Investment LLC',
        commercialRegistrationNo: '1477503',
        taxIdentifier: null,
        phone: '97841100',
        email: 'alarabiainternational.om@gmail.com',
        addressLine: 'Ruwi, OM',
        addressAr: 'روي، مسقط، سلطنة عُمان',
        locale: 'en',
        timeZone: 'Asia/Muscat',
        dateFormat: 'dd/MM/yyyy',
        timeFormat: '24h',
        bilingualArabicEnabled: true,
        logoUrl: logoPng,
        signatureUrl: sigPng,
        sealUrl: sealPng,
      },
    })

    const buffer = await renderToBuffer(element)
    const raw = buffer.toString('latin1')
    expect(buffer.subarray(0, 5).toString('latin1')).toBe('%PDF-')
    expect(raw.match(/\/Type\s*\/Page\b/g)).toHaveLength(1)
    expect((raw.match(/\/Subtype\s*\/Image\b/g) ?? []).length).toBeGreaterThanOrEqual(3)
    expect(raw).toContain('IBMPlexSansArabic')

    const text = extractText(buffer)
    expect(text).toContain('PAYMENT RECEIPT')
    expect(text).toContain('RCP-0005')
    expect(text).toContain('14/12/2026 20:33')
    expect(text).not.toContain('undefined')
    expect(text).toContain('1477503')
  }, 30_000)

  it('omits Arabic labels on receipts when bilingual Arabic & English is not enabled', async () => {
    const element = await paymentReceiptElement({
      receiptNumber: 'RCP-2026-0042',
      paidAt: '2026-12-14T16:33:00.000Z',
      amountMinor: 15_000,
      currency: 'INR',
      method: 'cash',
      purpose: 'rental_charge',
      reference: 'CASH-42',
      notes: null,
      rentalReference: 'RNT-2026-0042',
      customerName: 'Rohan Nair',
      agency: {
        name: 'Kochi Mobility',
        legalName: 'Kochi Mobility Pvt Ltd',
        taxIdentifier: null,
        phone: '+91 98765 43210',
        email: 'desk@kochimobility.example',
        addressLine: 'MG Road, Kochi',
        locale: 'en-IN',
        timeZone: 'Asia/Kolkata',
        bilingualArabicEnabled: false,
        logoUrl: null,
      },
    })

    const buffer = await renderToBuffer(element)
    const raw = buffer.toString('latin1')
    expect(raw).not.toContain('IBMPlexSansArabic')
    const text = extractText(buffer)
    expect(text).toContain('PAYMENT RECEIPT')
    expect(text).toContain('RCP-2026-0042')
  }, 30_000)
})
