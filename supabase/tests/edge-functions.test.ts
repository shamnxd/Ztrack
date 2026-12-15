import { readdirSync, readFileSync, existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

describe('Edge Function entrypoint and VPS mount invariants', () => {
  it('registers Deno.serve and a VPS compose mount for every edge function', () => {
    const functionsDir = path.join(ROOT_DIR, 'supabase/functions')
    const vpsCompose = readFileSync(
      path.join(ROOT_DIR, 'deploy/vps/docker-compose.override.yml'),
      'utf8',
    )

    const entries = readdirSync(functionsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('_'))
      .map((entry) => entry.name)

    expect(entries.length).toBeGreaterThan(0)

    for (const fnName of entries) {
      const indexFile = path.join(functionsDir, fnName, 'index.ts')
      expect(existsSync(indexFile), `${fnName}/index.ts should exist`).toBe(true)

      const src = readFileSync(indexFile, 'utf8')
      expect(src, `${fnName}/index.ts must invoke Deno.serve(...)`).toMatch(/\bDeno\.serve\s*\(/)

      expect(
        vpsCompose,
        `deploy/vps/docker-compose.override.yml must mount supabase/functions/${fnName}`,
      ).toContain(`/supabase/functions/${fnName}:/home/deno/functions/${fnName}:`)
    }
  })
})
