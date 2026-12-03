/**
 * `cacheControl` for uploads that hold personal or financial records:
 * identification scans, contracts and signatures, receipts, insurance and
 * financing paperwork.
 *
 * Supabase Storage turns this into `Cache-Control: max-age=<seconds>` for both
 * the browser and its CDN, and the default is an hour. That outlives every
 * signed URL this product mints, so a copy could be served from a cache after
 * the link that fetched it had expired. Zero means no cache may reuse the file
 * without going back to Storage, which refuses an expired link.
 *
 * It is not `private, no-store`: the upload API cannot express that, and the
 * platform may still add its own directives in front of this one. Photos,
 * thumbnails and logos keep the default — caching them is what keeps the fleet
 * list fast, and none of them identifies anybody.
 */
export const SENSITIVE_FILE_CACHE_CONTROL = '0'

export type SniffedImageMimeType = 'image/png' | 'image/jpeg' | 'image/webp'
export type SniffedDocumentMimeType = 'application/pdf' | SniffedImageMimeType

/**
 * Identifies an image file by its magic bytes rather than its declared `File.type`.
 */
export async function detectImageType(file: File): Promise<SniffedImageMimeType | null> {
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  if (header.length < 12) return null

  const startsWith = (...bytes: number[]) => bytes.every((byte, index) => header[index] === byte)

  if (startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png'
  if (startsWith(0xff, 0xd8, 0xff)) return 'image/jpeg'

  // RIFF....WEBP
  const isRiff = startsWith(0x52, 0x49, 0x46, 0x46)
  const isWebp =
    header[8] === 0x57 && header[9] === 0x45 && header[10] === 0x42 && header[11] === 0x50
  if (isRiff && isWebp) return 'image/webp'

  return null
}

/**
 * Identifies a PDF or supported image by its magic bytes rather than `File.type`.
 */
export async function detectDocumentType(file: File): Promise<SniffedDocumentMimeType | null> {
  const header = new Uint8Array(await file.slice(0, 4).arrayBuffer())
  if (
    header.length >= 4 &&
    header[0] === 0x25 &&
    header[1] === 0x50 &&
    header[2] === 0x44 &&
    header[3] === 0x46
  ) {
    return 'application/pdf'
  }
  return detectImageType(file)
}
