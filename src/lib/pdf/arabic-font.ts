import { Font } from '@react-pdf/renderer'

let registered = false

function resolveFontUrl(assetUrl: URL): string {
  if (typeof window !== 'undefined') {
    return assetUrl.href
  }
  return decodeURIComponent(assetUrl.pathname).replace(/^\/([A-Za-z]:)/, '$1')
}

/**
 * Registers static IBM Plex Sans Arabic (.ttf) regular/medium/bold and Noto Sans Devanagari fonts
 * once per runtime so @react-pdf/renderer can shape Arabic script cleanly alongside
 * built-in Helvetica in both browser (`pdf().toBlob()`) and Node (`renderToBuffer`).
 */
export function ensureArabicPdfFontsRegistered(): void {
  if (registered) return
  registered = true

  const arabicRegular = resolveFontUrl(
    new URL('../../assets/fonts/ibm-plex-sans-arabic-400.ttf', import.meta.url),
  )
  const arabicMedium = resolveFontUrl(
    new URL('../../assets/fonts/ibm-plex-sans-arabic-500.ttf', import.meta.url),
  )
  const arabicBold = resolveFontUrl(
    new URL('../../assets/fonts/ibm-plex-sans-arabic-700.ttf', import.meta.url),
  )
  const devanagariRegular = resolveFontUrl(
    new URL('../../assets/fonts/noto-sans-devanagari-400.woff', import.meta.url),
  )
  const devanagariBold = resolveFontUrl(
    new URL('../../assets/fonts/noto-sans-devanagari-700.woff', import.meta.url),
  )

  Font.register({
    family: 'IBMPlexSansArabic',
    fonts: [
      { src: arabicRegular, fontWeight: 400 },
      { src: arabicMedium, fontWeight: 500 },
      { src: arabicBold, fontWeight: 700 },
    ],
  })

  Font.register({
    family: 'IBMPlexSansArabic-Medium',
    src: arabicMedium,
  })

  // Dedicated bold fallback family so font-family arrays resolve Arabic/Devanagari bold
  // glyphs identically to Helvetica-Bold without relying on fontWeight inheritance.
  Font.register({
    family: 'IBMPlexSansArabic-Bold',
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

export const PDF_MIXED_FONT: string[] = ['Helvetica', 'IBMPlexSansArabic', 'NotoDevanagari']
export const PDF_MIXED_BOLD_FONT: string[] = [
  'Helvetica-Bold',
  'IBMPlexSansArabic-Bold',
  'NotoDevanagari-Bold',
]
export const PDF_ARABIC_FONT: string[] = ['IBMPlexSansArabic', 'Helvetica', 'NotoDevanagari']
export const PDF_ARABIC_MEDIUM_FONT: string[] = [
  'IBMPlexSansArabic-Medium',
  'Helvetica',
  'NotoDevanagari',
]
export const PDF_ARABIC_BOLD_FONT: string[] = [
  'IBMPlexSansArabic-Bold',
  'Helvetica-Bold',
  'NotoDevanagari-Bold',
]
