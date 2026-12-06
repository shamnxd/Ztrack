import { Lock } from 'lucide-react'
import type { ReactNode } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'

import { ErrorState } from '@/components/feedback/ErrorState'
import { FullPageLoader } from '@/components/feedback/FullPageLoader'
import { Button, ButtonLink, EmptyState } from '@/components/ui'
import { useAuth } from '@/features/auth/auth-context'
import { useSignInGate } from '@/features/auth/sign-in-gate'
import { usePlatformOperator } from '@/features/platform/queries'
import {
  PLAN_FEATURES,
  type PlanFeatureKey,
  isPlanFeatureEnabled,
} from '@/features/subscription/features'
import { WorkspaceProvider } from '@/features/workspace/WorkspaceProvider'
import { useWorkspace } from '@/features/workspace/workspace-context'
import type { Permission } from '@/lib/authz/permissions'
import { can } from '@/lib/authz/permissions'
import { AppError } from '@/lib/supabase/errors'

import { paths } from './paths'

/**
 * Requires a session — except at the root path, which a signed-out visitor is
 * shown the public marketing page for instead of being bounced to sign-in.
 *
 * While the session is being restored the guard renders a loader rather than
 * redirecting — otherwise every page reload would bounce a signed-in user
 * through the sign-in screen before the stored session resolves.
 *
 * This is a navigation control, not a security control. The data behind any
 * route is protected by Row Level Security; a user who forces their way to a
 * URL sees an empty screen, never another agency's records.
 */
export function RequireAuth({ publicHome }: { publicHome?: ReactNode } = {}) {
  const { status } = useAuth()
  const location = useLocation()

  if (status === 'loading') return <FullPageLoader label="Restoring your session" />

  if (status === 'unauthenticated') {
    if (location.pathname === paths.admin || location.pathname.startsWith(`${paths.admin}/`)) {
      return <Navigate to={paths.adminLogin} replace />
    }
    // `paths.overview` ('/') is the one route with a real page to show a
    // signed-out visitor. Every other path still bounces to sign-in — this is
    // the only branch in this guard, not a general public/authenticated router.
    if (publicHome && location.pathname === paths.overview) {
      return <>{publicHome}</>
    }
    return (
      <Navigate to={paths.signIn} state={{ from: location.pathname + location.search }} replace />
    )
  }

  return <Outlet />
}

/**
 * Keeps a signed-in user away from the sign-in and sign-up screens.
 *
 * An admin who opens an agency sign-in screen is sent to the admin dashboard.
 * An agency member is sent to their own dashboard.
 */
export function RequireAnonymous() {
  const { status } = useAuth()
  const operator = usePlatformOperator()
  const signInGate = useSignInGate()

  if (status === 'loading') return <FullPageLoader />
  if (status === 'authenticated') {
    // The agency form is still checking the account. Leave it mounted so an
    // admin password can be rejected instead of opening the admin area.
    if (signInGate === 'agency') return <Outlet />
    if (operator.isLoading) return <FullPageLoader />
    if (operator.isError) return <OperatorCheckError operator={operator} />
    return <Navigate to={operator.data ? paths.admin : paths.overview} replace />
  }

  return <Outlet />
}

/**
 * The admin area. Anyone who is not the admin account is sent to the agency
 * dashboard. A signed-out visitor never reaches this guard: `RequireAuth`
 * sends them to the admin sign-in page first.
 */
export function RequirePlatformAdmin() {
  const operator = usePlatformOperator()

  if (operator.isLoading) return <FullPageLoader label="Checking access" />

  if (operator.isError) return <OperatorCheckError operator={operator} />

  if (!operator.data) return <Navigate to={paths.overview} replace />

  return <Outlet />
}

/** Loads the user's agencies for everything below it. */
export function WithWorkspace() {
  return (
    <WorkspaceProvider>
      <Outlet />
    </WorkspaceProvider>
  )
}

/**
 * Requires an active agency.
 *
 * A signed-in user with no membership is sent to onboarding — the case that
 * arises when agency provisioning could not complete during sign-up, or after
 * being removed from the last agency they belonged to.
 */
export function RequireOrganization() {
  const { signOut } = useAuth()
  const { pathname } = useLocation()
  const { status, error, refresh, role, planSelected, isSubscriptionExpired } = useWorkspace()
  const operator = usePlatformOperator()

  if (status === 'loading' || operator.isLoading) {
    return <FullPageLoader label="Loading your agency" />
  }

  if (operator.isError) return <OperatorCheckError operator={operator} />

  if (operator.data) return <Navigate to={paths.admin} replace />

  if (status === 'error') {
    return (
      <div className="bg-canvas flex min-h-dvh items-center justify-center px-4">
        <ErrorState
          error={error}
          title="Your agency could not be loaded"
          onRetry={() => void refresh()}
        />
      </div>
    )
  }

  if (status === 'no-organization') return <Navigate to={paths.createAgency} replace />

  if (planSelected === false) {
    if (role === 'owner') return <Navigate to={paths.selectPlan} replace />

    return (
      <div className="bg-canvas flex min-h-dvh items-center justify-center px-4">
        <ErrorState
          title="Agency setup is incomplete"
          error={
            new AppError(
              'permission',
              'The agency owner must select a subscription plan before opening this workspace.',
            )
          }
          onRetry={() => void refresh()}
        />
      </div>
    )
  }

  if (isSubscriptionExpired) {
    const allowedWhileExpired = pathname === paths.billing || pathname === paths.support
    if (role === 'owner') {
      if (!allowedWhileExpired) {
        return <Navigate to={paths.billing} replace />
      }
      return <Outlet />
    }

    return (
      <div className="bg-canvas flex min-h-dvh items-center justify-center px-4">
        <div className="w-full max-w-md space-y-4">
          <EmptyState
            icon={Lock}
            title="Subscription expired"
            description="Your agency’s subscription has expired or payment stopped. Ask your agency owner to renew or choose an active plan on Billing to restore access."
            action={
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button variant="primary" size="sm" onClick={() => void refresh()}>
                  Check again
                </Button>
                <Button variant="secondary" size="sm" onClick={() => void signOut()}>
                  Sign out
                </Button>
              </div>
            }
          />
        </div>
      </div>
    )
  }

  return <Outlet />
}

/**
 * Allows only an agency owner whose new workspace has not selected a plan yet.
 * Once a plan is selected (or for non-owners / users without an agency), redirects
 * to the appropriate route.
 */
export function RequirePlanPending() {
  const { status, error, refresh, role, planSelected } = useWorkspace()
  const operator = usePlatformOperator()

  if (status === 'loading' || operator.isLoading) {
    return <FullPageLoader label="Loading your agency" />
  }

  if (operator.isError) return <OperatorCheckError operator={operator} />

  if (operator.data) return <Navigate to={paths.admin} replace />

  if (status === 'error') {
    return (
      <div className="bg-canvas flex min-h-dvh items-center justify-center px-4">
        <ErrorState
          error={error}
          title="Your agency could not be loaded"
          onRetry={() => void refresh()}
        />
      </div>
    )
  }

  if (status === 'no-organization') return <Navigate to={paths.createAgency} replace />

  if (planSelected !== false || role !== 'owner') {
    return <Navigate to={paths.overview} replace />
  }

  return <Outlet />
}

/** Sends a user who already has an agency away from onboarding. */
export function RequireNoOrganization() {
  const { status, role, planSelected } = useWorkspace()
  const operator = usePlatformOperator()

  if (status === 'loading' || operator.isLoading) return <FullPageLoader />
  if (operator.isError) return <OperatorCheckError operator={operator} />
  if (operator.data) return <Navigate to={paths.admin} replace />
  if (status === 'ready') {
    if (planSelected === false && role === 'owner') {
      return <Navigate to={paths.selectPlan} replace />
    }
    return <Navigate to={paths.overview} replace />
  }

  return <Outlet />
}

function OperatorCheckError({
  operator,
}: {
  operator: { error: unknown; refetch: () => Promise<unknown> }
}) {
  return (
    <div className="bg-canvas flex min-h-dvh items-center justify-center px-4">
      <ErrorState
        error={operator.error}
        title="Access could not be checked"
        onRetry={() => void operator.refetch()}
      />
    </div>
  )
}

/**
 * Gates a route on a role.
 *
 * Mirrors the RLS policy that governs the same data. Reaching the route without
 * the role would produce an empty or failing screen anyway; this turns that into
 * a clear message.
 */
export function RequirePermission({ permission }: { permission: Permission }) {
  const { role } = useWorkspace()

  if (!can(role, permission)) {
    return (
      <ErrorState
        title="You do not have access to this section"
        error={
          new AppError(
            'permission',
            'Ask an owner or administrator of your agency to grant you access.',
          )
        }
      />
    )
  }

  return <Outlet />
}

/**
 * Gates a module route on the agency's active subscription plan.
 */
export function RequirePlanFeature({ feature }: { feature: PlanFeatureKey }) {
  const { planLimits, role } = useWorkspace()

  if (isPlanFeatureEnabled(planLimits, feature)) {
    return <Outlet />
  }

  const label = PLAN_FEATURES.find((entry) => entry.key === feature)?.label ?? 'This feature'
  const canManageBilling = can(role, 'billing.manage')

  return (
    <EmptyState
      icon={Lock}
      title={`${label} is not included in your plan`}
      description={
        canManageBilling
          ? `Upgrade your subscription plan on Billing to enable ${label.toLowerCase()}.`
          : `Ask your agency owner to upgrade the subscription plan to enable ${label.toLowerCase()}.`
      }
      action={
        canManageBilling ? (
          <ButtonLink to={paths.billing} variant="primary" size="sm">
            View plans &amp; upgrade
          </ButtonLink>
        ) : undefined
      }
    />
  )
}
