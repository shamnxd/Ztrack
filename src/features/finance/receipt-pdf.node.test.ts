// @vitest-environment node
import { renderToBuffer } from '@react-pdf/renderer'
import { describe, expect, it } from 'vitest'

import { paymentReceiptElement, receiptFileName } from './receipt-pdf'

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
})
