/**
 * Remembers which agency a user was last working in.
 *
 * This is an interface preference, not application data — the authoritative
 * membership list always comes from the database, and a stale or tampered value
 * here can only ever select an agency the user already has access to.
 */
const selectionStorageKey = (userId: string) => `ztrack.workspace.${userId}`

export function readStoredSelection(userId: string): string | null {
  try {
    return window.localStorage.getItem(selectionStorageKey(userId))
  } catch {
    return null
  }
}

/**
 * Records which agency to open next time.
 *
 * Exported because accepting an invitation happens outside the provider — the
 * person may have had no membership at all a moment earlier — and landing them
 * in the agency they just joined rather than in whichever one sorts first is the
 * difference between an invitation working and an invitation appearing not to.
 */
export function rememberWorkspaceSelection(userId: string, organizationId: string): void {
  try {
    window.localStorage.setItem(selectionStorageKey(userId), organizationId)
  } catch {
    // Private browsing or a full quota — the selection simply is not remembered.
  }
}
