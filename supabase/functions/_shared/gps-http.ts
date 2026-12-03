import {
  ANCIENT_TOLERANCE_MS,
  FUTURE_TOLERANCE_MS,
  GpsProviderError,
  type NormalizedPosition,
  type NormalizedTrackPoint,
  isFiniteNumber,
  isUsableCoordinate,
  normalizeHeading,
  normalizeObservedAt,
  normalizeSpeed,
} from './gps-provider.ts'

export const MAX_UNITS_PER_SYNC = 10_000

export function boundedText(value: unknown, limit: number): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  if (trimmed === '') return undefined
  return trimmed.length > limit ? trimmed.slice(0, limit) : trimmed
}

export function normalizeIsoOrEpoch(value: unknown, now: number = Date.now()): string | undefined {
  if (typeof value === 'number') {
    const seconds = value > 1e12 ? value / 1000 : value
    return normalizeObservedAt(seconds, now)
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const asNumber = Number(value)
    if (Number.isFinite(asNumber) && /^\d+(\.\d+)?$/.test(value.trim())) {
      const seconds = asNumber > 1e12 ? asNumber / 1000 : asNumber
      return normalizeObservedAt(seconds, now)
    }
    const ms = Date.parse(value)
    if (!Number.isFinite(ms)) return undefined
    if (ms > now + FUTURE_TOLERANCE_MS) return undefined
    if (ms < now - ANCIENT_TOLERANCE_MS) return undefined
    return new Date(ms).toISOString()
  }
  return undefined
}

export interface RequestJsonOptions {
  readonly method?: 'GET' | 'POST'
  readonly headers?: Record<string, string>
  readonly body?: string
  readonly timeoutMs?: number
  readonly fetchImpl?: typeof fetch
}

export async function requestJson<T>(url: string, options: RequestJsonOptions = {}): Promise<T> {
  const timeoutMs = options.timeoutMs ?? 15_000
  const fetchImpl = options.fetchImpl ?? fetch
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  let response: Response
  try {
    response = await fetchImpl(url, {
      method: options.method ?? 'GET',
      headers: {
        Accept: 'application/json',
        ...(options.headers ?? {}),
      },
      ...(options.body !== undefined ? { body: options.body } : {}),
      signal: controller.signal,
      redirect: 'error',
    })
  } catch (cause) {
    const aborted = cause instanceof Error && cause.name === 'AbortError'
    const redirected = cause instanceof TypeError && /redirect/i.test(cause.message)

    throw new GpsProviderError(
      redirected ? 'malformed_config' : 'unreachable',
      aborted
        ? 'The tracking provider did not respond in time.'
        : redirected
          ? 'The provider address redirected elsewhere. Set the direct API address instead.'
          : 'The tracking provider could not be reached.',
      undefined,
      !redirected,
    )
  } finally {
    clearTimeout(timer)
  }

  if (response.status === 401) {
    throw new GpsProviderError('auth_error', 'The provider credential was rejected.', '401', false)
  }
  if (response.status === 403) {
    throw new GpsProviderError(
      'permission_denied',
      'This provider account is not allowed to read tracking data.',
      '403',
      false,
    )
  }
  if (response.status === 404) {
    throw new GpsProviderError(
      'not_found',
      'The tracking endpoint or device was not found on this provider.',
      '404',
      false,
    )
  }
  if (response.status === 429) {
    throw new GpsProviderError(
      'rate_limited',
      'The tracking provider is limiting how many requests we may make.',
      '429',
      true,
    )
  }
  if (!response.ok) {
    throw new GpsProviderError(
      response.status >= 500 ? 'unreachable' : 'provider_error',
      'The tracking provider returned an unexpected response.',
      String(response.status),
      response.status >= 500,
    )
  }

  try {
    return (await response.json()) as T
  } catch {
    throw new GpsProviderError(
      'provider_error',
      'The tracking provider returned something we could not read.',
    )
  }
}

export function normalizeGenericPosition(
  raw: {
    observedAt?: unknown
    latitude?: unknown
    longitude?: unknown
    valid?: unknown
    speedKph?: unknown
    headingDeg?: unknown
    altitudeM?: unknown
    satellites?: unknown
    ignition?: unknown
    providerOnline?: unknown
    odometerKm?: unknown
  },
  now: number = Date.now(),
): NormalizedPosition | undefined {
  const observedAt = normalizeIsoOrEpoch(raw.observedAt, now)
  if (!observedAt) return undefined

  const hasCoords = isUsableCoordinate(raw.latitude, raw.longitude)
  const positionValid =
    hasCoords &&
    (typeof raw.valid === 'boolean'
      ? raw.valid
      : Number(raw.latitude) !== 0 || Number(raw.longitude) !== 0)
  const speedKph = normalizeSpeed(raw.speedKph)
  const headingDeg = normalizeHeading(raw.headingDeg)
  const altitudeM = isFiniteNumber(raw.altitudeM) ? raw.altitudeM : undefined
  const satellites =
    isFiniteNumber(raw.satellites) && Number.isInteger(raw.satellites) && raw.satellites >= 0
      ? raw.satellites
      : undefined
  const ignition = typeof raw.ignition === 'boolean' ? raw.ignition : undefined
  const providerOnline = typeof raw.providerOnline === 'boolean' ? raw.providerOnline : undefined
  const odometerKm =
    isFiniteNumber(raw.odometerKm) && raw.odometerKm >= 0 ? raw.odometerKm : undefined
  const movement = speedKph !== undefined ? (speedKph >= 2 ? 'moving' : 'stopped') : undefined

  return {
    observedAt,
    ...(hasCoords ? { latitude: Number(raw.latitude), longitude: Number(raw.longitude) } : {}),
    positionValid,
    ...(speedKph !== undefined ? { speedKph } : {}),
    ...(headingDeg !== undefined ? { headingDeg } : {}),
    ...(altitudeM !== undefined ? { altitudeM } : {}),
    ...(satellites !== undefined ? { satellites } : {}),
    ...(ignition !== undefined ? { ignition } : {}),
    ...(movement !== undefined ? { movement } : {}),
    ...(providerOnline !== undefined ? { providerOnline } : {}),
    ...(odometerKm !== undefined ? { odometerKm } : {}),
  }
}

export function downsampleTrackPoints(
  points: readonly NormalizedTrackPoint[],
  maxPoints: number,
): { points: NormalizedTrackPoint[]; truncated: boolean } {
  if (points.length <= maxPoints) return { points: [...points], truncated: false }
  const step = Math.ceil(points.length / maxPoints)
  const sampled: NormalizedTrackPoint[] = []
  for (let i = 0; i < points.length && sampled.length < maxPoints; i += step) {
    sampled.push(points[i]!)
  }
  return { points: sampled, truncated: true }
}

export function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}
