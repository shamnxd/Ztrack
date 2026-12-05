import { getSupabaseClient } from '@/lib/supabase/client'
import { AppError, toAppError } from '@/lib/supabase/errors'
import {
  SENSITIVE_FILE_CACHE_CONTROL,
  type SniffedDocumentMimeType,
  detectDocumentType,
} from '@/lib/supabase/storage'

export const SUPPORT_BUCKET = 'support-attachments'
export const SUPPORT_MAX_BYTES = 10 * 1024 * 1024

const EXTENSIONS: Readonly<Record<SniffedDocumentMimeType, string>> = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
}

function safeFileName(name: string): string {
  const base = name.split(/[/\\]/).pop() ?? 'attachment'
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\x00-\x1F\x7F]/g, '').trim()
  return (cleaned === '' ? 'attachment' : cleaned).slice(0, 200)
}

export interface UploadedSupportAttachment {
  readonly path: string
  readonly name: string
  readonly contentType: SniffedDocumentMimeType
  readonly byteSize: number
}

export async function uploadSupportAttachment(
  organizationId: string,
  ticketId: string,
  file: File,
): Promise<UploadedSupportAttachment> {
  if (file.size <= 0 || file.size > SUPPORT_MAX_BYTES) {
    throw new AppError('validation', 'Choose a document smaller than 10 MB.')
  }

  const contentType = await detectDocumentType(file)
  if (!contentType) {
    throw new AppError('validation', 'Attach a PDF, PNG, JPEG, or WebP document.')
  }

  const random = crypto.randomUUID().replace(/-/g, '').slice(0, 12)
  const path = `${organizationId}/${ticketId}/${random}.${EXTENSIONS[contentType]}`

  const { error } = await getSupabaseClient().storage.from(SUPPORT_BUCKET).upload(path, file, {
    contentType,
    cacheControl: SENSITIVE_FILE_CACHE_CONTROL,
    upsert: false,
  })

  if (error) throw toAppError(error)

  return {
    path,
    name: safeFileName(file.name),
    contentType,
    byteSize: file.size,
  }
}

export async function removeSupportAttachment(path: string): Promise<void> {
  await getSupabaseClient()
    .storage.from(SUPPORT_BUCKET)
    .remove([path])
    .catch(() => {})
}

export async function signSupportAttachmentUrl(
  path: string,
  expiresInSeconds = 300,
): Promise<string> {
  const { data, error } = await getSupabaseClient()
    .storage.from(SUPPORT_BUCKET)
    .createSignedUrl(path, expiresInSeconds)
  if (error) throw toAppError(error)
  return data.signedUrl
}
