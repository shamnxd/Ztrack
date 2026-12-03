import { useSyncExternalStore } from 'react'

/**
 * Set while a sign-in form is deciding whether the account belongs on that
 * page. The anonymous-route guard leaves the form mounted until the decision
 * is made, so a rejected account can be signed out and shown an error instead
 * of being redirected into the other area.
 */
type SignInGate = 'agency' | null

let gate: SignInGate = null
const listeners = new Set<() => void>()

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useSignInGate(): SignInGate {
  return useSyncExternalStore(
    subscribe,
    () => gate,
    () => gate,
  )
}

export function setSignInGate(next: SignInGate): void {
  if (gate === next) return
  gate = next
  for (const listener of listeners) listener()
}
