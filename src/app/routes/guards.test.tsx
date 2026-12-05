import { render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { AuthContext, type AuthContextValue, type AuthStatus } from '@/features/auth/auth-context'
import { setSignInGate } from '@/features/auth/sign-in-gate'
import {
  WorkspaceContext,
  type WorkspaceContextValue,
  type WorkspaceStatus,
} from '@/features/workspace/workspace-context'
import type { OrgRole } from '@/types/database'

import {
  RequireAnonymous,
  RequireAuth,
  RequireNoOrganization,
  RequireOrganization,
  RequirePermission,
  RequirePlanFeature,
  RequirePlanPending,
  RequirePlatformAdmin,
} from './guards'
import { paths } from './paths'
import type { PlanLimits } from '@/types/database'

type OperatorQuery = {
  data: boolean | undefined
  isLoading: boolean
  isError: boolean
  error: Error | null
  refetch: () => Promise<void>
}

const { operatorState } = vi.hoisted(() => {
  const state: OperatorQuery = {
    data: false,
    isLoading: false,
    isError: false,
    error: null,
    refetch: () => Promise.resolve(),
  }
  return { operatorState: state }
})

vi.mock('@/features/platform/queries', () => ({
  usePlatformOperator: () => operatorState,
}))

function authValue(status: AuthStatus): AuthContextValue {
  return {
    status,
    session: null,
    user: status === 'authenticated' ? ({ id: 'user-1' } as AuthContextValue['user']) : null,
    isRecoverySession: false,
    signOut: () => Promise.resolve(),
  }
}

function workspaceValue(
  status: WorkspaceStatus,
  role: OrgRole | null = 'staff',
  planSelected = true,
  planLimits: PlanLimits = {},
): WorkspaceContextValue {
  return {
    status,
    memberships: [],
    organization: null,
    membership: null,
    role,
    planSelected,
    planLimits,
    error: null,
    switchOrganization: () => undefined,
    refresh: () => Promise.resolve(),
  }
}

beforeEach(() => {
  operatorState.data = false
  operatorState.isLoading = false
  operatorState.isError = false
})

function renderRoutes(options: {
  initialPath: string
  auth: AuthStatus
  workspace?: WorkspaceStatus
  role?: OrgRole | null
  planSelected?: boolean
  planLimits?: PlanLimits
  children: ReactNode
}) {
  return render(
    <AuthContext.Provider value={authValue(options.auth)}>
      <WorkspaceContext.Provider
        value={workspaceValue(
          options.workspace ?? 'ready',
          options.role ?? 'staff',
          options.planSelected ?? true,
          options.planLimits ?? {},
        )}
      >
        <MemoryRouter initialEntries={[options.initialPath]}>
          <Routes>
            {options.children}
            <Route path={paths.signIn} element={<p>Sign in screen</p>} />
            <Route path={paths.createAgency} element={<p>Create agency screen</p>} />
            <Route path={paths.selectPlan} element={<p>Select plan screen</p>} />
          </Routes>
        </MemoryRouter>
      </WorkspaceContext.Provider>
    </AuthContext.Provider>,
  )
}

describe('RequireAuth', () => {
  it('renders the protected page for a signed-in user', () => {
    renderRoutes({
      initialPath: '/protected',
      auth: 'authenticated',
      children: (
        <Route element={<RequireAuth />}>
          <Route path="/protected" element={<p>Protected content</p>} />
        </Route>
      ),
    })

    expect(screen.getByText('Protected content')).toBeInTheDocument()
  })

  it('sends a signed-out visitor from any admin page to the admin sign-in', () => {
    renderRoutes({
      initialPath: paths.adminAccounts,
      auth: 'unauthenticated',
      children: (
        <>
          <Route element={<RequireAuth />}>
            <Route path={paths.adminAccounts} element={<p>Admin accounts</p>} />
          </Route>
          <Route path={paths.adminLogin} element={<p>Admin sign in</p>} />
        </>
      ),
    })

    expect(screen.getByText('Admin sign in')).toBeInTheDocument()
    expect(screen.queryByText('Admin accounts')).not.toBeInTheDocument()
  })

  it('redirects a signed-out user to sign in', () => {
    renderRoutes({
      initialPath: '/protected',
      auth: 'unauthenticated',
      children: (
        <Route element={<RequireAuth />}>
          <Route path="/protected" element={<p>Protected content</p>} />
        </Route>
      ),
    })

    expect(screen.getByText('Sign in screen')).toBeInTheDocument()
    expect(screen.queryByText('Protected content')).not.toBeInTheDocument()
  })

  it('waits rather than redirecting while the session is being restored', () => {
    // This is what stops a page reload from flashing the sign-in screen at a
    // user who is, in fact, signed in.
    renderRoutes({
      initialPath: '/protected',
      auth: 'loading',
      children: (
        <Route element={<RequireAuth />}>
          <Route path="/protected" element={<p>Protected content</p>} />
        </Route>
      ),
    })

    expect(screen.queryByText('Sign in screen')).not.toBeInTheDocument()
    expect(screen.queryByText('Protected content')).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toBeInTheDocument()
  })

  describe('the publicHome branch', () => {
    it('shows the public home to a signed-out visitor at the root path', () => {
      renderRoutes({
        initialPath: paths.overview,
        auth: 'unauthenticated',
        children: (
          <Route element={<RequireAuth publicHome={<p>Marketing home</p>} />}>
            <Route path={paths.overview} element={<p>Overview</p>} />
          </Route>
        ),
      })

      expect(screen.getByText('Marketing home')).toBeInTheDocument()
      expect(screen.queryByText('Overview')).not.toBeInTheDocument()
      expect(screen.queryByText('Sign in screen')).not.toBeInTheDocument()
    })

    it('still redirects a signed-out visitor away from every other protected path', () => {
      renderRoutes({
        initialPath: '/protected',
        auth: 'unauthenticated',
        children: (
          <Route element={<RequireAuth publicHome={<p>Marketing home</p>} />}>
            <Route path={paths.overview} element={<p>Overview</p>} />
            <Route path="/protected" element={<p>Protected content</p>} />
          </Route>
        ),
      })

      expect(screen.getByText('Sign in screen')).toBeInTheDocument()
      expect(screen.queryByText('Marketing home')).not.toBeInTheDocument()
      expect(screen.queryByText('Protected content')).not.toBeInTheDocument()
    })

    it('renders the authenticated route at the root path for a signed-in user, not the public home', () => {
      renderRoutes({
        initialPath: paths.overview,
        auth: 'authenticated',
        children: (
          <Route element={<RequireAuth publicHome={<p>Marketing home</p>} />}>
            <Route path={paths.overview} element={<p>Overview</p>} />
          </Route>
        ),
      })

      expect(screen.getByText('Overview')).toBeInTheDocument()
      expect(screen.queryByText('Marketing home')).not.toBeInTheDocument()
    })

    it('does not show the public home at the root path when none was provided', () => {
      // Every other caller of RequireAuth omits `publicHome` and must keep
      // redirecting a signed-out visitor at `/`, exactly as before this branch
      // existed.
      renderRoutes({
        initialPath: paths.overview,
        auth: 'unauthenticated',
        children: (
          <Route element={<RequireAuth />}>
            <Route path={paths.overview} element={<p>Overview</p>} />
          </Route>
        ),
      })

      expect(screen.getByText('Sign in screen')).toBeInTheDocument()
      expect(screen.queryByText('Overview')).not.toBeInTheDocument()
    })
  })
})

describe('RequireAnonymous', () => {
  it('keeps a signed-in agency off the sign-in screen and sends them to their dashboard', () => {
    renderRoutes({
      initialPath: paths.signIn,
      auth: 'authenticated',
      children: (
        <>
          <Route element={<RequireAnonymous />}>
            <Route path={paths.signIn} element={<p>Sign in form</p>} />
          </Route>
          <Route path={paths.overview} element={<p>Agency dashboard</p>} />
        </>
      ),
    })

    expect(screen.queryByText('Sign in form')).not.toBeInTheDocument()
    expect(screen.getByText('Agency dashboard')).toBeInTheDocument()
  })

  it('keeps the agency sign-in form up while an admin password is being refused', () => {
    operatorState.data = true
    setSignInGate('agency')
    try {
      renderRoutes({
        initialPath: paths.signIn,
        auth: 'authenticated',
        children: (
          <>
            <Route element={<RequireAnonymous />}>
              <Route path={paths.signIn} element={<p>Sign in form</p>} />
            </Route>
            <Route path={paths.admin} element={<p>Admin dashboard</p>} />
          </>
        ),
      })

      expect(screen.getByText('Sign in form')).toBeInTheDocument()
      expect(screen.queryByText('Admin dashboard')).not.toBeInTheDocument()
    } finally {
      setSignInGate(null)
    }
  })

  it('sends a signed-in admin from the agency sign-in screen to the admin dashboard', () => {
    operatorState.data = true
    renderRoutes({
      initialPath: paths.signIn,
      auth: 'authenticated',
      children: (
        <>
          <Route element={<RequireAnonymous />}>
            <Route path={paths.signIn} element={<p>Sign in form</p>} />
          </Route>
          <Route path={paths.admin} element={<p>Admin dashboard</p>} />
        </>
      ),
    })

    expect(screen.getByText('Admin dashboard')).toBeInTheDocument()
    expect(screen.queryByText('Sign in form')).not.toBeInTheDocument()
  })
})

describe('RequirePlatformAdmin', () => {
  it('renders the admin dashboard for the admin account', () => {
    operatorState.data = true
    renderRoutes({
      initialPath: paths.admin,
      auth: 'authenticated',
      children: (
        <Route element={<RequirePlatformAdmin />}>
          <Route path={paths.admin} element={<p>Admin dashboard</p>} />
        </Route>
      ),
    })

    expect(screen.getByText('Admin dashboard')).toBeInTheDocument()
  })

  it('sends an agency account from the admin area to the agency dashboard', () => {
    renderRoutes({
      initialPath: paths.admin,
      auth: 'authenticated',
      children: (
        <>
          <Route element={<RequirePlatformAdmin />}>
            <Route path={paths.admin} element={<p>Admin dashboard</p>} />
          </Route>
          <Route path={paths.overview} element={<p>Agency dashboard</p>} />
        </>
      ),
    })

    expect(screen.getByText('Agency dashboard')).toBeInTheDocument()
    expect(screen.queryByText('Admin dashboard')).not.toBeInTheDocument()
  })

  it.each([
    paths.adminAgencies,
    '/admin/agencies/org-1',
    paths.adminPlans,
    paths.adminPayments,
    paths.adminSettings,
  ])('keeps an agency account out of %s', (adminPath) => {
    renderRoutes({
      initialPath: adminPath,
      auth: 'authenticated',
      children: (
        <>
          <Route element={<RequirePlatformAdmin />}>
            <Route path={paths.adminAgencies} element={<p>Admin page</p>} />
            <Route path={paths.adminAgencyDetail} element={<p>Admin page</p>} />
            <Route path={paths.adminPlans} element={<p>Admin page</p>} />
            <Route path={paths.adminPayments} element={<p>Admin page</p>} />
            <Route path={paths.adminSettings} element={<p>Admin page</p>} />
          </Route>
          <Route path={paths.overview} element={<p>Agency dashboard</p>} />
        </>
      ),
    })

    expect(screen.getByText('Agency dashboard')).toBeInTheDocument()
    expect(screen.queryByText('Admin page')).not.toBeInTheDocument()
  })

  it('sends a signed-out visitor from an agency detail page to the admin sign-in', () => {
    renderRoutes({
      initialPath: '/admin/agencies/org-1',
      auth: 'unauthenticated',
      children: (
        <>
          <Route element={<RequireAuth />}>
            <Route element={<RequirePlatformAdmin />}>
              <Route path={paths.adminAgencyDetail} element={<p>Agency detail</p>} />
            </Route>
          </Route>
          <Route path={paths.adminLogin} element={<p>Admin sign in</p>} />
        </>
      ),
    })

    expect(screen.getByText('Admin sign in')).toBeInTheDocument()
  })
})

describe('RequireOrganization', () => {
  it('renders the page when an agency is active', () => {
    renderRoutes({
      initialPath: '/app',
      auth: 'authenticated',
      workspace: 'ready',
      children: (
        <Route element={<RequireOrganization />}>
          <Route path="/app" element={<p>Agency workspace</p>} />
        </Route>
      ),
    })

    expect(screen.getByText('Agency workspace')).toBeInTheDocument()
  })

  it('sends a user with no agency to onboarding', () => {
    renderRoutes({
      initialPath: '/app',
      auth: 'authenticated',
      workspace: 'no-organization',
      children: (
        <Route element={<RequireOrganization />}>
          <Route path="/app" element={<p>Agency workspace</p>} />
        </Route>
      ),
    })

    expect(screen.getByText('Create agency screen')).toBeInTheDocument()
  })

  it('sends the admin account from an agency page back to the admin dashboard', () => {
    operatorState.data = true
    renderRoutes({
      initialPath: '/app',
      auth: 'authenticated',
      workspace: 'ready',
      children: (
        <>
          <Route element={<RequireOrganization />}>
            <Route path="/app" element={<p>Agency workspace</p>} />
          </Route>
          <Route path={paths.admin} element={<p>Admin dashboard</p>} />
        </>
      ),
    })

    expect(screen.getByText('Admin dashboard')).toBeInTheDocument()
    expect(screen.queryByText('Agency workspace')).not.toBeInTheDocument()
  })

  it('redirects an owner whose agency has not selected a plan yet to /select-plan', () => {
    renderRoutes({
      initialPath: '/app',
      auth: 'authenticated',
      workspace: 'ready',
      role: 'owner',
      planSelected: false,
      children: (
        <Route element={<RequireOrganization />}>
          <Route path="/app" element={<p>Agency workspace</p>} />
        </Route>
      ),
    })

    expect(screen.getByText('Select plan screen')).toBeInTheDocument()
    expect(screen.queryByText('Agency workspace')).not.toBeInTheDocument()
  })

  it('blocks a non-owner whose agency has not selected a plan yet', () => {
    renderRoutes({
      initialPath: '/app',
      auth: 'authenticated',
      workspace: 'ready',
      role: 'staff',
      planSelected: false,
      children: (
        <Route element={<RequireOrganization />}>
          <Route path="/app" element={<p>Agency workspace</p>} />
        </Route>
      ),
    })

    expect(screen.getByText('Agency setup is incomplete')).toBeInTheDocument()
    expect(screen.queryByText('Agency workspace')).not.toBeInTheDocument()
  })
})

describe('RequirePlanPending & RequireNoOrganization', () => {
  it('allows an owner with planSelected=false onto /select-plan', () => {
    renderRoutes({
      initialPath: paths.selectPlan,
      auth: 'authenticated',
      workspace: 'ready',
      role: 'owner',
      planSelected: false,
      children: (
        <Route element={<RequirePlanPending />}>
          <Route path={paths.selectPlan} element={<p>Plan selection form</p>} />
        </Route>
      ),
    })

    expect(screen.getByText('Plan selection form')).toBeInTheDocument()
  })

  it('sends an owner who already selected a plan away from /select-plan to overview', () => {
    renderRoutes({
      initialPath: paths.selectPlan,
      auth: 'authenticated',
      workspace: 'ready',
      role: 'owner',
      planSelected: true,
      children: (
        <>
          <Route element={<RequirePlanPending />}>
            <Route path={paths.selectPlan} element={<p>Plan selection form</p>} />
          </Route>
          <Route path={paths.overview} element={<p>Agency overview</p>} />
        </>
      ),
    })

    expect(screen.getByText('Agency overview')).toBeInTheDocument()
    expect(screen.queryByText('Plan selection form')).not.toBeInTheDocument()
  })

  it('redirects an owner with pending plan selection away from /welcome to /select-plan', () => {
    renderRoutes({
      initialPath: paths.createAgency,
      auth: 'authenticated',
      workspace: 'ready',
      role: 'owner',
      planSelected: false,
      children: (
        <Route element={<RequireNoOrganization />}>
          <Route path={paths.createAgency} element={<p>Onboarding form</p>} />
        </Route>
      ),
    })

    expect(screen.getByText('Select plan screen')).toBeInTheDocument()
    expect(screen.queryByText('Onboarding form')).not.toBeInTheDocument()
  })
})

describe('RequirePlanFeature', () => {
  it('renders the module when the plan feature is enabled or omitted', () => {
    renderRoutes({
      initialPath: '/gps',
      auth: 'authenticated',
      role: 'owner',
      planLimits: { gps_tracking: true },
      children: (
        <Route element={<RequirePlanFeature feature="gps_tracking" />}>
          <Route path="/gps" element={<p>GPS map</p>} />
        </Route>
      ),
    })

    expect(screen.getByText('GPS map')).toBeInTheDocument()
  })

  it('blocks the module and links owners to Billing when disabled on the plan', () => {
    renderRoutes({
      initialPath: '/gps',
      auth: 'authenticated',
      role: 'owner',
      planLimits: { gps_tracking: false },
      children: (
        <Route element={<RequirePlanFeature feature="gps_tracking" />}>
          <Route path="/gps" element={<p>GPS map</p>} />
        </Route>
      ),
    })

    expect(screen.queryByText('GPS map')).not.toBeInTheDocument()
    expect(screen.getByText(/GPS tracking is not included in your plan/i)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /View plans/i })).toHaveAttribute('href', paths.billing)
  })
})

describe('RequirePermission', () => {
  it('renders the section for a role that holds the permission', () => {
    renderRoutes({
      initialPath: '/reports',
      auth: 'authenticated',
      role: 'manager',
      children: (
        <Route element={<RequirePermission permission="reports.view" />}>
          <Route path="/reports" element={<p>Reports</p>} />
        </Route>
      ),
    })

    expect(screen.getByText('Reports')).toBeInTheDocument()
  })

  it('explains the refusal instead of showing an empty section', () => {
    renderRoutes({
      initialPath: '/reports',
      auth: 'authenticated',
      role: 'staff',
      children: (
        <Route element={<RequirePermission permission="reports.view" />}>
          <Route path="/reports" element={<p>Reports</p>} />
        </Route>
      ),
    })

    expect(screen.queryByText('Reports')).not.toBeInTheDocument()
    expect(screen.getByText(/do not have access to this section/i)).toBeInTheDocument()
    expect(screen.getByText(/owner or administrator/i)).toBeInTheDocument()
  })
})
