import { Font } from '@react-pdf/renderer'

let registered = false

function resolveFontSource(assetRelativePath: string): string {
  const url = new URL(assetRelativePath, import.meta.url)
  if (typeof window !== 'undefined') {
    return url.href
  }
  return decodeURIComponent(url.pathname).replace(/^\/([A-Za-z]:)/, '$1')
}

/**
 * Registers static Noto Sans Arabic (.woff) regular & bold fonts once per runtime
 * so @react-pdf/renderer can shape Arabic script alongside built-in Helvetica in
 * both browser (`pdf().toBlob()`) and Node (`renderToBuffer`) environments.
 */
export function ensureArabicPdfFontsRegistered(): void {
  if (registered) return
  registered = true

  Font.register({
    family: 'NotoArabic',
    fonts: [
      {
        src: resolveFontSource('../../assets/fonts/noto-sans-arabic-400.woff'),
        fontWeight: 400,
      },
      {
        src: resolveFontSource('../../assets/fonts/noto-sans-arabic-700.woff'),
        fontWeight: 700,
      },
    ],
  })

  Font.register({
    family: 'NotoDevanagari',
    fonts: [
      {
        src: resolveFontSource('../../assets/fonts/noto-sans-devanagari-400.woff'),
        fontWeight: 400,
      },
      {
        src: resolveFontSource('../../assets/fonts/noto-sans-devanagari-700.woff'),
        fontWeight: 700,
      },
    ],
  })
}

export const PDF_MIXED_FONT: string[] = ['Helvetica', 'NotoArabic', 'NotoDevanagari']
export const PDF_MIXED_BOLD_FONT: string[] = ['Helvetica-Bold', 'NotoArabic', 'NotoDevanagari']
