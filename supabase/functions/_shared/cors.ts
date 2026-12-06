/**
 * Shared CORS & security headers for browser-facing Edge Functions.
 *
 * Uses `APP_ORIGIN` (single origin or comma-separated allowlist) to lock
 * down browser origins in production and match against the incoming `Origin`
 * header. Falls back to `*` only when `APP_ORIGIN` is unset (e.g. local dev).
 */
function readEnv(name: string): string | undefined {
  const deno = (globalThis as { Deno?: { env?: { get(key: string): string | undefined } } }).Deno
  if (deno?.env) return deno.env.get(name)
  if (typeof process !== 'undefined' && process.env) return process.env[name]
  return undefined
}

function normalizeOrigin(origin: string): string {
  return origin.trim().replace(/\/+$/, '')
}

function parseAllowedOrigins(raw: string | undefined): string[] {
  if (!raw) return []
  return raw
    .split(',')
    .map(normalizeOrigin)
    .filter((origin) => origin.length > 0 && origin !== '*')
}

export function corsHeaders(
  extra: Record<string, string> = {},
  requestOrigin?: string | null,
): Record<string, string> {
  const allowed = parseAllowedOrigins(readEnv('APP_ORIGIN'))
  let origin = '*'

  if (allowed.length > 0) {
    const candidate = requestOrigin ? normalizeOrigin(requestOrigin) : ''
    const matched = allowed.find((item) => item.toLowerCase() === candidate.toLowerCase())
    origin = matched ?? allowed[0]!
  }

  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'X-Content-Type-Options': 'nosniff',
    ...(allowed.length > 0 ? { Vary: 'Origin' } : {}),
    ...extra,
  }
}

export function serveWithCors(
  handler: (request: Request) => Promise<Response>,
  extra: Record<string, string> = {},
): (request: Request) => Promise<Response> {
  return async (request: Request) => {
    const requestOrigin = request.headers.get('origin')
    const cors = corsHeaders(extra, requestOrigin)

    if (request.method === 'OPTIONS') {
      return new Response('ok', { headers: cors })
    }

    const response = await handler(request)
    const headers = new Headers(response.headers)
    for (const [key, value] of Object.entries(cors)) {
      headers.set(key, value)
    }

    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    })
  }
}
