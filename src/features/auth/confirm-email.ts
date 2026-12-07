const PENDING_CONFIRM_EMAIL_KEY = 'ztrack.pending_confirm_email'

export function rememberPendingConfirmEmail(email: string): void {
  const normalized = email.trim()
  if (!normalized) return
  try {
    window.sessionStorage.setItem(PENDING_CONFIRM_EMAIL_KEY, normalized)
  } catch {
    // Session storage may be unavailable in restricted contexts.
  }
}

export function readPendingConfirmEmail(): string | null {
  try {
    const value = window.sessionStorage.getItem(PENDING_CONFIRM_EMAIL_KEY)
    return value?.trim() || null
  } catch {
    return null
  }
}

export function clearPendingConfirmEmail(): void {
  try {
    window.sessionStorage.removeItem(PENDING_CONFIRM_EMAIL_KEY)
  } catch {
    // Session storage may be unavailable in restricted contexts.
  }
}
