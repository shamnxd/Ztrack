/**
 * Sanitizes database RPC errors before returning them from Edge Functions.
 *
 * Only explicitly known domain messages raised by our SQL functions are
 * forwarded; raw Postgres internals (table/column names, constraint text, RLS
 * details) are replaced with a generic message for the SQLSTATE.
 */

const SAFE_RPC_PATTERNS: readonly RegExp[] = [
  /^Authentication required\.$/i,
  /^Only the admin account can do this\.$/i,
  /^An agency account cannot (open the admin area|become an admin|become the admin)\.$/i,
  /^That account does not exist\.$/i,
  /^That account is not an admin\.$/i,
  /^You cannot remove your own admin account\.$/i,
  /^The last admin account cannot be removed\.$/i,
  /^Not a member of this organization\.$/i,
  /^Only the agency owner can manage the subscription\.$/i,
  /^That agency does not exist\.$/i,
  /^That plan does not exist\.$/i,
  /^Choose an active plan\.$/i,
  /^Choose a subscription status\.$/i,
  /^Ownership is transferred, not invited\.$/i,
  /^You cannot invite somebody as /i,
  /^An email address is required\.$/i,
  /^That is not a valid email address\.$/i,
  /^This agency has sent a lot of invitations in the last hour\. Try again shortly\.$/i,
  /^That invitation was issued moments ago\. Try again shortly\.$/i,
  /^That invitation was not found\.$/i,
  /^You cannot resend an invitation for /i,
  /^That invitation has already been accepted\.$/i,
  /^That invitation was revoked\. Invite the person again to send a new one\.$/i,
  /^That invitation was sent moments ago\. Try again shortly\.$/i,
]

const FALLBACK_BY_CODE: Readonly<Record<string, string>> = {
  '42501': 'You do not have permission to do that.',
  P0002: 'That record could not be found.',
  '55006': 'Too many requests. Try again shortly.',
  '22004': 'A required value was missing.',
  '22023': 'One of the values entered is not valid.',
  '23505': 'That record already exists.',
}

export function sanitizeRpcMessage(
  error: { code?: string; message?: string },
  fallback: string,
): string {
  const message = typeof error.message === 'string' ? error.message.trim() : ''
  if (message !== '' && SAFE_RPC_PATTERNS.some((pattern) => pattern.test(message))) {
    return message
  }
  if (error.code && FALLBACK_BY_CODE[error.code]) {
    return FALLBACK_BY_CODE[error.code]!
  }
  return fallback
}
