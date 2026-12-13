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
})
