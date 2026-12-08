// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

describe('PWA manifest and service worker assets', () => {
  it('provides a valid web app manifest with existing PNG icons and shortcuts', () => {
    const manifestPath = path.resolve(process.cwd(), 'public/manifest.webmanifest')
    const raw = readFileSync(manifestPath, 'utf8').replaceAll('%VITE_APP_NAME%', 'Ztrack')
    const parsed = JSON.parse(raw) as {
      name: string
      short_name: string
      display: string
      icons: Array<{ src: string; sizes: string; type: string; purpose?: string }>
      shortcuts?: Array<{ url: string }>
    }

    expect(parsed.short_name).toBe('Ztrack')
    expect(parsed.display).toBe('standalone')
    expect(parsed.icons.length).toBeGreaterThanOrEqual(3)

    for (const icon of parsed.icons) {
      expect(icon.type).toBe('image/png')
      const diskPath = path.resolve(process.cwd(), 'public', icon.src.replace(/^\//, ''))
      expect(existsSync(diskPath)).toBe(true)
    }

    expect(existsSync(path.resolve(process.cwd(), 'public/apple-touch-icon.png'))).toBe(true)
    expect(existsSync(path.resolve(process.cwd(), 'public/sw.js'))).toBe(true)
    expect(parsed.shortcuts?.map((s) => s.url)).toContain('/rentals/new')
  })
})
