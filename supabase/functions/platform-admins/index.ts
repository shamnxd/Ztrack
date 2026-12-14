/**
 * Creates an admin account, changes your own password, sends a reset email for
 * another admin, or removes one.
 *
 * The database decides whether the caller is an admin BEFORE any service-role
 * client is created or used. It never logs the request body, because the body
 * can carry a password.
 */

import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2'

import { corsHeaders, serveWithCors } from '../_shared/cors.ts'
import { sanitizeRpcMessage } from '../_shared/safe-error.ts'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

interface AdminRow {
  user_id?: unknown
  email?: unknown
}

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

function text(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  return value.trim().slice(0, max)
}

function isEmail(value: string): boolean {
  return value.length <= 320 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
}

function passwordProblem(value: unknown): string | null {
  if (typeof value !== 'string' || value.length < 8) return 'Use at least 8 characters.'
  if (value.length > 72) return 'Passwords cannot be longer than 72 characters.'
  return null
}

function resolveResetRedirect(): string | undefined {
  const configured = (Deno.env.get('APP_ORIGIN') ?? Deno.env.get('TEAM_APP_URL') ?? '').trim()
  if (!configured) return undefined
  try {
    const parsed = new URL(configured)
    if (
      parsed.protocol !== 'https:' &&
      parsed.hostname !== 'localhost' &&
      parsed.hostname !== '127.0.0.1'
    ) {
      return undefined
    }
    return `${parsed.origin}/reset-password`
  } catch {
    return undefined
  }
}

Deno.serve(
  serveWithCors(
    async (request) => {
      if (request.method !== 'POST') return failure('malformed_request', 'Use POST.', 405)

      const supabaseUrl = Deno.env.get('SUPABASE_URL')
      const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
      const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')

      if (!supabaseUrl || !anonKey || !serviceKey) {
        return failure('not_configured', 'Admin accounts are not configured.', 500)
      }

      let body: Record<string, unknown>
      try {
        body = (await request.json()) as Record<string, unknown>
      } catch {
        return failure('malformed_request', 'That request could not be read.')
      }

      const action = typeof body.action === 'string' ? body.action : ''
      const authorization = request.headers.get('Authorization') ?? ''
      if (!authorization.toLowerCase().startsWith('bearer ')) {
        return failure('auth_error', 'Sign in as an admin.', 401)
      }
      const callerJwt = authorization.replace(/^Bearer\s+/i, '').trim()

      const asUser = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: authorization } },
        auth: { persistSession: false, autoRefreshToken: false },
      })

      const { data: auth, error: authError } = await asUser.auth.getUser()
      if (authError || !auth?.user) {
        return failure('auth_error', 'Sign in as an admin.', 401)
      }

      // Establish platform-admin status under the caller's own session BEFORE
      // creating or calling any service-role client.
      const listed = await asUser.rpc('platform_list_admins')
      if (listed.error) {
        return failure('permission_denied', 'Only an admin account can do this.', 403)
      }
      const admins = (Array.isArray(listed.data) ? listed.data : []) as AdminRow[]

      const asService = createClient(supabaseUrl, serviceKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      })

      try {
        if (action === 'create') return await createAdmin(asUser, asService, body)
        if (action === 'set-password') {
          return await setOwnPassword(
            supabaseUrl,
            anonKey,
            asService,
            auth.user.id,
            auth.user.email ?? '',
            callerJwt,
            body,
          )
        }
        if (action === 'send-reset-email') {
          return await sendResetEmail(asUser, asService, admins, body)
        }
        if (action === 'remove') return await removeAdmin(asUser, asService, body)
        if (action === 'wipe-agency-data') return await wipeAgencyData(asUser, asService, body)
        return failure('malformed_request', 'That is not something admin accounts can do.')
      } catch (error) {
        const category = error instanceof Error ? error.name : 'unknown'
        console.error(`platform-admins ${action} failed: ${category}`)
        return failure('unexpected', 'The admin account could not be updated.', 500)
      }
    },
    { 'Referrer-Policy': 'no-referrer' },
  ),
)

async function createAdmin(
  asUser: SupabaseClient,
  asService: SupabaseClient,
  body: Record<string, unknown>,
): Promise<Response> {
  const fullName = text(body.full_name, 120)
  const email = text(body.email, 320).toLowerCase()
  const password = typeof body.password === 'string' ? body.password : ''

  if (fullName.length < 2) return failure('malformed_request', 'Enter a name.')
  if (!isEmail(email)) return failure('malformed_request', 'Enter a valid email address.')
  const passwordError = passwordProblem(password)
  if (passwordError) return failure('malformed_request', passwordError)

  const created = await asService.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  })

  if (created.error || !created.data.user) {
    const message = created.error?.message ?? ''
    if (/already|registered|exists/i.test(message)) {
      return failure('conflict', 'An account with that email already exists.', 409)
    }
    return failure('unexpected', 'The admin account could not be created.', 500)
  }

  const userId = created.data.user.id
  const granted = await asUser.rpc('platform_grant_operator', { p_user_id: userId })
  if (granted.error) {
    const rollback = await asService.auth.admin.deleteUser(userId)
    if (rollback.error) {
      console.error('platform-admins create rollback deleteUser failed')
    }
    return failure(
      'permission_denied',
      sanitizeRpcMessage(granted.error, 'The admin account could not be granted access.'),
      403,
    )
  }

  return json({ ok: true })
}

const OPERATIONAL_STORAGE_BUCKETS = [
  'vehicle-photos',
  'vehicle-documents',
  'customer-documents',
  'rental-documents',
  'expense-receipts',
  'financing-documents',
] as const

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

async function wipeAgencyData(
  asUser: SupabaseClient,
  asService: SupabaseClient,
  body: Record<string, unknown>,
): Promise<Response> {
  const organizationId = text(body.organization_id, 36)
  if (!UUID.test(organizationId)) {
    return failure('malformed_request', 'Choose an agency to wipe.')
  }

  const { data: org, error: orgError } = await asService
    .from('organizations')
    .select('id')
    .eq('id', organizationId)
    .maybeSingle()

  if (orgError) {
    return failure('unexpected', 'Could not verify the agency before wiping.', 500)
  }
  if (!org) {
    return failure('not_found', 'Agency not found.', 404)
  }

  let storageRemoved = 0
  for (const bucket of OPERATIONAL_STORAGE_BUCKETS) {
    const paths = await listPrefixPaths(asService, bucket, organizationId)
    for (let i = 0; i < paths.length; i += 100) {
      const batch = paths.slice(i, i + 100)
      const { error } = await asService.storage.from(bucket).remove(batch)
      if (error) {
        return failure('unexpected', 'Agency files could not be cleared cleanly.', 500)
      }
      storageRemoved += batch.length
    }
  }

  const { data, error } = await asUser.rpc('platform_wipe_agency_data', {
    p_organization_id: organizationId,
  })
  if (error) {
    return failure(
      'unexpected',
      sanitizeRpcMessage(error, 'Agency operational data could not be wiped.'),
      500,
    )
  }

  return json({ ok: true, summary: data, storage_removed: storageRemoved })
}

async function setOwnPassword(
  supabaseUrl: string,
  anonKey: string,
  asService: SupabaseClient,
  callerId: string,
  callerEmail: string,
  callerJwt: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const requestedUserId = typeof body.user_id === 'string' ? text(body.user_id, 36) : callerId
  if (!UUID.test(requestedUserId)) {
    return failure('malformed_request', 'Choose an admin account.')
  }
  if (requestedUserId !== callerId) {
    return failure(
      'permission_denied',
      'You can only change your own password here. Send a reset email for another admin.',
      403,
    )
  }

  const currentPassword = typeof body.current_password === 'string' ? body.current_password : ''
  if (currentPassword.length === 0) {
    return failure('malformed_request', 'Enter your current password.')
  }

  const password = typeof body.password === 'string' ? body.password : ''
  const passwordError = passwordProblem(password)
  if (passwordError) return failure('malformed_request', passwordError)

  if (!callerEmail) {
    return failure('auth_error', 'Your account has no email address to verify.', 401)
  }

  // Re-verify the caller's current password before updating it.
  const verifier = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const verified = await verifier.auth.signInWithPassword({
    email: callerEmail,
    password: currentPassword,
  })
  if (verified.error || verified.data.user?.id !== callerId) {
    return failure('auth_error', 'Your current password is incorrect.', 401)
  }
  await verifier.auth.signOut({ scope: 'local' }).catch(() => {})

  const updated = await asService.auth.admin.updateUserById(callerId, { password })
  if (updated.error) return failure('unexpected', 'The password could not be changed.', 500)

  // Revoke other active sessions for this admin after a password change.
  const revokedSessions = await asService.auth.admin.signOut(callerJwt, 'others')
  if (revokedSessions.error) {
    console.error('platform-admins set-password session revocation failed')
  }

  await asService
    .from('platform_admin_events')
    .insert({
      actor_id: callerId,
      event_type: 'admin_password_changed',
      target_user_id: callerId,
    })
    .then(({ error }) => {
      if (error) console.error('platform-admins audit log failed')
    })

  return json({ ok: true })
}

const OPERATIONAL_STORAGE_BUCKETS = [
  'vehicle-photos',
  'vehicle-documents',
  'customer-documents',
  'rental-documents',
  'expense-receipts',
  'financing-documents',
] as const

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

async function wipeAgencyData(
  asUser: SupabaseClient,
  asService: SupabaseClient,
  body: Record<string, unknown>,
): Promise<Response> {
  const organizationId = text(body.organization_id, 36)
  if (!UUID.test(organizationId)) {
    return failure('malformed_request', 'Choose an agency to wipe.')
  }

  const { data: org, error: orgError } = await asService
    .from('organizations')
    .select('id')
    .eq('id', organizationId)
    .maybeSingle()

  if (orgError) {
    return failure('unexpected', 'Could not verify the agency before wiping.', 500)
  }
  if (!org) {
    return failure('not_found', 'Agency not found.', 404)
  }

  let storageRemoved = 0
  for (const bucket of OPERATIONAL_STORAGE_BUCKETS) {
    const paths = await listPrefixPaths(asService, bucket, organizationId)
    for (let i = 0; i < paths.length; i += 100) {
      const batch = paths.slice(i, i + 100)
      const { error } = await asService.storage.from(bucket).remove(batch)
      if (error) {
        return failure('unexpected', 'Agency files could not be cleared cleanly.', 500)
      }
      storageRemoved += batch.length
    }
  }

  const { data, error } = await asUser.rpc('platform_wipe_agency_data', {
    p_organization_id: organizationId,
  })
  if (error) {
    return failure(
      'unexpected',
      sanitizeRpcMessage(error, 'Agency operational data could not be wiped.'),
      500,
    )
  }

  return json({ ok: true, summary: data, storage_removed: storageRemoved })
}

async function sendResetEmail(
  asUser: SupabaseClient,
  asService: SupabaseClient,
  admins: AdminRow[],
  body: Record<string, unknown>,
): Promise<Response> {
  const userId = text(body.user_id, 36)
  if (!UUID.test(userId)) {
    return failure('malformed_request', 'Choose an admin account.')
  }

  const target = admins.find((row) => row && row.user_id === userId)
  const targetEmail = typeof target?.email === 'string' ? target.email.trim() : ''
  if (!target || !isEmail(targetEmail)) {
    return failure('not_found', 'That account is not an admin.', 404)
  }

  const redirectTo = resolveResetRedirect()
  const { error } = await asUser.auth.resetPasswordForEmail(
    targetEmail,
    redirectTo ? { redirectTo } : undefined,
  )
  if (error) {
    return failure('unexpected', 'The password reset email could not be sent.', 500)
  }

  const { data: callerAuth } = await asUser.auth.getUser()
  if (callerAuth?.user?.id) {
    await asService
      .from('platform_admin_events')
      .insert({
        actor_id: callerAuth.user.id,
        event_type: 'admin_reset_email_sent',
        target_user_id: userId,
      })
      .then(({ error: auditError }) => {
        if (auditError) console.error('platform-admins audit log failed')
      })
  }

  return json({ ok: true })
}

const OPERATIONAL_STORAGE_BUCKETS = [
  'vehicle-photos',
  'vehicle-documents',
  'customer-documents',
  'rental-documents',
  'expense-receipts',
  'financing-documents',
] as const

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

async function wipeAgencyData(
  asUser: SupabaseClient,
  asService: SupabaseClient,
  body: Record<string, unknown>,
): Promise<Response> {
  const organizationId = text(body.organization_id, 36)
  if (!UUID.test(organizationId)) {
    return failure('malformed_request', 'Choose an agency to wipe.')
  }

  const { data: org, error: orgError } = await asService
    .from('organizations')
    .select('id')
    .eq('id', organizationId)
    .maybeSingle()

  if (orgError) {
    return failure('unexpected', 'Could not verify the agency before wiping.', 500)
  }
  if (!org) {
    return failure('not_found', 'Agency not found.', 404)
  }

  let storageRemoved = 0
  for (const bucket of OPERATIONAL_STORAGE_BUCKETS) {
    const paths = await listPrefixPaths(asService, bucket, organizationId)
    for (let i = 0; i < paths.length; i += 100) {
      const batch = paths.slice(i, i + 100)
      const { error } = await asService.storage.from(bucket).remove(batch)
      if (error) {
        return failure('unexpected', 'Agency files could not be cleared cleanly.', 500)
      }
      storageRemoved += batch.length
    }
  }

  const { data, error } = await asUser.rpc('platform_wipe_agency_data', {
    p_organization_id: organizationId,
  })
  if (error) {
    return failure(
      'unexpected',
      sanitizeRpcMessage(error, 'Agency operational data could not be wiped.'),
      500,
    )
  }

  return json({ ok: true, summary: data, storage_removed: storageRemoved })
}

async function removeAdmin(
  asUser: SupabaseClient,
  asService: SupabaseClient,
  body: Record<string, unknown>,
): Promise<Response> {
  const userId = text(body.user_id, 36)
  if (!UUID.test(userId)) {
    return failure('malformed_request', 'Choose an admin account.')
  }

  const revoked = await asUser.rpc('platform_revoke_operator', { p_user_id: userId })
  if (revoked.error) {
    return failure(
      'permission_denied',
      sanitizeRpcMessage(revoked.error, 'That admin account could not be removed.'),
      403,
    )
  }

  const deleted = await asService.auth.admin.deleteUser(userId)
  if (deleted.error) {
    return failure(
      'unexpected',
      'That person can no longer sign in as an admin, but the sign-in itself could not be deleted.',
      500,
    )
  }

  return json({ ok: true })
}

const OPERATIONAL_STORAGE_BUCKETS = [
  'vehicle-photos',
  'vehicle-documents',
  'customer-documents',
  'rental-documents',
  'expense-receipts',
  'financing-documents',
] as const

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

async function wipeAgencyData(
  asUser: SupabaseClient,
  asService: SupabaseClient,
  body: Record<string, unknown>,
): Promise<Response> {
  const organizationId = text(body.organization_id, 36)
  if (!UUID.test(organizationId)) {
    return failure('malformed_request', 'Choose an agency to wipe.')
  }

  const { data: org, error: orgError } = await asService
    .from('organizations')
    .select('id')
    .eq('id', organizationId)
    .maybeSingle()

  if (orgError) {
    return failure('unexpected', 'Could not verify the agency before wiping.', 500)
  }
  if (!org) {
    return failure('not_found', 'Agency not found.', 404)
  }

  let storageRemoved = 0
  for (const bucket of OPERATIONAL_STORAGE_BUCKETS) {
    const paths = await listPrefixPaths(asService, bucket, organizationId)
    for (let i = 0; i < paths.length; i += 100) {
      const batch = paths.slice(i, i + 100)
      const { error } = await asService.storage.from(bucket).remove(batch)
      if (error) {
        return failure('unexpected', 'Agency files could not be cleared cleanly.', 500)
      }
      storageRemoved += batch.length
    }
  }

  const { data, error } = await asUser.rpc('platform_wipe_agency_data', {
    p_organization_id: organizationId,
  })
  if (error) {
    return failure(
      'unexpected',
      sanitizeRpcMessage(error, 'Agency operational data could not be wiped.'),
      500,
    )
  }

  return json({ ok: true, summary: data, storage_removed: storageRemoved })
}
