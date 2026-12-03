/**
 * Invitation email delivery.
 *
 * Membership truth and email transport are kept apart on purpose. An invitation
 * existing in the database and a message reaching somebody's inbox are two
 * different facts, and a system that treats them as one produces the worst
 * failure this module has: a Team page that says "Invitation sent" while nothing
 * left the building and a colleague waits for an email that was never written.
 *
 * So this module knows nothing about memberships. It takes an already-created
 * invitation, tries to hand a message to a provider, and reports exactly what it
 * observed — which is never "delivered", because no email API can tell you that.
 * `accepted_by_provider` means an HTTP call returned success. Whether the
 * message reached an inbox, a spam folder or a bounce is not something this
 * system sees, and it does not claim to.
 *
 * If no provider is configured the invitation is still perfectly valid; the
 * caller is told `not_configured` and can fall back to handing the person a
 * one-time link by whatever means they already use.
 */

/** Mirrors public.invitation_delivery. */
export type DeliveryState =
  'pending' | 'accepted_by_provider' | 'failed' | 'manual_link' | 'not_configured'

export interface DeliveryOutcome {
  readonly state: DeliveryState
  /** A short, human-readable category. Never a provider payload, never a key. */
  readonly detail: string
}

export interface InvitationMessage {
  readonly to: string
  readonly organizationName: string
  readonly inviterName: string
  readonly roleLabel: string
  readonly acceptUrl: string
  readonly expiresAt: string
  readonly locale: string
}

/**
 * HTML escaping.
 *
 * An agency name, a person's name and an email local part are all text somebody
 * typed. Interpolating them into an HTML email unescaped means an agency called
 * `<img onerror=...>` writes markup into a message this product signs its name
 * to, and into whatever webmail client renders it.
 */
export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

/**
 * Validates the configured application origin.
 *
 * The destination of an invitation link is never taken from a request. A `Host`
 * or `Origin` header is chosen by whoever is calling, and honouring one would
 * turn every invitation email this product sends into an open redirect carrying
 * a bearer token. It comes from server configuration, and it has to look like an
 * origin and nothing more.
 */
export function resolveAppOrigin(raw: string | undefined): URL | null {
  if (!raw) return null

  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    return null
  }

  const isLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1'
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocal)) return null
  // `https://user:pass@evil.example@real.example` and friends.
  if (url.username || url.password) return null
  if (url.search || url.hash) return null

  return url
}

/**
 * The acceptance link.
 *
 * The token lives in the FRAGMENT, not the query string. A fragment is never
 * sent to a server, so it stays out of access logs, out of any proxy in front of
 * the application, and out of the Referer header of anything the page loads. The
 * application reads it, strips it from the address bar and keeps it in memory
 * for the length of the acceptance.
 */
export function buildAcceptUrl(origin: URL, token: string): string {
  const url = new URL('/accept-invite', origin)
  url.hash = `token=${encodeURIComponent(token)}`
  return url.toString()
}

function renderHtml(message: InvitationMessage): string {
  const agency = escapeHtml(message.organizationName)
  const inviter = escapeHtml(message.inviterName)
  const role = escapeHtml(message.roleLabel)
  const expires = escapeHtml(message.expiresAt)
  const href = escapeHtml(message.acceptUrl)

  /*
   * Deliberately plain. No customer names, no figures, no internal identifiers,
   * no mention of any other agency — an invitation email is read before anybody
   * has agreed to anything, and often by a webmail client that will forward it.
   */
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <meta name="color-scheme" content="light" />
    <title>Join ${agency} on Ztrack</title>
  </head>
  <body style="margin:0;padding:0;background-color:#f2f2f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1c1c1e;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">
      You have been invited to join ${agency} on Ztrack as ${role}.
    </div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f2f2f7;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:540px;background-color:#ffffff;border:1px solid #e5e5ea;border-radius:14px;overflow:hidden;">
            <tr>
              <td style="padding:24px 32px 18px 32px;border-bottom:1px solid #f2f2f7;">
                <table role="presentation" cellpadding="0" cellspacing="0">
                  <tr>
                    <td style="background-color:#0071e3;color:#ffffff;font-size:13px;font-weight:700;letter-spacing:0.04em;padding:5px 10px;border-radius:7px;">
                      ZTRACK
                    </td>
                    <td style="padding-left:10px;font-size:13px;color:#636366;">
                      Vehicle Rental Management
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:28px 32px 24px 32px;">
                <h1 style="margin:0 0 12px 0;font-size:20px;line-height:28px;font-weight:700;color:#1c1c1e;">
                  Join ${agency} on Ztrack
                </h1>
                <p style="margin:0 0 14px 0;font-size:15px;line-height:23px;color:#3a3a3c;">
                  ${inviter ? `${inviter} has invited you` : 'You have been invited'} to join <strong>${agency}</strong> on Ztrack as <strong>${role}</strong>.
                </p>
                <p style="margin:0 0 16px 0;font-size:14px;line-height:22px;color:#636366;">
                  Ztrack is the platform ${agency} uses to run its fleet, contracts, and finances.
                </p>
                <table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0;">
                  <tr>
                    <td align="center" style="border-radius:9px;background-color:#0071e3;">
                      <a href="${href}" style="display:inline-block;padding:12px 24px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:9px;">
                        Join ${agency}
                      </a>
                    </td>
                  </tr>
                </table>
                <p style="margin:0;font-size:13px;line-height:20px;color:#636366;">
                  This invitation expires on ${expires}. If you were not expecting it, you can safely ignore this message — nothing happens until you accept.
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:18px 32px 24px 32px;background-color:#f9f9fb;border-top:1px solid #e5e5ea;">
                <p style="margin:0 0 10px 0;font-size:12px;line-height:18px;color:#86868b;word-break:break-all;">
                  If the button does not work, copy and open this link:<br />
                  <a href="${href}" style="color:#0071e3;text-decoration:underline;">${href}</a>
                </p>
                <p style="margin:0;font-size:12px;line-height:18px;color:#86868b;">
                  Sent by Ztrack &middot; ZKQY Technologies &middot; ztrack.zkqy.in
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`
}

function renderText(message: InvitationMessage): string {
  const opener = message.inviterName
    ? `${message.inviterName} has invited you`
    : 'You have been invited'
  return [
    `${opener} to join ${message.organizationName} on Ztrack as ${message.roleLabel}.`,
    '',
    'Open this link to accept:',
    message.acceptUrl,
    '',
    `This invitation expires on ${message.expiresAt}.`,
    'If you were not expecting it you can ignore this message — nothing happens until you accept.',
  ].join('\n')
}

export interface EmailTransportConfig {
  readonly provider: string | undefined
  readonly apiKey?: string | undefined
  readonly from: string | undefined
  readonly smtpHost?: string | undefined
  readonly smtpPort?: number | undefined
  readonly smtpUser?: string | undefined
  readonly smtpPass?: string | undefined
}

export interface SmtpPayload {
  readonly host: string
  readonly port: number
  readonly user: string
  readonly pass: string
  readonly envelopeFrom: string
  readonly envelopeTo: string
  readonly rawMessage: string
}

export type SmtpSender = (payload: SmtpPayload) => Promise<void>

interface DenoConnLike {
  read(p: Uint8Array): Promise<number | null>
  write(p: Uint8Array): Promise<number>
  close(): void
}

interface DenoGlobalLike {
  connect(opts: { hostname: string; port: number }): Promise<DenoConnLike>
  connectTls(opts: { hostname: string; port: number }): Promise<DenoConnLike>
  startTls(conn: DenoConnLike, opts: { hostname: string }): Promise<DenoConnLike>
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim()
}

function extractAddress(value: string): string {
  const match = value.match(/<([^<>\s]+@[^<>\s]+)>/)
  const addr = (match?.[1] ?? value).trim()
  return sanitizeHeaderValue(addr)
}

function encodeBase64Utf8(value: string): string {
  const bytes = new TextEncoder().encode(value)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function buildSmtpMimeMessage(message: InvitationMessage, fromHeader: string): string {
  const boundary = `ztrack-${crypto.randomUUID().replaceAll('-', '')}`
  const safeFrom = sanitizeHeaderValue(fromHeader)
  const safeTo = sanitizeHeaderValue(message.to)
  const safeSubject = sanitizeHeaderValue(`Join ${message.organizationName} on Ztrack`)
  const domain = extractAddress(safeFrom).split('@')[1] || 'ztrack.local'
  const messageId = `<${crypto.randomUUID()}@${domain}>`

  const rawBody = [
    `From: ${safeFrom}`,
    `To: ${safeTo}`,
    `Subject: ${safeSubject}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: ${messageId}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    renderText(message),
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset=UTF-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    renderHtml(message),
    '',
    `--${boundary}--`,
    '',
  ].join('\r\n')

  // RFC 5321 transparency: double any leading dot on a line.
  return rawBody.replaceAll('\r\n.', '\r\n..')
}

async function readSmtpResponse(
  conn: DenoConnLike,
  decoder: TextDecoder,
  state: { buf: string },
): Promise<{ code: number }> {
  while (true) {
    const lines = state.buf.split('\r\n')
    for (let i = 0; i < lines.length - 1; i += 1) {
      const line = lines[i] ?? ''
      if (/^\d{3} /.test(line)) {
        state.buf = lines.slice(i + 1).join('\r\n')
        return { code: Number.parseInt(line.slice(0, 3), 10) }
      }
      if (/^\d{3}$/.test(line)) {
        state.buf = lines.slice(i + 1).join('\r\n')
        return { code: Number.parseInt(line, 10) }
      }
    }
    const chunk = new Uint8Array(4096)
    const n = await conn.read(chunk)
    if (n === null) throw new Error('SMTP_EOF')
    state.buf += decoder.decode(chunk.subarray(0, n), { stream: true })
  }
}

async function writeAll(conn: DenoConnLike, text: string): Promise<void> {
  const bytes = new TextEncoder().encode(text)
  let offset = 0
  while (offset < bytes.length) {
    offset += await conn.write(bytes.subarray(offset))
  }
}

async function defaultSendSmtp(payload: SmtpPayload): Promise<void> {
  const deno = (globalThis as { Deno?: DenoGlobalLike }).Deno
  if (!deno) throw new Error('SMTP_UNSUPPORTED_RUNTIME')

  const decoder = new TextDecoder()
  const state = { buf: '' }
  let conn =
    payload.port === 465
      ? await deno.connectTls({ hostname: payload.host, port: payload.port })
      : await deno.connect({ hostname: payload.host, port: payload.port })

  const expectCode = async (expected: number[]): Promise<void> => {
    const res = await readSmtpResponse(conn, decoder, state)
    if (!expected.includes(res.code)) {
      throw new Error(`SMTP_STATUS_${res.code}`)
    }
  }

  try {
    await expectCode([220])
    const ehloHost = extractAddress(payload.envelopeFrom).split('@')[1] || 'localhost'
    await writeAll(conn, `EHLO ${ehloHost}\r\n`)
    await expectCode([250])

    if (payload.port !== 465) {
      await writeAll(conn, 'STARTTLS\r\n')
      await expectCode([220])
      conn = await deno.startTls(conn, { hostname: payload.host })
      state.buf = ''
      await writeAll(conn, `EHLO ${ehloHost}\r\n`)
      await expectCode([250])
    }

    await writeAll(conn, 'AUTH LOGIN\r\n')
    await expectCode([334])
    await writeAll(conn, `${encodeBase64Utf8(payload.user)}\r\n`)
    await expectCode([334])
    await writeAll(conn, `${encodeBase64Utf8(payload.pass)}\r\n`)
    await expectCode([235])

    await writeAll(conn, `MAIL FROM:<${payload.envelopeFrom}>\r\n`)
    await expectCode([250])
    await writeAll(conn, `RCPT TO:<${payload.envelopeTo}>\r\n`)
    await expectCode([250, 251])
    await writeAll(conn, 'DATA\r\n')
    await expectCode([354])
    await writeAll(conn, `${payload.rawMessage}\r\n.\r\n`)
    await expectCode([250])
    await writeAll(conn, 'QUIT\r\n')
  } finally {
    try {
      conn.close()
    } catch {
      // Ignore socket close failures on teardown.
    }
  }
}

/**
 * Sends the message, if a provider is configured.
 *
 * Supports `resend` (HTTP API) and `smtp` (TLS/STARTTLS). Configuration is
 * passed in rather than read from the environment, so every branch can be
 * exercised in unit tests without sending real mail.
 */
export async function deliverInvitation(
  message: InvitationMessage,
  config: EmailTransportConfig,
  send: typeof fetch = fetch,
  sendSmtp: SmtpSender = defaultSendSmtp,
): Promise<DeliveryOutcome> {
  const provider = (config.provider ?? '').trim().toLowerCase()
  const apiKey = config.apiKey
  const from = config.from

  if (!provider || provider === 'none') {
    return {
      state: 'not_configured',
      detail: 'No email provider is configured for this project.',
    }
  }

  if (provider === 'smtp') {
    const host = (config.smtpHost ?? '').trim()
    const port = config.smtpPort ?? 587
    const user = (config.smtpUser ?? '').trim()
    const pass = config.smtpPass ?? ''
    if (!host || !user || !pass || !from || !Number.isFinite(port)) {
      return {
        state: 'failed',
        detail: 'The SMTP provider is named but host, credentials, or sender address is missing.',
      }
    }
    const envelopeFrom = extractAddress(from)
    const envelopeTo = extractAddress(message.to)
    if (!envelopeFrom.includes('@') || !envelopeTo.includes('@')) {
      return { state: 'failed', detail: 'Invalid sender or recipient email address.' }
    }
    try {
      await sendSmtp({
        host,
        port,
        user,
        pass,
        envelopeFrom,
        envelopeTo,
        rawMessage: buildSmtpMimeMessage(message, from),
      })
    } catch (error) {
      const code =
        error instanceof Error ? (error.message.match(/^SMTP_STATUS_(\d{3})\b/)?.[1] ?? null) : null
      return {
        state: 'failed',
        detail: code
          ? `The email server refused the message (SMTP ${code}).`
          : 'The email server could not be reached.',
      }
    }
    return {
      state: 'accepted_by_provider',
      detail: 'The email provider accepted the message. Receipt is not confirmed.',
    }
  }


  if (provider !== 'resend') {
    return { state: 'failed', detail: `Unsupported email provider: ${provider}.` }
  }
  if (!apiKey || !from) {
    return {
      state: 'failed',
      detail: 'The email provider is named but its API key or sender address is missing.',
    }
  }

  let response: Response
  try {
    response = await send('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [message.to],
        subject: `Join ${message.organizationName} on Ztrack`,
        html: renderHtml(message),
        text: renderText(message),
      }),
    })
  } catch {
    // Deliberately not including the error: a fetch failure can carry the
    // request it was made with, and that request carried the link.
    return { state: 'failed', detail: 'The email provider could not be reached.' }
  }

  if (!response.ok) {
    /*
     * A status and nothing else. A provider's error body echoes the request in
     * several common cases, and the request contains the invitation link.
     */
    return {
      state: 'failed',
      detail:
        response.status === 429
          ? 'The email provider is rate limiting this project. Try again shortly.'
          : `The email provider refused the message (HTTP ${response.status}).`,
    }
  }

  return {
    state: 'accepted_by_provider',
    // Said precisely, because the Team page repeats it to an administrator who
    // is deciding whether to chase somebody up.
    detail: 'The email provider accepted the message. Receipt is not confirmed.',
  }
}
