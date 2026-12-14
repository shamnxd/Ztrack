import { afterEach, describe, expect, it, vi } from 'vitest'

import { resolveSafeLogoForPdf } from './pdf-assets'

describe('PDF asset helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns PNG/JPEG data URLs unchanged without hitting network fetch', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)

    const pngDataUrl = 'data:image/png;base64,iVBORw0KGgo='
    expect(await resolveSafeLogoForPdf(pngDataUrl)).toBe(pngDataUrl)
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(await resolveSafeLogoForPdf(null)).toBeNull()
  })

  it('returns null instead of throwing when a logo URL fails with Failed to fetch', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))

    await expect(resolveSafeLogoForPdf('https://storage.example/logo.png')).resolves.toBeNull()
  })

  it('returns null instead of throwing when a logo URL returns HTTP 404', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404 }))

    await expect(resolveSafeLogoForPdf('https://storage.example/missing.png')).resolves.toBeNull()
  })
})
