import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

describe('backend password validation policy', () => {
  it('enforces only the 8-character length rule across edge functions and auth config', () => {
    const authSignupSrc = readFileSync(
      path.join(ROOT_DIR, 'supabase/functions/auth-signup/index.ts'),
      'utf8',
    )
    expect(authSignupSrc).not.toMatch(/uppercase|symbol/i)

    const platformAdminsSrc = readFileSync(
      path.join(ROOT_DIR, 'supabase/functions/platform-admins/index.ts'),
      'utf8',
    )
    expect(platformAdminsSrc).not.toMatch(/uppercase|symbol/i)

    const configToml = readFileSync(path.join(ROOT_DIR, 'supabase/config.toml'), 'utf8')
    expect(configToml).toMatch(/^minimum_password_length\s*=\s*8$/m)
    expect(configToml).toMatch(/^password_requirements\s*=\s*""$/m)

    const vpsCompose = readFileSync(
      path.join(ROOT_DIR, 'deploy/vps/docker-compose.override.yml'),
      'utf8',
    )
    expect(vpsCompose).toMatch(/GOTRUE_PASSWORD_MIN_LENGTH:\s*'8'/)
    expect(vpsCompose).toMatch(/GOTRUE_PASSWORD_REQUIRED_CHARACTERS:\s*''/)
  })
})
