/**
 * Bootstraps a platform admin using Supabase service-role credentials.
 *
 * Usage:
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/bootstrap-admin.mjs <email> <full-name>
 *
 * Looks up an existing Auth user by email (or creates one if missing and sends a
 * password-recovery / invite link via stdout-free flow), then calls
 * `platform_service_grant_operator` under `service_role`. Never logs secrets.
 */
import { createClient } from '@supabase/supabase-js'

const email = (process.argv[2] ?? '').trim().toLowerCase()
const fullName = (process.argv[3] ?? 'Platform Admin').trim()

const url = (process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? '').trim()
const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim()

if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
  console.error('Usage: node scripts/bootstrap-admin.mjs <admin-email> [full-name]')
  process.exit(1)
}
if (!url || !serviceKey) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the environment.')
  process.exit(1)
}

const supabase = createClient(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
})

const { data: listData, error: listError } = await supabase.auth.admin.listUsers({
  page: 1,
  perPage: 1000,
})
if (listError) {
  console.error(`Failed to list users: ${listError.message}`)
  process.exit(1)
}

let user = listData.users.find((u) => (u.email ?? '').toLowerCase() === email)
if (!user) {
  const { data: created, error: createError } = await supabase.auth.admin.inviteUserByEmail(email, {
    data: { full_name: fullName },
  })
  if (createError || !created.user) {
    console.error(`Failed to invite admin user: ${createError?.message ?? 'unknown error'}`)
    process.exit(1)
  }
  user = created.user
  console.log(`Invited new Auth user for ${email}.`)
}

const { error: grantError } = await supabase.rpc('platform_service_grant_operator', {
  p_user_id: user.id,
})
if (grantError) {
  console.error(`Failed to grant operator seat: ${grantError.message}`)
  process.exit(1)
}

console.log(`Granted platform operator seat to ${email}.`)
