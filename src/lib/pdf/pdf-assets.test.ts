import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  canNativeSharePdfFile,
  openPdfBlobInTab,
  resolveSafeLogoForPdf,
  sharePdfBlob,
} from './pdf-assets'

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

describe('pdf-assets share and tab helpers', () => {
  const originalShare = navigator.share
  const originalCanShare = navigator.canShare

  afterEach(() => {
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      writable: true,
      value: originalShare,
    })
    Object.defineProperty(navigator, 'canShare', {
      configurable: true,
      writable: true,
      value: originalCanShare,
    })
    vi.restoreAllMocks()
  })

  it('shares a PDF File via navigator.share without triggering download when supported', async () => {
    const shareMock = vi.fn().mockResolvedValue(undefined)
    const canShareMock = vi.fn().mockReturnValue(true)
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      writable: true,
      value: shareMock,
    })
    Object.defineProperty(navigator, 'canShare', {
      configurable: true,
      writable: true,
      value: canShareMock,
    })

    expect(canNativeSharePdfFile('RCP-0011.pdf')).toBe(true)

    const blob = new Blob(['%PDF-1.4'], { type: 'application/pdf' })
    const result = await sharePdfBlob(blob, 'RCP-0011.pdf', {
      title: 'Receipt RCP-0011',
      text: 'Receipt RCP-0011 · OMR 7.000',
    })

    expect(result).toBe('shared')
    expect(shareMock).toHaveBeenCalledTimes(1)
    const arg = shareMock.mock.calls[0]![0] as ShareData
    expect(arg.title).toBe('Receipt RCP-0011')
    expect(arg.files?.[0]).toBeInstanceOf(File)
    expect(arg.files?.[0]?.name).toBe('RCP-0011.pdf')
    expect(arg.files?.[0]?.type).toBe('application/pdf')
  })

  it('returns cancelled when the user dismisses the native share sheet (AbortError)', async () => {
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      writable: true,
      value: vi.fn().mockRejectedValue(new DOMException('Dismissed', 'AbortError')),
    })
    Object.defineProperty(navigator, 'canShare', {
      configurable: true,
      writable: true,
      value: vi.fn().mockReturnValue(true),
    })

    const result = await sharePdfBlob(new Blob(['%PDF']), 'contract.pdf')
    expect(result).toBe('cancelled')
  })

  it('returns unsupported when navigator.canShare rejects file sharing or gesture expires', async () => {
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      writable: true,
      value: vi.fn().mockRejectedValue(new DOMException('Not allowed', 'NotAllowedError')),
    })
    Object.defineProperty(navigator, 'canShare', {
      configurable: true,
      writable: true,
      value: vi.fn().mockReturnValue(true),
    })

    expect(await sharePdfBlob(new Blob(['%PDF']), 'contract.pdf')).toBe('unsupported')

    Object.defineProperty(navigator, 'canShare', {
      configurable: true,
      writable: true,
      value: vi.fn().mockReturnValue(false),
    })

    expect(canNativeSharePdfFile('contract.pdf')).toBe(false)
    expect(await sharePdfBlob(new Blob(['%PDF']), 'contract.pdf')).toBe('unsupported')
  })

  it('opens PDF blob in a new tab without falling back to download when blocked', () => {
    const createUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test-pdf')
    const openSpy = vi.spyOn(window, 'open').mockReturnValue({} as Window)

    expect(openPdfBlobInTab(new Blob(['%PDF']))).toBe(true)
    expect(openSpy).toHaveBeenCalledWith('blob:test-pdf', '_blank', 'noopener,noreferrer')

    openSpy.mockReturnValue(null)
    expect(openPdfBlobInTab(new Blob(['%PDF']))).toBe(false)
    expect(createUrl).toHaveBeenCalledTimes(2)
  })
})
