import { Font } from '@react-pdf/renderer'

let registered = false

function resolveFontUrl(assetUrl: URL): string {
  if (typeof window !== 'undefined') {
    return assetUrl.href
  }
  return decodeURIComponent(assetUrl.pathname).replace(/^\/([A-Za-z]:)/, '$1')
}

/**
 * Registers static Noto Sans Arabic (.woff) regular & bold fonts once per runtime
 * so @react-pdf/renderer can shape Arabic script alongside built-in Helvetica in
 * both browser (`pdf().toBlob()`) and Node (`renderToBuffer`) environments.
 */
export function ensureArabicPdfFontsRegistered(): void {
  if (registered) return
  registered = true

  const arabicRegular = resolveFontUrl(
    new URL('../../assets/fonts/noto-sans-arabic-400.woff', import.meta.url),
  )
  const arabicBold = resolveFontUrl(
    new URL('../../assets/fonts/noto-sans-arabic-700.woff', import.meta.url),
  )
  const devanagariRegular = resolveFontUrl(
    new URL('../../assets/fonts/noto-sans-devanagari-400.woff', import.meta.url),
  )
  const devanagariBold = resolveFontUrl(
    new URL('../../assets/fonts/noto-sans-devanagari-700.woff', import.meta.url),
  )

  Font.register({
    family: 'NotoArabic',
    fonts: [
      { src: arabicRegular, fontWeight: 400 },
      { src: arabicBold, fontWeight: 700 },
    ],
  })

  // Dedicated bold fallback family so font-family arrays resolve Arabic/Devanagari bold
  // glyphs identically to Helvetica-Bold without relying on fontWeight inheritance.
  Font.register({
    family: 'NotoArabic-Bold',
    src: arabicBold,
  })

  Font.register({
    family: 'NotoDevanagari',
    fonts: [
      { src: devanagariRegular, fontWeight: 400 },
      { src: devanagariBold, fontWeight: 700 },
    ],
  })

  Font.register({
    family: 'NotoDevanagari-Bold',
    src: devanagariBold,
  })
}

export const PDF_MIXED_FONT: string[] = ['Helvetica', 'NotoArabic', 'NotoDevanagari']
export const PDF_MIXED_BOLD_FONT: string[] = [
  'Helvetica-Bold',
  'NotoArabic-Bold',
  'NotoDevanagari-Bold',
]
