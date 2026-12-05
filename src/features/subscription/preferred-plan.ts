const PREFERRED_PLAN_KEY = 'ztrack:onboarding:preferred-plan'

/** Remembers a plan clicked on the pricing page across sign-up / email confirmation. */
export function rememberPreferredPlan(planId: string): void {
  try {
    window.sessionStorage.setItem(PREFERRED_PLAN_KEY, planId)
  } catch {
    // Ignore storage restrictions.
  }
}

export function readPreferredPlan(): string | null {
  try {
    return window.sessionStorage.getItem(PREFERRED_PLAN_KEY)
  } catch {
    return null
  }
}

export function clearPreferredPlan(): void {
  try {
    window.sessionStorage.removeItem(PREFERRED_PLAN_KEY)
  } catch {
    // Ignore storage restrictions.
  }
}
