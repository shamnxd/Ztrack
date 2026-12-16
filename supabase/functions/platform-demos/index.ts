/**
 * Platform Admin: Temporary Demo IDs (1-hour auto-expiring sandbox accounts).
 *
 * Verifies the caller is a signed-in platform operator via their own JWT and
 * `platform_list_admins()` BEFORE creating any service-role client.
 *
 * Supports:
 *   - `list`: cleans up any expired demos (storage -> DB -> auth.users) and returns active demos
 *   - `create`: mints random demo ID (email) + password, sets requested features & quotas (or unlimited), 1h TTL
 *   - `delete`: deletes a specific demo ID, all records, all storage files, and auth.users immediately
 */

import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2'

import { corsHeaders, serveWithCors } from '../_shared/cors.ts'
import { sanitizeRpcMessage } from '../_shared/safe-error.ts'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const DEMO_STORAGE_BUCKETS = [
  'organization-logos',
  'vehicle-photos',
  'vehicle-documents',
  'customer-documents',
  'rental-documents',
  'expense-receipts',
  'financing-documents',
  'support-attachments',
] as const

const BOOLEAN_FEATURE_KEYS = new Set([
  'calendar',
  'drivers',
  'maintenance',
  'compliance',
  'tolls_and_fines',
  'accounts_receivable',
  'accounts_payable',
  'invoices',
  'security_deposits',
  'expenses',
  'financing',
  'gps_tracking',
  'reports',
  'pdf_contracts',
  'csv_exports',
  'custom_branding',
  'support',
  'commission_pricing',
  'bilingual_arabic_agreement',
  'non_revenue_movements',
  'finance_receipts',
  'versioned_contracts',
  'quotations',
])

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders({ 'Referrer-Policy': 'no-referrer' }),
      'Content-Type': 'application/json',
    },
  })
}

function failure(category: string, message: string, status = 400): Response {
  return json({ ok: false, error: { category, message } }, status)
}

function randomFromAlphabet(alphabet: string, length: number): string {
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  let out = ''
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i]! % alphabet.length]!
  }
  return out
}

function generateDemoEmail(): string {
  const slug = randomFromAlphabet('abcdefghjkmnpqrstuvwxyz23456789', 7)
  return `demo-${slug}@demo.ztrack.local`
}

function generateDemoPassword(): string {
  const upper = randomFromAlphabet('ABCDEFGHJKLMNPQRSTUVWXYZ', 3)
  const lower = randomFromAlphabet('abcdefghjkmnpqrstuvwxyz', 4)
  const digits = randomFromAlphabet('23456789', 3)
  const symbols = randomFromAlphabet('!@#%', 2)
  const combined = (upper + lower + digits + symbols).split('')
  const rand = new Uint8Array(combined.length)
  crypto.getRandomValues(rand)
  for (let i = combined.length - 1; i > 0; i--) {
    const j = rand[i]! % (i + 1)
    const tmp = combined[i]!
    combined[i] = combined[j]!
    combined[j] = tmp
  }
  return combined.join('')
}

function isSafeOrgStoragePath(organizationId: string, path: string): boolean {
  if (!UUID.test(organizationId) || !path) return false
  const segments = path.split('/')
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    return false
  }
  return segments[0] === organizationId
}

async function listPrefixPaths(
  asService: SupabaseClient,
  bucket: string,
  organizationId: string,
): Promise<string[]> {
  const found: string[] = []
  const queue = [organizationId]
  const pageSize = 100

  while (queue.length > 0) {
    const current = queue.shift()
    if (!current) continue
    let offset = 0

    for (;;) {
      const { data, error } = await asService.storage
        .from(bucket)
        .list(current, { limit: pageSize, offset, sortBy: { column: 'name', order: 'asc' } })

      if (error) {
        const message = (error.message ?? '').toLowerCase()
        if (message.includes('not found') || message.includes('does not exist')) {
          return found
        }
        throw error
      }

      const entries = data ?? []
      for (const entry of entries) {
        const path = `${current}/${entry.name}`
        if (entry.id === null || entry.id === undefined) {
          queue.push(path)
        } else if (isSafeOrgStoragePath(organizationId, path)) {
          found.push(path)
        }
      }

      if (entries.length < pageSize) break
      offset += pageSize
    }
  }

  return found
}

async function removeDemoStorage(asService: SupabaseClient, organizationId: string | null): Promise<void> {
  if (!organizationId || !UUID.test(organizationId)) return
  for (const bucket of DEMO_STORAGE_BUCKETS) {
    const paths = await listPrefixPaths(asService, bucket, organizationId)
    for (let i = 0; i < paths.length; i += 100) {
      const batch = paths.slice(i, i + 100)
      await asService.storage.from(bucket).remove(batch)
    }
  }
}

async function deleteDemoCompletely(
  asService: SupabaseClient,
  demoId: string,
  organizationId: string | null,
  userId: string,
): Promise<void> {
  await removeDemoStorage(asService, organizationId)
  await asService.rpc('platform_service_delete_demo', { p_demo_id: demoId })
  await asService.auth.admin.deleteUser(userId).catch(() => {})
}

async function cleanupExpiredDemos(asService: SupabaseClient): Promise<void> {
  const { data: expired } = await asService
    .from('platform_demo_accounts')
    .select('id, organization_id, user_id')
    .lte('expires_at', new Date().toISOString())

  for (const row of expired ?? []) {
    await deleteDemoCompletely(
      asService,
      String(row.id),
      row.organization_id ? String(row.organization_id) : null,
      String(row.user_id),
    )
  }
}

function parseLimitField(raw: unknown, maxBound: number): number | null {
  if (raw === null || raw === undefined || raw === '') return null
  const num = typeof raw === 'number' ? raw : Number(raw)
  if (!Number.isInteger(num) || num < 1 || num > maxBound) {
    throw new Error(`Limits must be a whole number between 1 and ${maxBound}, or Unlimited.`)
  }
  return num
}

Deno.serve(
  serveWithCors(
    async (request) => {
      if (request.method !== 'POST') return failure('malformed_request', 'Use POST.', 405)

      const supabaseUrl = Deno.env.get('SUPABASE_URL')
      const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
      const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

      if (!supabaseUrl || !anonKey || !serviceKey) {
        return failure('not_configured', 'Demo accounts are not configured.', 500)
      }

      const authorization = request.headers.get('Authorization') ?? ''
      if (!authorization.toLowerCase().startsWith('bearer ')) {
        return failure('auth_error', 'Sign in as an admin.', 401)
      }

      const asUser = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: authorization } },
        auth: { persistSession: false, autoRefreshToken: false },
      })

      const { data: auth, error: authError } = await asUser.auth.getUser()
      if (authError || !auth?.user) {
        return failure('auth_error', 'Sign in as an admin.', 401)
      }

      // Establish platform-admin privilege before any service-role operation.
      const listed = await asUser.rpc('platform_list_admins')
      if (listed.error) {
        return failure('permission_denied', 'Only an admin account can manage demo IDs.', 403)
      }

      let body: Record<string, unknown>
      try {
        body = (await request.json()) as Record<string, unknown>
      } catch {
        return failure('malformed_request', 'That request could not be read.')
      }

      const action = typeof body.action === 'string' ? body.action : ''
      const asService = createClient(supabaseUrl, serviceKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      })

      try {
        if (action === 'list') {
          await cleanupExpiredDemos(asService)
          const demosRes = await asUser.rpc('platform_demo_list')
          if (demosRes.error) {
            return failure(
              'unexpected',
              sanitizeRpcMessage(demosRes.error, 'Could not load temporary demo IDs.'),
              500,
            )
          }
          return json({ ok: true, demos: demosRes.data ?? [] })
        }

        if (action === 'create') {
          await cleanupExpiredDemos(asService)

          const rawLabel = typeof body.label === 'string' ? body.label.trim().slice(0, 120) : ''
          const label = rawLabel.length >= 2 ? rawLabel : 'Ztrack Live Demo'

          const rawFeatures =
            body.features && typeof body.features === 'object' && !Array.isArray(body.features)
              ? (body.features as Record<string, unknown>)
              : {}

          const featuresSnapshot: Record<string, boolean> = {}
          const overrides: Record<string, boolean | number | null> = {}

          for (const key of BOOLEAN_FEATURE_KEYS) {
            const enabled = Boolean(rawFeatures[key])
            featuresSnapshot[key] = enabled
            overrides[key] = enabled
          }

          const rawLimits =
            body.limits && typeof body.limits === 'object' && !Array.isArray(body.limits)
              ? (body.limits as Record<string, unknown>)
              : {}

          let maxVehicles: number | null
          let maxTeamMembers: number | null
          let maxDrivers: number | null
          try {
            maxVehicles = parseLimitField(rawLimits.max_vehicles, 100000)
            maxTeamMembers = parseLimitField(rawLimits.max_team_members, 10000)
            maxDrivers = parseLimitField(rawLimits.max_drivers, 10000)
          } catch (limitErr) {
            return failure(
              'malformed_request',
              limitErr instanceof Error ? limitErr.message : 'Invalid quota limit.',
            )
          }

          overrides.max_vehicles = maxVehicles
          overrides.max_team_members = maxTeamMembers
          overrides.max_drivers = maxDrivers

          const limitsSnapshot = {
            max_vehicles: maxVehicles,
            max_team_members: maxTeamMembers,
            max_drivers: maxDrivers,
          }

          const demoEmail = generateDemoEmail()
          const demoPassword = generateDemoPassword()

          const created = await asService.auth.admin.createUser({
            email: demoEmail,
            password: demoPassword,
            email_confirm: true,
            user_metadata: { full_name: label },
          })

          if (created.error || !created.data.user) {
            return failure('unexpected', 'Could not create the temporary demo login.', 500)
          }

          const userId = created.data.user.id
          const provisioned = await asService.rpc('platform_service_provision_demo', {
            p_user_id: userId,
            p_email: demoEmail,
            p_label: label,
            p_overrides: overrides,
            p_features_snapshot: featuresSnapshot,
            p_limits_snapshot: limitsSnapshot,
            p_created_by: auth.user.id,
            p_country: typeof body.country === 'string' ? body.country : 'OM',
            p_currency: typeof body.currency === 'string' ? body.currency : 'OMR',
            p_time_zone: typeof body.timeZone === 'string' ? body.timeZone : 'Asia/Muscat',
            p_locale: typeof body.locale === 'string' ? body.locale : 'en',
          })

          if (provisioned.error) {
            await asService.auth.admin.deleteUser(userId).catch(() => {})
            return failure(
              'unexpected',
              sanitizeRpcMessage(provisioned.error, 'Could not provision the temporary demo workspace.'),
              500,
            )
          }

          return json({
            ok: true,
            demo: provisioned.data,
            credentials: {
              email: demoEmail,
              password: demoPassword,
            },
          })
        }

        if (action === 'delete') {
          const demoId = typeof body.demo_id === 'string' ? body.demo_id.trim() : ''
          if (!UUID.test(demoId)) {
            return failure('malformed_request', 'Choose a demo account to delete.')
          }

          const { data: target } = await asService
            .from('platform_demo_accounts')
            .select('id, organization_id, user_id')
            .eq('id', demoId)
            .maybeSingle()

          if (!target) {
            return failure('not_found', 'That demo account has already been deleted.', 404)
          }

          await deleteDemoCompletely(
            asService,
            String(target.id),
            target.organization_id ? String(target.organization_id) : null,
            String(target.user_id),
          )
          await cleanupExpiredDemos(asService)

          return json({ ok: true })
        }

        return failure('malformed_request', 'Unsupported demo action.')
      } catch (error) {
        const category = error instanceof Error ? error.name : 'unknown'
        console.error(`platform-demos ${action} failed: ${category}`)
        return failure('unexpected', 'The temporary demo operation could not be completed.', 500)
      }
    },
    { 'Referrer-Policy': 'no-referrer' },
  ),
)
