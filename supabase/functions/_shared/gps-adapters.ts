import {
  MAX_UNITS_PER_SYNC,
  asArray,
  asRecord,
  boundedText,
  downsampleTrackPoints,
  normalizeGenericPosition,
  normalizeIsoOrEpoch,
  requestJson,
} from './gps-http.ts'
import {
  type GpsCapability,
  type GpsConnectionConfig,
  type GpsProviderAdapter,
  GpsProviderError,
  type NormalizedTrack,
  type NormalizedTrackPoint,
  type NormalizedUnit,
  type ProviderAccount,
  isFiniteNumber,
  isUsableCoordinate,
  normalizeExternalId,
  normalizeHeading,
  normalizeSpeed,
  validateProviderBaseUrl,
} from './gps-provider.ts'

export interface AdapterOptions {
  readonly timeoutMs?: number
  readonly fetchImpl?: typeof fetch
  readonly now?: () => number
}

function encodeBasic(user: string, pass: string): string {
  return btoa(`${user}:${pass}`)
}

function parseJsonCredential(raw: string): Record<string, string> | null {
  const trimmed = raw.trim()
  if (!trimmed.startsWith('{')) return null
  try {
    const parsed = JSON.parse(trimmed) as Record<string, unknown>
    const out: Record<string, string> = {}
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'string') out[k] = v
    }
    return out
  } catch {
    return null
  }
}

// -----------------------------------------------------------------------------
// Traccar (REST API: /api/devices, /api/positions, /api/reports/route)
// -----------------------------------------------------------------------------
export class TraccarAdapter implements GpsProviderAdapter {
  readonly provider = 'traccar'
  readonly capabilities: readonly GpsCapability[] = [
    'position',
    'speed',
    'heading',
    'altitude',
    'ignition',
    'odometer',
    'connectivity',
    'history',
  ]

  private readonly timeoutMs: number
  private readonly fetchImpl: typeof fetch
  private readonly now: () => number

  constructor(
    private readonly config: GpsConnectionConfig,
    options: AdapterOptions = {},
  ) {
    this.timeoutMs = options.timeoutMs ?? 15_000
    this.fetchImpl = options.fetchImpl ?? fetch
    this.now = options.now ?? (() => Date.now())
    validateProviderBaseUrl(config.baseUrl)
  }

  private get base(): string {
    return this.config.baseUrl.replace(/\/+$/, '')
  }

  private headers(): Record<string, string> {
    const parsed = parseJsonCredential(this.config.token)
    if (parsed?.username && parsed.password) {
      return { Authorization: `Basic ${encodeBasic(parsed.username, parsed.password)}` }
    }
    const colon = this.config.token.indexOf(':')
    if (colon > 0 && !this.config.token.includes(' ')) {
      return {
        Authorization: `Basic ${encodeBasic(this.config.token.slice(0, colon), this.config.token.slice(colon + 1))}`,
      }
    }
    return { Authorization: `Bearer ${this.config.token}` }
  }

  async testConnection(): Promise<ProviderAccount> {
    const { account } = await this.listUnits()
    return account
  }

  async listUnits(): Promise<{
    units: NormalizedUnit[]
    skipped: number
    account: ProviderAccount
  }> {
    const [devicesRaw, positionsRaw] = await Promise.all([
      requestJson<unknown>(`${this.base}/api/devices`, {
        headers: this.headers(),
        timeoutMs: this.timeoutMs,
        fetchImpl: this.fetchImpl,
      }),
      requestJson<unknown>(`${this.base}/api/positions`, {
        headers: this.headers(),
        timeoutMs: this.timeoutMs,
        fetchImpl: this.fetchImpl,
      }),
    ])

    const posByDevice = new Map<string, Record<string, unknown>>()
    for (const entry of asArray(positionsRaw)) {
      const rec = asRecord(entry)
      if (!rec) continue
      const devId = normalizeExternalId(rec.deviceId)
      if (devId) posByDevice.set(devId, rec)
    }

    const units: NormalizedUnit[] = []
    let skipped = 0
    for (const item of asArray(devicesRaw)) {
      if (units.length >= MAX_UNITS_PER_SYNC) {
        skipped += 1
        continue
      }
      const dev = asRecord(item)
      const externalId = dev ? normalizeExternalId(dev.id) : undefined
      const name = dev ? boundedText(dev.name, 200) : undefined
      if (!dev || !externalId || !name) {
        skipped += 1
        continue
      }
      const pos = posByDevice.get(externalId)
      const attrs = pos ? asRecord(pos.attributes) : null
      const speedKnots = pos && isFiniteNumber(pos.speed) ? pos.speed * 1.852 : undefined
      const totalDistanceM =
        attrs && isFiniteNumber(attrs.totalDistance) ? attrs.totalDistance : undefined

      const position = pos
        ? normalizeGenericPosition(
            {
              observedAt: pos.fixTime ?? pos.deviceTime ?? pos.serverTime,
              latitude: pos.latitude,
              longitude: pos.longitude,
              valid: typeof pos.valid === 'boolean' ? pos.valid : undefined,
              speedKph: speedKnots,
              headingDeg: pos.course,
              altitudeM: pos.altitude,
              satellites: attrs?.sat,
              ignition: typeof attrs?.ignition === 'boolean' ? attrs.ignition : undefined,
              providerOnline:
                dev.status === 'online' ? true : dev.status === 'offline' ? false : undefined,
              odometerKm: totalDistanceM !== undefined ? totalDistanceM / 1000 : undefined,
            },
            this.now(),
          )
        : undefined

      units.push({
        externalId,
        name,
        deviceUid: boundedText(dev.uniqueId, 64),
        hardware: boundedText(dev.model, 120),
        capabilities: this.capabilities,
        ...(position ? { position } : {}),
      })
    }

    return {
      units,
      skipped,
      account: {
        accountLabel: 'Traccar',
        unitCount: units.length,
        host: this.base,
        capabilities: this.capabilities,
      },
    }
  }

  async fetchTrack(
    externalId: string,
    from: Date,
    to: Date,
    maxPoints: number,
  ): Promise<NormalizedTrack> {
    const params = new URLSearchParams({
      deviceId: externalId,
      from: from.toISOString(),
      to: to.toISOString(),
    })
    const raw = await requestJson<unknown>(`${this.base}/api/reports/route?${params}`, {
      headers: this.headers(),
      timeoutMs: this.timeoutMs,
      fetchImpl: this.fetchImpl,
    })

    const collected: NormalizedTrackPoint[] = []
    for (const item of asArray(raw)) {
      const rec = asRecord(item)
      if (!rec) continue
      const observedAt = normalizeIsoOrEpoch(rec.fixTime ?? rec.deviceTime, this.now())
      if (!observedAt || !isUsableCoordinate(rec.latitude, rec.longitude)) continue
      const speedKph = isFiniteNumber(rec.speed) ? normalizeSpeed(rec.speed * 1.852) : undefined
      const headingDeg = normalizeHeading(rec.course)
      collected.push({
        observedAt,
        latitude: Number(rec.latitude),
        longitude: Number(rec.longitude),
        ...(speedKph !== undefined ? { speedKph } : {}),
        ...(headingDeg !== undefined ? { headingDeg } : {}),
        ...(isFiniteNumber(rec.altitude) ? { altitudeM: rec.altitude } : {}),
      })
    }

    const sampled = downsampleTrackPoints(collected, maxPoints)
    return {
      points: sampled.points,
      totalPoints: collected.length,
      truncated: sampled.truncated,
      from: from.toISOString(),
      to: to.toISOString(),
    }
  }

  async close(): Promise<void> {}
}

// -----------------------------------------------------------------------------
// Flespi (REST API: /gw/devices/all, telemetry, messages)
// -----------------------------------------------------------------------------
export class FlespiAdapter implements GpsProviderAdapter {
  readonly provider = 'flespi'
  readonly capabilities: readonly GpsCapability[] = [
    'position',
    'speed',
    'heading',
    'altitude',
    'satellites',
    'ignition',
    'connectivity',
    'history',
  ]

  private readonly timeoutMs: number
  private readonly fetchImpl: typeof fetch
  private readonly now: () => number

  constructor(
    private readonly config: GpsConnectionConfig,
    options: AdapterOptions = {},
  ) {
    this.timeoutMs = options.timeoutMs ?? 15_000
    this.fetchImpl = options.fetchImpl ?? fetch
    this.now = options.now ?? (() => Date.now())
    validateProviderBaseUrl(config.baseUrl)
  }

  private get base(): string {
    return this.config.baseUrl.replace(/\/+$/, '')
  }

  private headers(): Record<string, string> {
    return { Authorization: `FlespiToken ${this.config.token}` }
  }

  async testConnection(): Promise<ProviderAccount> {
    const { account } = await this.listUnits()
    return account
  }

  async listUnits(): Promise<{
    units: NormalizedUnit[]
    skipped: number
    account: ProviderAccount
  }> {
    const raw = await requestJson<{ result?: unknown[] }>(
      `${this.base}/gw/devices/all?fields=id,name,configuration,connected,telemetry`,
      { headers: this.headers(), timeoutMs: this.timeoutMs, fetchImpl: this.fetchImpl },
    )

    const units: NormalizedUnit[] = []
    let skipped = 0
    for (const entry of asArray(raw.result)) {
      if (units.length >= MAX_UNITS_PER_SYNC) {
        skipped += 1
        continue
      }
      const dev = asRecord(entry)
      const externalId = dev ? normalizeExternalId(dev.id) : undefined
      const name = dev ? boundedText(dev.name, 200) : undefined
      if (!dev || !externalId || !name) {
        skipped += 1
        continue
      }
      const conf = asRecord(dev.configuration)
      const tel = asRecord(dev.telemetry)
      const readVal = (key: string) => asRecord(tel?.[key])?.value

      const posRecord = asRecord(readVal('position'))
      const lat = posRecord?.latitude ?? readVal('position.latitude')
      const lon = posRecord?.longitude ?? readVal('position.longitude')
      const ts =
        asRecord(tel?.['position.latitude'])?.ts ??
        asRecord(tel?.position)?.ts ??
        readVal('timestamp')

      const position = normalizeGenericPosition(
        {
          observedAt: ts,
          latitude: lat,
          longitude: lon,
          valid:
            typeof readVal('position.valid') === 'boolean' ? readVal('position.valid') : undefined,
          speedKph: posRecord?.speed ?? readVal('position.speed'),
          headingDeg: posRecord?.direction ?? readVal('position.direction'),
          altitudeM: posRecord?.altitude ?? readVal('position.altitude'),
          satellites: posRecord?.satellites ?? readVal('position.satellites'),
          ignition: readVal('engine.ignition.status'),
          providerOnline: typeof dev.connected === 'boolean' ? dev.connected : undefined,
          odometerKm: readVal('vehicle.mileage'),
        },
        this.now(),
      )

      units.push({
        externalId,
        name,
        deviceUid: boundedText(conf?.ident, 64),
        capabilities: this.capabilities,
        ...(position ? { position } : {}),
      })
    }

    return {
      units,
      skipped,
      account: {
        accountLabel: 'Flespi',
        unitCount: units.length,
        host: this.base,
        capabilities: this.capabilities,
      },
    }
  }

  async fetchTrack(
    externalId: string,
    from: Date,
    to: Date,
    maxPoints: number,
  ): Promise<NormalizedTrack> {
    const params = new URLSearchParams({
      data: JSON.stringify({
        from: Math.floor(from.getTime() / 1000),
        to: Math.floor(to.getTime() / 1000),
        count: maxPoints,
      }),
    })
    const raw = await requestJson<{ result?: unknown[] }>(
      `${this.base}/gw/devices/${encodeURIComponent(externalId)}/messages?${params}`,
      { headers: this.headers(), timeoutMs: this.timeoutMs, fetchImpl: this.fetchImpl },
    )

    const collected: NormalizedTrackPoint[] = []
    for (const entry of asArray(raw.result)) {
      const msg = asRecord(entry)
      if (!msg) continue
      const observedAt = normalizeIsoOrEpoch(msg.timestamp, this.now())
      const lat = msg['position.latitude']
      const lon = msg['position.longitude']
      if (!observedAt || !isUsableCoordinate(lat, lon)) continue
      const speedKph = normalizeSpeed(msg['position.speed'])
      const headingDeg = normalizeHeading(msg['position.direction'])
      collected.push({
        observedAt,
        latitude: Number(lat),
        longitude: Number(lon),
        ...(speedKph !== undefined ? { speedKph } : {}),
        ...(headingDeg !== undefined ? { headingDeg } : {}),
        ...(isFiniteNumber(msg['position.altitude'])
          ? { altitudeM: msg['position.altitude'] }
          : {}),
      })
    }

    const sampled = downsampleTrackPoints(collected, maxPoints)
    return {
      points: sampled.points,
      totalPoints: collected.length,
      truncated: sampled.truncated,
      from: from.toISOString(),
      to: to.toISOString(),
    }
  }

  async close(): Promise<void> {}
}

// -----------------------------------------------------------------------------
// GPSWOX (REST API: /api/get_devices, /api/get_history)
// -----------------------------------------------------------------------------
export class GpswoxAdapter implements GpsProviderAdapter {
  readonly provider = 'gpswox'
  readonly capabilities: readonly GpsCapability[] = [
    'position',
    'speed',
    'heading',
    'altitude',
    'connectivity',
    'history',
  ]

  private readonly timeoutMs: number
  private readonly fetchImpl: typeof fetch
  private readonly now: () => number

  constructor(
    private readonly config: GpsConnectionConfig,
    options: AdapterOptions = {},
  ) {
    this.timeoutMs = options.timeoutMs ?? 15_000
    this.fetchImpl = options.fetchImpl ?? fetch
    this.now = options.now ?? (() => Date.now())
    validateProviderBaseUrl(config.baseUrl)
  }

  private get base(): string {
    return this.config.baseUrl.replace(/\/+$/, '')
  }

  async testConnection(): Promise<ProviderAccount> {
    const { account } = await this.listUnits()
    return account
  }

  async listUnits(): Promise<{
    units: NormalizedUnit[]
    skipped: number
    account: ProviderAccount
  }> {
    const raw = await requestJson<unknown>(
      `${this.base}/api/get_devices?user_api_hash=${encodeURIComponent(this.config.token)}`,
      { timeoutMs: this.timeoutMs, fetchImpl: this.fetchImpl },
    )

    // GPSWOX returns groups `[ { id, title, items: [...] } ]`
    const groups = asArray(raw)
    const rawDevices: unknown[] = []
    for (const g of groups) {
      const rec = asRecord(g)
      if (rec && Array.isArray(rec.items)) {
        rawDevices.push(...asArray(rec.items))
      } else if (rec && rec.id !== undefined) {
        rawDevices.push(rec)
      }
    }

    const units: NormalizedUnit[] = []
    let skipped = 0
    for (const entry of rawDevices) {
      if (units.length >= MAX_UNITS_PER_SYNC) {
        skipped += 1
        continue
      }
      const dev = asRecord(entry)
      const externalId = dev ? normalizeExternalId(dev.id) : undefined
      const name = dev ? boundedText(dev.name, 200) : undefined
      if (!dev || !externalId || !name) {
        skipped += 1
        continue
      }
      const devData = asRecord(dev.device_data)
      const position = normalizeGenericPosition(
        {
          observedAt: dev.timestamp ?? dev.time,
          latitude: dev.lat,
          longitude: dev.lng ?? dev.lon,
          speedKph: dev.speed,
          headingDeg: dev.course,
          altitudeM: dev.altitude,
          providerOnline:
            dev.online === 'online' ? true : dev.online === 'offline' ? false : undefined,
        },
        this.now(),
      )

      units.push({
        externalId,
        name,
        deviceUid: boundedText(devData?.imei, 64),
        hardware: boundedText(devData?.device_model, 120),
        capabilities: this.capabilities,
        ...(position ? { position } : {}),
      })
    }

    return {
      units,
      skipped,
      account: {
        accountLabel: 'GPSWOX',
        unitCount: units.length,
        host: this.base,
        capabilities: this.capabilities,
      },
    }
  }

  async fetchTrack(
    externalId: string,
    from: Date,
    to: Date,
    maxPoints: number,
  ): Promise<NormalizedTrack> {
    const formatDate = (d: Date) => d.toISOString().slice(0, 10)
    const formatTime = (d: Date) => d.toISOString().slice(11, 16)
    const params = new URLSearchParams({
      user_api_hash: this.config.token,
      device_id: externalId,
      from_date: formatDate(from),
      from_time: formatTime(from),
      to_date: formatDate(to),
      to_time: formatTime(to),
    })

    const raw = await requestJson<{ items?: unknown[] }>(`${this.base}/api/get_history?${params}`, {
      timeoutMs: this.timeoutMs,
      fetchImpl: this.fetchImpl,
    })

    const collected: NormalizedTrackPoint[] = []
    for (const item of asArray(raw.items)) {
      const group = asRecord(item)
      const pts = group && Array.isArray(group.items) ? group.items : [item]
      for (const p of pts) {
        const rec = asRecord(p)
        if (!rec) continue
        const observedAt = normalizeIsoOrEpoch(
          rec.timestamp ?? rec.raw_time ?? rec.time,
          this.now(),
        )
        if (!observedAt || !isUsableCoordinate(rec.lat ?? rec.latitude, rec.lng ?? rec.longitude))
          continue
        const speedKph = normalizeSpeed(rec.speed)
        const headingDeg = normalizeHeading(rec.course)
        collected.push({
          observedAt,
          latitude: Number(rec.lat ?? rec.latitude),
          longitude: Number(rec.lng ?? rec.longitude),
          ...(speedKph !== undefined ? { speedKph } : {}),
          ...(headingDeg !== undefined ? { headingDeg } : {}),
        })
      }
    }

    const sampled = downsampleTrackPoints(collected, maxPoints)
    return {
      points: sampled.points,
      totalPoints: collected.length,
      truncated: sampled.truncated,
      from: from.toISOString(),
      to: to.toISOString(),
    }
  }

  async close(): Promise<void> {}
}

// -----------------------------------------------------------------------------
// Navixy (REST v2: /tracker/list, /tracker/get_states, /track/read)
// -----------------------------------------------------------------------------
export class NavixyAdapter implements GpsProviderAdapter {
  readonly provider = 'navixy'
  readonly capabilities: readonly GpsCapability[] = [
    'position',
    'speed',
    'heading',
    'ignition',
    'connectivity',
    'history',
  ]

  private readonly timeoutMs: number
  private readonly fetchImpl: typeof fetch
  private readonly now: () => number

  constructor(
    private readonly config: GpsConnectionConfig,
    options: AdapterOptions = {},
  ) {
    this.timeoutMs = options.timeoutMs ?? 15_000
    this.fetchImpl = options.fetchImpl ?? fetch
    this.now = options.now ?? (() => Date.now())
    validateProviderBaseUrl(config.baseUrl)
  }

  private get base(): string {
    return this.config.baseUrl.replace(/\/+$/, '')
  }

  async testConnection(): Promise<ProviderAccount> {
    const { account } = await this.listUnits()
    return account
  }

  async listUnits(): Promise<{
    units: NormalizedUnit[]
    skipped: number
    account: ProviderAccount
  }> {
    const listRes = await requestJson<{ success?: boolean; list?: unknown[] }>(
      `${this.base}/tracker/list`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hash: this.config.token }),
        timeoutMs: this.timeoutMs,
        fetchImpl: this.fetchImpl,
      },
    )

    const list = asArray(listRes.list)
    const ids = list
      .map((entry) => asRecord(entry)?.id)
      .filter((id): id is number | string => typeof id === 'number' || typeof id === 'string')

    let statesMap: Record<string, unknown> = {}
    if (ids.length > 0) {
      const statesRes = await requestJson<{ states?: Record<string, unknown> }>(
        `${this.base}/tracker/get_states`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ hash: this.config.token, trackers: ids }),
          timeoutMs: this.timeoutMs,
          fetchImpl: this.fetchImpl,
        },
      )
      statesMap = asRecord(statesRes.states) ?? {}
    }

    const units: NormalizedUnit[] = []
    let skipped = 0
    for (const item of list) {
      if (units.length >= MAX_UNITS_PER_SYNC) {
        skipped += 1
        continue
      }
      const dev = asRecord(item)
      const externalId = dev ? normalizeExternalId(dev.id) : undefined
      const name = dev ? boundedText(dev.label, 200) : undefined
      if (!dev || !externalId || !name) {
        skipped += 1
        continue
      }
      const src = asRecord(dev.source)
      const st = asRecord(statesMap[externalId])
      const gps = asRecord(st?.gps)
      const loc = asRecord(gps?.location)
      const inputs = asRecord(st?.inputs)

      const position = st
        ? normalizeGenericPosition(
            {
              observedAt: gps?.updated ?? st.last_update,
              latitude: loc?.lat,
              longitude: loc?.lng,
              speedKph: gps?.speed,
              headingDeg: gps?.heading,
              ignition: typeof inputs?.ignition === 'boolean' ? inputs.ignition : undefined,
              providerOnline:
                st.connection_status === 'active'
                  ? true
                  : st.connection_status === 'offline'
                    ? false
                    : undefined,
            },
            this.now(),
          )
        : undefined

      units.push({
        externalId,
        name,
        deviceUid: boundedText(src?.device_id, 64),
        hardware: boundedText(src?.model, 120),
        capabilities: this.capabilities,
        ...(position ? { position } : {}),
      })
    }

    return {
      units,
      skipped,
      account: {
        accountLabel: 'Navixy',
        unitCount: units.length,
        host: this.base,
        capabilities: this.capabilities,
      },
    }
  }

  async fetchTrack(
    externalId: string,
    from: Date,
    to: Date,
    maxPoints: number,
  ): Promise<NormalizedTrack> {
    const res = await requestJson<{ list?: unknown[] }>(`${this.base}/track/read`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        hash: this.config.token,
        tracker_id: Number.isFinite(Number(externalId)) ? Number(externalId) : externalId,
        from: from.toISOString(),
        to: to.toISOString(),
      }),
      timeoutMs: this.timeoutMs,
      fetchImpl: this.fetchImpl,
    })

    const collected: NormalizedTrackPoint[] = []
    for (const item of asArray(res.list)) {
      const rec = asRecord(item)
      if (!rec) continue
      const observedAt = normalizeIsoOrEpoch(rec.get_time ?? rec.time, this.now())
      if (!observedAt || !isUsableCoordinate(rec.lat, rec.lng)) continue
      const speedKph = normalizeSpeed(rec.speed)
      const headingDeg = normalizeHeading(rec.heading)
      collected.push({
        observedAt,
        latitude: Number(rec.lat),
        longitude: Number(rec.lng),
        ...(speedKph !== undefined ? { speedKph } : {}),
        ...(headingDeg !== undefined ? { headingDeg } : {}),
      })
    }

    const sampled = downsampleTrackPoints(collected, maxPoints)
    return {
      points: sampled.points,
      totalPoints: collected.length,
      truncated: sampled.truncated,
      from: from.toISOString(),
      to: to.toISOString(),
    }
  }

  async close(): Promise<void> {}
}

// -----------------------------------------------------------------------------
// Samsara (REST API: /fleet/vehicles/locations, /fleet/vehicles/locations/history)
// -----------------------------------------------------------------------------
export class SamsaraAdapter implements GpsProviderAdapter {
  readonly provider = 'samsara'
  readonly capabilities: readonly GpsCapability[] = ['position', 'speed', 'heading', 'history']

  private readonly timeoutMs: number
  private readonly fetchImpl: typeof fetch
  private readonly now: () => number

  constructor(
    private readonly config: GpsConnectionConfig,
    options: AdapterOptions = {},
  ) {
    this.timeoutMs = options.timeoutMs ?? 15_000
    this.fetchImpl = options.fetchImpl ?? fetch
    this.now = options.now ?? (() => Date.now())
    validateProviderBaseUrl(config.baseUrl)
  }

  private get base(): string {
    return this.config.baseUrl.replace(/\/+$/, '')
  }

  private headers(): Record<string, string> {
    return { Authorization: `Bearer ${this.config.token}` }
  }

  async testConnection(): Promise<ProviderAccount> {
    const { account } = await this.listUnits()
    return account
  }

  async listUnits(): Promise<{
    units: NormalizedUnit[]
    skipped: number
    account: ProviderAccount
  }> {
    const raw = await requestJson<{ data?: unknown[] }>(`${this.base}/fleet/vehicles/locations`, {
      headers: this.headers(),
      timeoutMs: this.timeoutMs,
      fetchImpl: this.fetchImpl,
    })

    const units: NormalizedUnit[] = []
    let skipped = 0
    for (const item of asArray(raw.data)) {
      if (units.length >= MAX_UNITS_PER_SYNC) {
        skipped += 1
        continue
      }
      const v = asRecord(item)
      const externalId = v ? normalizeExternalId(v.id) : undefined
      const name = v ? boundedText(v.name, 200) : undefined
      if (!v || !externalId || !name) {
        skipped += 1
        continue
      }
      const loc = asRecord(v.location)
      const position = loc
        ? normalizeGenericPosition(
            {
              observedAt: loc.time,
              latitude: loc.latitude,
              longitude: loc.longitude,
              speedKph: isFiniteNumber(loc.speed) ? loc.speed * 1.60934 : undefined,
              headingDeg: loc.heading,
            },
            this.now(),
          )
        : undefined

      units.push({
        externalId,
        name,
        capabilities: this.capabilities,
        ...(position ? { position } : {}),
      })
    }

    return {
      units,
      skipped,
      account: {
        accountLabel: 'Samsara',
        unitCount: units.length,
        host: this.base,
        capabilities: this.capabilities,
      },
    }
  }

  async fetchTrack(
    externalId: string,
    from: Date,
    to: Date,
    maxPoints: number,
  ): Promise<NormalizedTrack> {
    const params = new URLSearchParams({
      vehicleIds: externalId,
      startTime: from.toISOString(),
      endTime: to.toISOString(),
    })
    const raw = await requestJson<{ data?: unknown[] }>(
      `${this.base}/fleet/vehicles/locations/history?${params}`,
      { headers: this.headers(), timeoutMs: this.timeoutMs, fetchImpl: this.fetchImpl },
    )

    const collected: NormalizedTrackPoint[] = []
    for (const entry of asArray(raw.data)) {
      const rec = asRecord(entry)
      for (const locRaw of asArray(rec?.locations)) {
        const loc = asRecord(locRaw)
        if (!loc) continue
        const observedAt = normalizeIsoOrEpoch(loc.time, this.now())
        if (!observedAt || !isUsableCoordinate(loc.latitude, loc.longitude)) continue
        const speedKph = isFiniteNumber(loc.speed) ? normalizeSpeed(loc.speed * 1.60934) : undefined
        const headingDeg = normalizeHeading(loc.heading)
        collected.push({
          observedAt,
          latitude: Number(loc.latitude),
          longitude: Number(loc.longitude),
          ...(speedKph !== undefined ? { speedKph } : {}),
          ...(headingDeg !== undefined ? { headingDeg } : {}),
        })
      }
    }

    const sampled = downsampleTrackPoints(collected, maxPoints)
    return {
      points: sampled.points,
      totalPoints: collected.length,
      truncated: sampled.truncated,
      from: from.toISOString(),
      to: to.toISOString(),
    }
  }

  async close(): Promise<void> {}
}

// -----------------------------------------------------------------------------
// Geotab (MyGeotab JSON-RPC /apiv1)
// -----------------------------------------------------------------------------
export class GeotabAdapter implements GpsProviderAdapter {
  readonly provider = 'geotab'
  readonly capabilities: readonly GpsCapability[] = [
    'position',
    'speed',
    'heading',
    'ignition',
    'connectivity',
    'history',
  ]

  private readonly timeoutMs: number
  private readonly fetchImpl: typeof fetch
  private readonly now: () => number

  constructor(
    private readonly config: GpsConnectionConfig,
    options: AdapterOptions = {},
  ) {
    this.timeoutMs = options.timeoutMs ?? 15_000
    this.fetchImpl = options.fetchImpl ?? fetch
    this.now = options.now ?? (() => Date.now())
    validateProviderBaseUrl(config.baseUrl)
  }

  private get base(): string {
    return this.config.baseUrl.replace(/\/+$/, '')
  }

  private parseCreds(): { database: string; userName: string; password: string } {
    const parsed = parseJsonCredential(this.config.token)
    if (parsed?.database && parsed.userName && parsed.password) {
      return {
        database: parsed.database,
        userName: parsed.userName,
        password: parsed.password,
      }
    }
    throw new GpsProviderError(
      'malformed_config',
      'Enter your Geotab database, username, and password.',
    )
  }

  private async rpc<T>(method: string, params: Record<string, unknown>): Promise<T> {
    const payload = await requestJson<{ result?: T; error?: { message?: string } }>(
      `${this.base}/apiv1`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ method, params }),
        timeoutMs: this.timeoutMs,
        fetchImpl: this.fetchImpl,
      },
    )
    if (payload.error) {
      throw new GpsProviderError('auth_error', 'Geotab rejected those credentials.')
    }
    if (payload.result === undefined) {
      throw new GpsProviderError('provider_error', 'Geotab returned an empty response.')
    }
    return payload.result
  }

  private async authenticate() {
    const creds = this.parseCreds()
    const auth = await this.rpc<{ credentials?: Record<string, unknown>; path?: string }>(
      'Authenticate',
      creds,
    )
    if (!auth.credentials) {
      throw new GpsProviderError('auth_error', 'Geotab authentication returned no session.')
    }
    return auth.credentials
  }

  async testConnection(): Promise<ProviderAccount> {
    const { account } = await this.listUnits()
    return account
  }

  async listUnits(): Promise<{
    units: NormalizedUnit[]
    skipped: number
    account: ProviderAccount
  }> {
    const credentials = await this.authenticate()
    const [devices, statuses] = await Promise.all([
      this.rpc<unknown[]>('Get', { typeName: 'Device', credentials }),
      this.rpc<unknown[]>('Get', { typeName: 'DeviceStatusInfo', credentials }),
    ])

    const statusByDev = new Map<string, Record<string, unknown>>()
    for (const s of asArray(statuses)) {
      const rec = asRecord(s)
      const dev = asRecord(rec?.device)
      const id = normalizeExternalId(dev?.id)
      if (rec && id) statusByDev.set(id, rec)
    }

    const units: NormalizedUnit[] = []
    let skipped = 0
    for (const d of asArray(devices)) {
      if (units.length >= MAX_UNITS_PER_SYNC) {
        skipped += 1
        continue
      }
      const dev = asRecord(d)
      const externalId = dev ? normalizeExternalId(dev.id) : undefined
      const name = dev ? boundedText(dev.name, 200) : undefined
      if (!dev || !externalId || !name) {
        skipped += 1
        continue
      }
      const st = statusByDev.get(externalId)
      const position = st
        ? normalizeGenericPosition(
            {
              observedAt: st.dateTime,
              latitude: st.latitude,
              longitude: st.longitude,
              speedKph: st.speed,
              headingDeg: st.bearing,
              ignition: typeof st.isIgnitionOn === 'boolean' ? st.isIgnitionOn : undefined,
              providerOnline:
                typeof st.isDeviceCommunicating === 'boolean'
                  ? st.isDeviceCommunicating
                  : undefined,
            },
            this.now(),
          )
        : undefined

      units.push({
        externalId,
        name,
        deviceUid: boundedText(dev.serialNumber, 64),
        hardware: boundedText(dev.deviceType, 120),
        capabilities: this.capabilities,
        ...(position ? { position } : {}),
      })
    }

    return {
      units,
      skipped,
      account: {
        accountLabel: `Geotab (${this.parseCreds().database})`,
        unitCount: units.length,
        host: this.base,
        capabilities: this.capabilities,
      },
    }
  }

  async fetchTrack(
    externalId: string,
    from: Date,
    to: Date,
    maxPoints: number,
  ): Promise<NormalizedTrack> {
    const credentials = await this.authenticate()
    const logs = await this.rpc<unknown[]>('Get', {
      typeName: 'LogRecord',
      credentials,
      resultsLimit: maxPoints,
      search: {
        deviceSearch: { id: externalId },
        fromDate: from.toISOString(),
        toDate: to.toISOString(),
      },
    })

    const collected: NormalizedTrackPoint[] = []
    for (const item of asArray(logs)) {
      const rec = asRecord(item)
      if (!rec) continue
      const observedAt = normalizeIsoOrEpoch(rec.dateTime, this.now())
      if (!observedAt || !isUsableCoordinate(rec.latitude, rec.longitude)) continue
      const speedKph = normalizeSpeed(rec.speed)
      collected.push({
        observedAt,
        latitude: Number(rec.latitude),
        longitude: Number(rec.longitude),
        ...(speedKph !== undefined ? { speedKph } : {}),
      })
    }

    const sampled = downsampleTrackPoints(collected, maxPoints)
    return {
      points: sampled.points,
      totalPoints: collected.length,
      truncated: sampled.truncated,
      from: from.toISOString(),
      to: to.toISOString(),
    }
  }

  async close(): Promise<void> {}
}

// -----------------------------------------------------------------------------
// Parameterized Fleet REST Adapter (Tracksolid Pro, OneStepGPS, LocoNav, Fleetx, Wheelseye)
// -----------------------------------------------------------------------------
interface RestFleetSpec {
  readonly provider: string
  readonly displayName: string
  readonly buildListRequest: (
    base: string,
    token: string,
  ) => {
    url: string
    method?: 'GET' | 'POST'
    headers?: Record<string, string>
    body?: string
  }
  readonly buildTrackRequest?: (
    base: string,
    token: string,
    externalId: string,
    from: Date,
    to: Date,
  ) => { url: string; headers?: Record<string, string> }
}

const REST_FLEET_SPECS: Record<string, RestFleetSpec> = {
  tracksolid: {
    provider: 'tracksolid',
    displayName: 'Tracksolid Pro',
    buildListRequest: (base, token) => ({
      url: `${base}/api/device/list`,
      headers: { Authorization: `Bearer ${token}` },
    }),
  },
  onestepgps: {
    provider: 'onestepgps',
    displayName: 'OneStepGPS',
    buildListRequest: (base, token) => ({
      url: `${base}/v3/api/public/device?latest_point=true&api-key=${encodeURIComponent(token)}`,
    }),
    buildTrackRequest: (base, token, externalId, from, to) => ({
      url: `${base}/v3/api/public/device-point?${new URLSearchParams({
        'api-key': token,
        device_id: externalId,
        dt_tracker_from: from.toISOString(),
        dt_tracker_to: to.toISOString(),
      })}`,
    }),
  },
  loconav: {
    provider: 'loconav',
    displayName: 'LocoNav',
    buildListRequest: (base, token) => ({
      url: `${base}/api/v1/vehicles`,
      headers: { 'User-Authentication': token },
    }),
  },
  fleetx: {
    provider: 'fleetx',
    displayName: 'Fleetx',
    buildListRequest: (base, token) => ({
      url: `${base}/api/v1/vehicles`,
      headers: { Authorization: `Bearer ${token}` },
    }),
  },
  wheelseye: {
    provider: 'wheelseye',
    displayName: 'Wheelseye',
    buildListRequest: (base, token) => ({
      url: `${base}/api/v1/vehicles?accessToken=${encodeURIComponent(token)}`,
      headers: { Authorization: `Bearer ${token}` },
    }),
  },
}

export class RestFleetAdapter implements GpsProviderAdapter {
  readonly provider: string
  readonly capabilities: readonly GpsCapability[] = [
    'position',
    'speed',
    'heading',
    'ignition',
    'connectivity',
  ]

  private readonly spec: RestFleetSpec
  private readonly timeoutMs: number
  private readonly fetchImpl: typeof fetch
  private readonly now: () => number

  constructor(
    providerKey: string,
    private readonly config: GpsConnectionConfig,
    options: AdapterOptions = {},
  ) {
    const spec = REST_FLEET_SPECS[providerKey]
    if (!spec) {
      throw new GpsProviderError('malformed_config', 'That tracking provider is not supported.')
    }
    this.spec = spec
    this.provider = spec.provider
    this.timeoutMs = options.timeoutMs ?? 15_000
    this.fetchImpl = options.fetchImpl ?? fetch
    this.now = options.now ?? (() => Date.now())
    validateProviderBaseUrl(config.baseUrl)
  }

  private get base(): string {
    return this.config.baseUrl.replace(/\/+$/, '')
  }

  async testConnection(): Promise<ProviderAccount> {
    const { account } = await this.listUnits()
    return account
  }

  async listUnits(): Promise<{
    units: NormalizedUnit[]
    skipped: number
    account: ProviderAccount
  }> {
    const req = this.spec.buildListRequest(this.base, this.config.token)
    const raw = await requestJson<unknown>(req.url, {
      method: req.method,
      headers: req.headers,
      body: req.body,
      timeoutMs: this.timeoutMs,
      fetchImpl: this.fetchImpl,
    })

    const container = asRecord(raw)
    const rows = Array.isArray(raw)
      ? raw
      : asArray(
          container?.result_list ?? container?.data ?? container?.vehicles ?? container?.devices,
        )

    const units: NormalizedUnit[] = []
    let skipped = 0
    for (const item of rows) {
      if (units.length >= MAX_UNITS_PER_SYNC) {
        skipped += 1
        continue
      }
      const rec = asRecord(item)
      const externalId = rec
        ? normalizeExternalId(rec.device_id ?? rec.id ?? rec.imei ?? rec.vehicleNumber)
        : undefined
      const name = rec
        ? boundedText(
            rec.display_name ??
              rec.vehicleNumber ??
              rec.registrationNumber ??
              rec.name ??
              externalId,
            200,
          )
        : undefined
      if (!rec || !externalId || !name) {
        skipped += 1
        continue
      }

      const point =
        asRecord(
          rec.latest_accurate_device_point ??
            rec.latest_device_point ??
            rec.location ??
            rec.position,
        ) ?? rec
      const position = normalizeGenericPosition(
        {
          observedAt:
            point.dt_tracker ??
            point.lastUpdatedAt ??
            point.gpsTime ??
            point.timestamp ??
            rec.updatedAt,
          latitude: point.lat ?? point.latitude,
          longitude: point.lng ?? point.lon ?? point.longitude,
          speedKph: point.speed,
          headingDeg: point.angle ?? point.heading ?? point.course,
          ignition:
            typeof (point.ignition ?? rec.ignition) === 'boolean'
              ? (point.ignition ?? rec.ignition)
              : undefined,
        },
        this.now(),
      )

      units.push({
        externalId,
        name,
        deviceUid: boundedText(rec.imei ?? rec.device_uid, 64),
        capabilities: this.capabilities,
        ...(position ? { position } : {}),
      })
    }

    return {
      units,
      skipped,
      account: {
        accountLabel: this.spec.displayName,
        unitCount: units.length,
        host: this.base,
        capabilities: this.capabilities,
      },
    }
  }

  async fetchTrack(
    externalId: string,
    from: Date,
    to: Date,
    maxPoints: number,
  ): Promise<NormalizedTrack> {
    if (!this.spec.buildTrackRequest) {
      return {
        points: [],
        totalPoints: 0,
        truncated: false,
        from: from.toISOString(),
        to: to.toISOString(),
      }
    }
    const req = this.spec.buildTrackRequest(this.base, this.config.token, externalId, from, to)
    const raw = await requestJson<unknown>(req.url, {
      headers: req.headers,
      timeoutMs: this.timeoutMs,
      fetchImpl: this.fetchImpl,
    })
    const container = asRecord(raw)
    const rows = Array.isArray(raw) ? raw : asArray(container?.result_list ?? container?.data)

    const collected: NormalizedTrackPoint[] = []
    for (const item of rows) {
      const rec = asRecord(item)
      if (!rec) continue
      const observedAt = normalizeIsoOrEpoch(
        rec.dt_tracker ?? rec.timestamp ?? rec.time,
        this.now(),
      )
      const lat = rec.lat ?? rec.latitude
      const lon = rec.lng ?? rec.lon ?? rec.longitude
      if (!observedAt || !isUsableCoordinate(lat, lon)) continue
      const speedKph = normalizeSpeed(rec.speed)
      const headingDeg = normalizeHeading(rec.angle ?? rec.heading ?? rec.course)
      collected.push({
        observedAt,
        latitude: Number(lat),
        longitude: Number(lon),
        ...(speedKph !== undefined ? { speedKph } : {}),
        ...(headingDeg !== undefined ? { headingDeg } : {}),
      })
    }

    const sampled = downsampleTrackPoints(collected, maxPoints)
    return {
      points: sampled.points,
      totalPoints: collected.length,
      truncated: sampled.truncated,
      from: from.toISOString(),
      to: to.toISOString(),
    }
  }

  async close(): Promise<void> {}
}
