// @vitest-environment node
import { inflateSync } from 'node:zlib'

import { renderToBuffer } from '@react-pdf/renderer'
import { describe, expect, it } from 'vitest'

import type { Organization, Quotation } from '@/types/database'

import { quotationElement, quotationFileName } from './quotation-pdf'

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

function extractPdfText(pdf: Buffer): string {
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

  return parts.join(' ').replace(/\s+/g, ' ').trim()
}

const sampleOrg: Pick<Organization, 'name' | 'legal_name' | 'name_ar' | 'phone' | 'email'> = {
  name: 'Al Yusr Rent a Car',
  legal_name: 'AL YUSR RENT A CAR LLC',
  name_ar: 'شركة اليسر لتأجير السيارات',
  phone: '+968 9000 0000',
  email: 'quotes@alyusr.example',
}

const sampleQuotation: Quotation = {
  id: 'quote-1',
  organization_id: 'org-1',
  quotation_number: 'ALY-0001',
  quote_date: '2026-07-15',
  customer_id: null,
  recipient_name: 'Global Travel LLC',
  recipient_name_ar: null,
  currency: 'OMR',
  items: [
    {
      vehicle_id: null,
      vehicle_model: 'Nissan Sunny',
      unit: '1 Month',
      price_minor: 140000,
    },
  ],
  terms:
    '1. 3000kms free for 1 month and extra per km 0.050 baiza\n2. Fuel and traffic fines excluded',
  notes: null,
  converted_rental_id: null,
  created_by: null,
  created_at: '2026-07-15T10:00:00.000Z',
  updated_at: '2026-07-15T10:00:00.000Z',
}

describe('quotation PDF rendering', () => {
  it('generates a valid quotation PDF matching the sample template structure', async () => {
    expect(quotationFileName(sampleQuotation)).toBe('ALY-0001.pdf')

    const pdfBytes = await renderToBuffer(await quotationElement(sampleQuotation, sampleOrg))
    const raw = pdfBytes.toString('latin1')
    expect(raw.startsWith('%PDF-')).toBe(true)
    expect(raw.trimEnd().endsWith('%%EOF')).toBe(true)

    const text = extractPdfText(pdfBytes)
    const compact = text.replace(/\s+/g, '')
    expect(compact).toContain('QUOTATION')
    expect(compact).toContain('ALYUSRRENTACARLLC')
    expect(compact).toContain('DATE:15.07.2026')
    expect(compact).toContain('QUOTATIONNO.ALY-0001')
    expect(compact).toContain('To:GlobalTravelLLC')
    expect(compact).toContain('SLNO.')
    expect(compact).toContain('VEHICLEMODEL')
    expect(compact).toContain('PRICE(OMR)')
    expect(compact).toContain('NissanSunny')
    expect(compact).toContain('1Month')
    expect(compact).toContain('140.000')
    expect(compact).toContain('Termsandconditions')
    expect(compact).toContain('3000kmsfree')
  })
})
