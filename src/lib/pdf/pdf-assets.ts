/**
 * Converts a remote or signed image URL (logo, signature, or seal) into a
 * PNG/JPEG data URL safe for `@react-pdf/renderer`'s `<Image>` element
 * (which does not support WebP and fails cleanly if skipped when unreachable or CORS-blocked).
 */
export async function resolveSafeImageForPdf(
  imageUrl: string | null | undefined,
): Promise<string | null> {
  if (!imageUrl) return null
  if (imageUrl.startsWith('data:image/png') || imageUrl.startsWith('data:image/jpeg')) {
    return imageUrl
  }
  if (typeof fetch !== 'function' || typeof FileReader === 'undefined') {
    return null
  }

  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
    const timer = controller ? setTimeout(() => controller.abort(), 4000) : null
    let response: Response
    try {
      response = await fetch(imageUrl, controller ? { signal: controller.signal } : undefined)
    } finally {
      if (timer) clearTimeout(timer)
    }
    if (!response.ok) return null

    const blob = await response.blob()
    if (blob.type === 'image/png' || blob.type === 'image/jpeg') {
      return await new Promise<string | null>((resolve) => {
        const reader = new FileReader()
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null)
        reader.onerror = () => resolve(null)
        reader.readAsDataURL(blob)
      })
    }

    // Transcode WebP or other raster image formats to PNG via canvas if available.
    if (typeof document !== 'undefined' && typeof createImageBitmap === 'function') {
      const bitmap = await createImageBitmap(blob)
      try {
        const canvas = document.createElement('canvas')
        canvas.width = bitmap.width
        canvas.height = bitmap.height
        const ctx = canvas.getContext('2d')
        if (!ctx) return null
        ctx.drawImage(bitmap, 0, 0)
        return canvas.toDataURL('image/png')
      } finally {
        bitmap.close()
      }
    }

    return null
  } catch {
    return null
  }
}

export const resolveSafeLogoForPdf = resolveSafeImageForPdf

/**
 * Triggers a reliable browser download from a generated PDF Blob while deferring
 * object URL revocation so iOS/mobile browsers complete the file hand-off.
 */
export function downloadPdfBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  try {
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = fileName
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }
}

/**
 * Opens a PDF Blob in a new browser tab for printing, falling back to a direct
 * download when pop-ups are blocked.
 */
export function openPdfBlobForPrint(blob: Blob, fallbackFileName: string): void {
  const url = URL.createObjectURL(blob)
  const win = window.open(url, '_blank', 'noopener,noreferrer')
  if (!win) {
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = fallbackFileName
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
  }
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/**
 * Opens a PDF Blob in a new browser tab for inline viewing without triggering
 * a file download. Returns `false` if the browser blocked the pop-up.
 */
export function openPdfBlobInTab(blob: Blob): boolean {
  const url = URL.createObjectURL(blob)
  const win = window.open(url, '_blank', 'noopener,noreferrer')
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return Boolean(win)
}

export type SharePdfResult = 'shared' | 'cancelled' | 'unsupported'

export interface PdfShareTarget {
  readonly blob: Blob
  readonly fileName: string
  readonly title: string
  readonly description?: string
  readonly shareText: string
  readonly recipientPhone?: string | null
  readonly recipientEmail?: string | null
  readonly onView?: () => void
}

function createPdfFile(blob: Blob, fileName: string): File | null {
  if (typeof File !== 'function') return null
  return new File([blob], fileName, { type: 'application/pdf' })
}

/**
 * Returns true when the current browser reports support for sharing PDF files
 * via the Web Share API (`navigator.share({ files })`).
 */
export function canNativeSharePdfFile(fileName = 'document.pdf'): boolean {
  if (
    typeof navigator === 'undefined' ||
    typeof navigator.share !== 'function' ||
    typeof navigator.canShare !== 'function' ||
    typeof File !== 'function'
  ) {
    return false
  }
  try {
    const probe = new File([''], fileName, { type: 'application/pdf' })
    return navigator.canShare({ files: [probe] })
  } catch {
    return false
  }
}

/**
 * Shares a generated PDF Blob using the OS native share sheet (Web Share API)
 * without downloading the file to disk first.
 */
export async function sharePdfBlob(
  blob: Blob,
  fileName: string,
  options?: { title?: string; text?: string },
): Promise<SharePdfResult> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return 'unsupported'
  }

  const file = createPdfFile(blob, fileName)
  if (!file) {
    return 'unsupported'
  }

  const canShareFiles =
    typeof navigator.canShare === 'function' ? navigator.canShare({ files: [file] }) : false
  if (!canShareFiles) {
    return 'unsupported'
  }

  try {
    await navigator.share({
      files: [file],
      title: options?.title,
      text: options?.text,
    })
    return 'shared'
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      return 'cancelled'
    }
    if (error instanceof DOMException && error.name === 'NotAllowedError') {
      return 'unsupported'
    }
    throw error
  }
}
