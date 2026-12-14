// @vitest-environment node
import fs from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { en } from './translations/en'

function resolveKey(obj: unknown, keyPath: string): unknown {
  return keyPath.split('.').reduce<unknown>((acc, seg) => {
    if (acc && typeof acc === 'object' && seg in acc) {
      return (acc as Record<string, unknown>)[seg]
    }
    return undefined
  }, obj)
}

function collectSourceFiles(dir: string): string[] {
  const files: string[] = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...collectSourceFiles(full))
    } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\./.test(entry.name)) {
      files.push(full)
    }
  }
  return files
}

describe('static translation keys', () => {
  it('resolves every static t(...) key in src/ against the English dictionary', () => {
    const missing: string[] = []
    for (const file of collectSourceFiles(path.resolve(process.cwd(), 'src'))) {
      const content = fs.readFileSync(file, 'utf8')
      for (const match of content.matchAll(/(?:^|[^a-zA-Z0-9_$])t\(\s*'([a-zA-Z0-9_.]+)'/g)) {
        const key = match[1]!
        if (!key.includes('.')) continue
        if (resolveKey(en, key) === undefined) {
          missing.push(`${path.relative(process.cwd(), file)}: ${key}`)
        }
      }
    }

    expect(missing).toEqual([])
  })
})
