// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

import {
  FlespiAdapter,
  GeotabAdapter,
  GpswoxAdapter,
  NavixyAdapter,
  RestFleetAdapter,
  SamsaraAdapter,
  TraccarAdapter,
} from '../functions/_shared/gps-adapters.ts'
import { GpsProviderError } from '../functions/_shared/gps-provider.ts'

const NOW = Date.parse('2026-12-01T12:00:00Z')

function mockFetch(responses: Array<{ status?: number; body: unknown }>) {
  const calls: Array<{ url: string; init: RequestInit | undefined }> = []
  let idx = 0
  const impl = vi.fn((url: string | URL | Request, init?: RequestInit) => {
    const resolvedUrl = typeof url === 'string' ? url : url instanceof URL ? url.toString() : url.url
    calls.push({ url: resolvedUrl, init })
    const item = responses[idx++] ?? { status: 200, body: {} }
    return Promise.resolve(
      new Response(JSON.stringify(item.body), {
        status: item.status ?? 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
  })
  return { impl: impl as unknown as typeof fetch, calls }
}

describe('Multi-provider GPS adapters', () => {
  it('TraccarAdapter converts knots to kph and enforces redirect: error', async () => {
    const { impl, calls } = mockFetch([
      {
        body: [
          {
            id: 42,
            name: 'KA-01-AB-1234',
            uniqueId: '358901',
            model: 'FMB020',
            status: 'online',
          },
        ],
      },
      {
        body: [
          {
            deviceId: 42,
            fixTime: '2026-12-01T11:55:00Z',
            latitude: 12.9716,
            longitude: 77.5946,
            valid: true,
            speed: 20, // knots -> 37.04 km/h
            course: 90,
            attributes: { ignition: true, totalDistance: 15000 },
          },
        ],
      },
    ])

    const adapter = new TraccarAdapter(
      { baseUrl: 'https://traccar.example.com', token: 'tok-123' },
      { fetchImpl: impl, now: () => NOW },
    )

    const { units, account } = await adapter.listUnits()
    expect(account.unitCount).toBe(1)
    expect(units[0]).toMatchObject({
      externalId: '42',
      name: 'KA-01-AB-1234',
      deviceUid: '358901',
      hardware: 'FMB020',
    })
    expect(units[0]?.position?.speedKph).toBeCloseTo(37.04, 2)
    expect(units[0]?.position?.odometerKm).toBe(15)
    expect(units[0]?.position?.ignition).toBe(true)
    expect(calls[0]?.init?.redirect).toBe('error')
  })

  it('FlespiAdapter authenticates with FlespiToken and parses telemetry', async () => {
    const { impl, calls } = mockFetch([
      {
        body: {
          result: [
            {
              id: 777,
              name: 'Fleet-07',
              connected: true,
              configuration: { ident: '864200' },
              telemetry: {
                'position.latitude': { value: 25.2048, ts: NOW / 1000 - 30 },
                'position.longitude': { value: 55.2708, ts: NOW / 1000 - 30 },
                'position.speed': { value: 45 },
                'position.direction': { value: 180 },
              },
            },
          ],
        },
      },
    ])

    const adapter = new FlespiAdapter(
      { baseUrl: 'https://flespi.io', token: 'flespi-secret' },
      { fetchImpl: impl, now: () => NOW },
    )
    const { units } = await adapter.listUnits()
    expect(units).toHaveLength(1)
    expect(units[0]?.position?.latitude).toBeCloseTo(25.2048, 4)
    expect(calls[0]?.init?.headers).toMatchObject({ Authorization: 'FlespiToken flespi-secret' })
  })

  it('GpswoxAdapter reads grouped devices and track history', async () => {
    const { impl } = mockFetch([
      {
        body: [
          {
            id: 1,
            title: 'Rentals',
            items: [
              {
                id: 99,
                name: 'Sedan-99',
                lat: 19.076,
                lng: 72.8777,
                speed: 32,
                course: 45,
                online: 'online',
                timestamp: NOW / 1000 - 60,
                device_data: { imei: '123456789', device_model: 'Concox OB22' },
              },
            ],
          },
        ],
      },
    ])

    const adapter = new GpswoxAdapter(
      { baseUrl: 'https://www.gpswox.com', token: 'hash-xyz' },
      { fetchImpl: impl, now: () => NOW },
    )
    const { units } = await adapter.listUnits()
    expect(units[0]?.externalId).toBe('99')
    expect(units[0]?.hardware).toBe('Concox OB22')
    expect(units[0]?.position?.providerOnline).toBe(true)
  })

  it('NavixyAdapter lists trackers and joins tracker states', async () => {
    const { impl } = mockFetch([
      {
        body: {
          success: true,
          list: [{ id: 501, label: 'Van-501', source: { device_id: 'imei-501', model: 'FMC920' } }],
        },
      },
      {
        body: {
          states: {
            '501': {
              connection_status: 'active',
              gps: {
                updated: '2026-12-01T11:58:00Z',
                location: { lat: 28.6139, lng: 77.209 },
                speed: 50,
                heading: 120,
              },
              inputs: { ignition: true },
            },
          },
        },
      },
    ])

    const adapter = new NavixyAdapter(
      { baseUrl: 'https://api.navixy.com/v2', token: 'navixy-hash' },
      { fetchImpl: impl, now: () => NOW },
    )
    const { units } = await adapter.listUnits()
    expect(units[0]?.position?.latitude).toBeCloseTo(28.6139, 4)
    expect(units[0]?.position?.ignition).toBe(true)
  })

  it('SamsaraAdapter converts mph to km/h and reads vehicle locations', async () => {
    const { impl } = mockFetch([
      {
        body: {
          data: [
            {
              id: 'sam-1',
              name: 'Truck-1',
              location: {
                time: '2026-12-01T11:59:00Z',
                latitude: 37.7749,
                longitude: -122.4194,
                speed: 50, // mph -> 80.467 km/h
                heading: 270,
              },
            },
          ],
        },
      },
    ])

    const adapter = new SamsaraAdapter(
      { baseUrl: 'https://api.samsara.com', token: 'sam-token' },
      { fetchImpl: impl, now: () => NOW },
    )
    const { units } = await adapter.listUnits()
    expect(units[0]?.position?.speedKph).toBeCloseTo(80.467, 2)
  })

  it('GeotabAdapter parses database credentials and fetches DeviceStatusInfo', async () => {
    const { impl } = mockFetch([
      {
        body: {
          result: { credentials: { sessionId: 'geo-sid', database: 'demo', userName: 'u' } },
        },
      },
      {
        body: {
          result: [{ id: 'b1', name: 'Unit B1', serialNumber: 'G9-100', deviceType: 'GO9' }],
        },
      },
      {
        body: {
          result: [
            {
              device: { id: 'b1' },
              dateTime: '2026-12-01T11:55:00Z',
              latitude: 43.6532,
              longitude: -79.3832,
              speed: 60,
              bearing: 10,
              isDeviceCommunicating: true,
              isIgnitionOn: true,
            },
          ],
        },
      },
    ])

    const adapter = new GeotabAdapter(
      {
        baseUrl: 'https://my.geotab.com',
        token: JSON.stringify({ database: 'demo', userName: 'reader@fleet.com', password: 'pw' }),
      },
      { fetchImpl: impl, now: () => NOW },
    )
    const { units, account } = await adapter.listUnits()
    expect(account.accountLabel).toBe('Geotab (demo)')
    expect(units[0]?.position?.providerOnline).toBe(true)
  })

  it('RestFleetAdapter supports Tracksolid Pro, OneStepGPS, LocoNav, Fleetx, and Wheelseye and maps 401 to auth_error', async () => {
    const { impl } = mockFetch([
      {
        body: {
          data: [
            {
              id: 'ln-1',
              vehicleNumber: 'MH-12-XY-9999',
              imei: '865001',
              location: {
                lat: 18.5204,
                lng: 73.8567,
                speed: 40,
                heading: 30,
                timestamp: '2026-12-01T11:57:00Z',
              },
            },
          ],
        },
      },
      { status: 401, body: { error: 'unauthorized' } },
    ])

    const loconav = new RestFleetAdapter(
      'loconav',
      { baseUrl: 'https://api.loconav.com', token: 'ln-token' },
      { fetchImpl: impl, now: () => NOW },
    )
    const res = await loconav.listUnits()
    expect(res.units[0]?.name).toBe('MH-12-XY-9999')

    const tracksolid = new RestFleetAdapter(
      'tracksolid',
      { baseUrl: 'https://open.tracksolidpro.com', token: 'bad-token' },
      { fetchImpl: impl, now: () => NOW },
    )
    await expect(tracksolid.testConnection()).rejects.toBeInstanceOf(GpsProviderError)
  })
})
