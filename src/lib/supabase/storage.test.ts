import { describe, expect, it } from 'vitest'

import { detectDocumentType, detectImageType } from './storage'

function makeFile(bytes: number[], type: string, name = 'test'): File {
  return new File([new Uint8Array(bytes)], name, { type })
}

describe('byte-sniffed upload detection', () => {
  it('identifies PNG, JPEG, WebP, and PDF by magic bytes regardless of declared File.type', async () => {
    const png = makeFile(
      [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0],
      'text/plain',
      'fake.txt',
    )
    const jpeg = makeFile([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0], 'image/svg+xml')
    const webp = makeFile(
      [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50],
      'application/octet-stream',
    )
    const pdf = makeFile([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37], 'text/html')

    await expect(detectImageType(png)).resolves.toBe('image/png')
    await expect(detectImageType(jpeg)).resolves.toBe('image/jpeg')
    await expect(detectImageType(webp)).resolves.toBe('image/webp')
    await expect(detectDocumentType(pdf)).resolves.toBe('application/pdf')
  })

  it('refuses SVG or text files masquerading as PDF or images', async () => {
    const svgAsPng = makeFile(
      Array.from(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>')),
      'image/png',
      'evil.png',
    )
    const htmlAsPdf = makeFile(
      Array.from(new TextEncoder().encode('<html><script>alert(1)</script></html>')),
      'application/pdf',
      'evil.pdf',
    )

    await expect(detectImageType(svgAsPng)).resolves.toBeNull()
    await expect(detectDocumentType(htmlAsPdf)).resolves.toBeNull()
  })
})
