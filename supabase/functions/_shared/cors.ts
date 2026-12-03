/**
 * Shared CORS headers for browser-facing Edge Functions.
 *
 * Uses the `APP_ORIGIN` secret when configured so the browser origin is locked
 * down in production, falling back to `*` only when `APP_ORIGIN` is unset
 * (e.g. local development).
 */
function readEnv(name: string): string | undefined {
  const deno = (globalThis as { Deno?: { env?: { get(key: string): string | undefined } } }).Deno
  if (deno?.env) return deno.env.get(name)
  if (typeof process !== 'undefined' && process.env) return process.env[name]
  return undefined
}

export function corsHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const configured = (readEnv('APP_ORIGIN') ?? '').trim()
  const origin = configured !== '' ? configured : '*'
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    ...(configured !== '' ? { Vary: 'Origin' } : {}),
    ...extra,
  }
}
