import { getSupabaseClient } from './client'
import { AppError, type AppErrorKind, toAppError } from './errors'

const KIND_OF_CATEGORY: Record<string, AppErrorKind> = {
  auth_error: 'auth',
  permission_denied: 'permission',
  not_found: 'notFound',
  conflict: 'conflict',
  malformed_request: 'validation',
  not_configured: 'configuration',
}

/**
 * Calls one of this project's Edge Functions.
 *
 * They answer a refusal as `{ ok: false, error: { category, message } }` with a
 * non-2xx status, which supabase-js reports only as a generic error carrying
 * the response. The message inside is written for people, so it is surfaced.
 */
export async function invokeEdgeFunction<T>(
  name: string,
  body: Record<string, unknown>,
): Promise<T> {
  const result = await getSupabaseClient().functions.invoke<T>(name, { body })
  const error: unknown = result.error
  if (!error) return result.data as T

  const context = (error as { context?: Response }).context
  if (context && typeof context.json === 'function') {
    try {
      const payload = (await context.clone().json()) as {
        error?: { category?: string; message?: string }
      }
      if (payload?.error?.message) {
        throw new AppError(
          KIND_OF_CATEGORY[payload.error.category ?? ''] ?? 'unknown',
          payload.error.message,
        )
      }
    } catch (parsed) {
      if (parsed instanceof AppError) throw parsed
    }
  }
  throw toAppError(error)
}
