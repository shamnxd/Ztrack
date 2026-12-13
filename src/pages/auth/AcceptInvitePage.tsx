import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { Building2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useNavigate } from 'react-router-dom'
import { z } from 'zod'

import { paths } from '@/app/routes/paths'
import { FullPageLoader } from '@/components/feedback/FullPageLoader'
import { Alert, Badge, Button, Field, Input } from '@/components/ui'
import { signIn } from '@/features/auth/api'
import { AuthLayout } from '@/features/auth/components/AuthLayout'
import { useAuth } from '@/features/auth/auth-context'
import { acceptInvitationWithPassword, previewInvitation } from '@/features/team/api'
import { useAcceptInvitation } from '@/features/team/queries'
import { rememberWorkspaceSelection } from '@/features/workspace/workspace-selection'
import { ROLE_LABELS } from '@/lib/authz/permissions'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { useDocumentSeo } from '@/lib/seo/useDocumentSeo'
import { getSupabaseClient } from '@/lib/supabase/client'
import { toErrorMessage } from '@/lib/supabase/errors'

/**
 * Accepting an invitation.
 *
 * THE TOKEN
 *
 * It arrives in the URL fragment, which is the one part of a URL a browser never
 * sends to a server: it is absent from access logs, from any proxy in front of
 * the application, and from the Referer header of every request this page makes.
 * It is read once, held in React state, and stripped from the address bar
 * immediately so it does not survive a screenshot, a shared link or the back
 * button. It is never written to localStorage or sessionStorage — the durable
 * copy is the email, which is where it belongs, and re-opening that email is the
 * documented way back into this flow.
 *
 * THE THREE PEOPLE WHO ARRIVE HERE
 *
 *   Signed in as the invited address — one button.
 *   Signed in as somebody else — told so, and offered a way to switch. The
 *     invited address is shown masked; possession of a link is not a reason to
 *     hand out an address to whoever opens it.
 *   Signed out — signs in or creates an account here, without leaving the page,
 *     so the token never has to survive a redirect.
 *
 * A new account does not create an agency. `signUp` is called with no agency
 * name, and the database refuses to provision one for an address that has an
 * open invitation regardless of what the browser sends — so an invited person
 * cannot end up owning an empty agency they never asked for.
 */

const signInSchema = z.object({
  email: z.string().trim().min(1, 'Enter your email address.').email('Enter a valid address.'),
  password: z.string().min(1, 'Enter your password.'),
})

const createPasswordSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Enter your name.').max(120, 'That name is too long.'),
    password: z.string().min(8, 'Use at least 8 characters.').max(72, 'That is too long.'),
    confirmPassword: z.string(),
  })
  .refine((values) => values.password === values.confirmPassword, {
    message: 'Both passwords must match.',
    path: ['confirmPassword'],
  })

type SignInValues = z.infer<typeof signInSchema>
type CreatePasswordValues = z.infer<typeof createPasswordSchema>

/** Reads the token out of the fragment and clears it from the address bar. */
function useInvitationToken(): string | null {
  const [token] = useState(() => {
    const hash = window.location.hash.replace(/^#/, '')
    const value = new URLSearchParams(hash).get('token')
    return value && value.length >= 20 ? value : null
  })

  useEffect(() => {
    if (!window.location.hash) return
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`)
  }, [])

  return token
}

export function AcceptInvitePage() {
  const { t, locale } = useAppTranslation()
  useDocumentSeo({ title: t('auth.acceptInvite.seoTitle'), noIndex: true })
  const token = useInvitationToken()
  const { status, user, signOut } = useAuth()
  const navigate = useNavigate()
  const accept = useAcceptInvitation()

  const [mode, setMode] = useState<'create-account' | 'sign-in'>('create-account')
  const [formError, setFormError] = useState<string | null>(null)
  const [isAutoJoining, setIsAutoJoining] = useState(false)

  const preview = useQuery({
    // Deliberately not keyed on the token: a cache entry keyed by a bearer
    // secret is a bearer secret sitting in memory under a predictable name.
    queryKey: ['invitation-preview'],
    queryFn: () => previewInvitation(token!),
    enabled: token !== null,
    retry: false,
    /*
     * Never cached and never reused. The key cannot include the token — a cache
     * entry keyed by a bearer secret is that secret sitting in memory under a
     * predictable name — so the key is constant, and a constant key would
     * otherwise serve one invitation's preview for another opened moments later.
     */
    staleTime: 0,
    gcTime: 0,
  })

  const signInForm = useForm<SignInValues>({
    resolver: zodResolver(signInSchema),
    defaultValues: { email: '', password: '' },
  })
  const createPasswordForm = useForm<CreatePasswordValues>({
    resolver: zodResolver(createPasswordSchema),
    defaultValues: { fullName: '', password: '', confirmPassword: '' },
  })

  if (!token) {
    return (
      <AuthLayout
        title={t('auth.acceptInvite.incompleteTitle')}
        description={t('auth.acceptInvite.incompleteDesc')}
        fullScreenOnMobile
        footer={
          <Link to={paths.signIn} className="text-brand-700 font-medium hover:underline">
            {t('auth.acceptInvite.goToSignIn')}
          </Link>
        }
      >
        <Alert tone="caution" title={t('auth.acceptInvite.incompleteAlertTitle')}>
          {t('auth.acceptInvite.incompleteAlertBody')}
        </Alert>
      </AuthLayout>
    )
  }

  if (status === 'loading' || preview.isPending) {
    return <FullPageLoader label={t('auth.acceptInvite.checking')} />
  }

  if (preview.isError) {
    return (
      <AuthLayout
        title={t('auth.acceptInvite.invalidTitle')}
        description={t('auth.acceptInvite.invalidDesc')}
        fullScreenOnMobile
        footer={
          <Link to={paths.signIn} className="text-brand-700 font-medium hover:underline">
            {t('auth.acceptInvite.goToSignIn')}
          </Link>
        }
      >
        <Alert tone="caution">
          Ask whoever invited you to send a new invitation. Nothing has changed about your account.
        </Alert>
      </AuthLayout>
    )
  }

  const invitation = preview.data
  const settled = invitation.state !== 'pending'

  const summary = (
    <div className="border-line bg-surface-inset rounded-lg border p-4">
      <div className="flex items-start gap-3">
        <Building2 className="text-brand-600 mt-0.5 size-5 shrink-0" aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-[0.9375rem] leading-5 font-semibold break-words">
            {invitation.organizationName}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <Badge tone="brand">{ROLE_LABELS[invitation.role]}</Badge>
            {invitation.invitedByName ? (
              <span className="text-ink-muted text-[0.75rem]">
                Invited by {invitation.invitedByName}
              </span>
            ) : null}
          </div>
          <p className="text-ink-subtle mt-1.5 text-[0.75rem] leading-4">
            Sent to {invitation.emailMasked}
            {invitation.expiresAt
              ? ` · expires ${new Date(invitation.expiresAt).toLocaleDateString(locale)}`
              : ''}
          </p>
        </div>
      </div>
    </div>
  )

  if (settled) {
    return (
      <AuthLayout
        title="This invitation is no longer open"
        fullScreenOnMobile
        description={
          invitation.state === 'accepted'
            ? 'It has already been used.'
            : invitation.state === 'expired'
              ? 'It expired before it was used.'
              : 'It was withdrawn.'
        }
        footer={
          <Link to={paths.signIn} className="text-brand-700 font-medium hover:underline">
            Go to sign in
          </Link>
        }
      >
        <div className="space-y-4">
          {summary}
          <Alert tone="caution">
            Ask an administrator at {invitation.organizationName} to send a new invitation.
          </Alert>
        </div>
      </AuthLayout>
    )
  }

  // -------------------------------------------------------------- signed in
  if (status === 'authenticated' && user) {
    if (isAutoJoining) {
      return <FullPageLoader label="Signing you in and opening your workspace…" />
    }

    const join = () => {
      setFormError(null)
      accept.mutate(token, {
        onSuccess: (result) => {
          rememberWorkspaceSelection(user.id, result.organization_id)
          void navigate(paths.overview, { replace: true })
        },
        onError: (error) => setFormError(toErrorMessage(error)),
      })
    }

    return (
      <AuthLayout
        title="Join this agency"
        description="Your account keeps everything it already has."
        fullScreenOnMobile
        footer={
          <button
            type="button"
            onClick={() => void signOut()}
            className="text-ink-muted hover:text-ink"
          >
            Sign in as somebody else
          </button>
        }
      >
        <div className="space-y-4">
          {summary}

          {formError ? <Alert tone="critical">{formError}</Alert> : null}

          <p className="text-ink-muted text-[0.8125rem] leading-5">
            You are signed in as <span className="text-ink font-medium">{user.email}</span>. If that
            is not the address this invitation was sent to, sign in as somebody else first.
          </p>

          <Button
            variant="primary"
            size="lg"
            fullWidth
            isLoading={accept.isPending}
            onClick={join}
            className="rounded-full font-semibold"
          >
            Join {invitation.organizationName}
          </Button>
        </div>
      </AuthLayout>
    )
  }

  // -------------------------------------------------------------- signed out
  const completeJoinAfterAuth = async () => {
    const result = await accept.mutateAsync(token)
    try {
      const { data } = await getSupabaseClient().auth.getUser()
      if (data.user) {
        rememberWorkspaceSelection(data.user.id, result.organization_id)
      }
    } catch {
      // Fallback safely if auth user lookup lags; workspace provider still resolves membership.
    }
    void navigate(paths.overview, { replace: true })
  }

  const submitCreatePassword = createPasswordForm.handleSubmit(async (values) => {
    setFormError(null)
    setIsAutoJoining(true)
    try {
      const { email } = await acceptInvitationWithPassword({
        token,
        fullName: values.fullName,
        password: values.password,
      })
      await signIn({ email, password: values.password })
      await completeJoinAfterAuth()
    } catch (error) {
      setIsAutoJoining(false)
      const message = toErrorMessage(error)
      if (/already exists/i.test(message)) {
        setMode('sign-in')
      }
      setFormError(message)
    }
  })

  const submitSignIn = signInForm.handleSubmit(async (values) => {
    setFormError(null)
    setIsAutoJoining(true)
    try {
      await signIn(values)
      await completeJoinAfterAuth()
    } catch (error) {
      setIsAutoJoining(false)
      setFormError(toErrorMessage(error))
    }
  })

  return (
    <AuthLayout
      title={mode === 'create-account' ? 'Set up your password' : 'Sign in to join'}
      description={`You have been invited to ${invitation.organizationName}.`}
      fullScreenOnMobile
      footer={
        mode === 'sign-in' ? (
          <>
            Need to create your password?{' '}
            <button
              type="button"
              onClick={() => {
                setMode('create-account')
                setFormError(null)
              }}
              className="text-brand-700 font-medium hover:underline"
            >
              Create password
            </button>
          </>
        ) : (
          <>
            Already have an account?{' '}
            <button
              type="button"
              onClick={() => {
                setMode('sign-in')
                setFormError(null)
              }}
              className="text-brand-700 font-medium hover:underline"
            >
              Sign in
            </button>
          </>
        )
      }
    >
      <div className="space-y-4">
        {summary}

        {formError ? <Alert tone="critical">{formError}</Alert> : null}

        {mode === 'sign-in' ? (
          <form onSubmit={(event) => void submitSignIn(event)} className="space-y-4" noValidate>
            <Field label="Email" error={signInForm.formState.errors.email?.message} required>
              <Input
                type="email"
                autoComplete="email"
                autoFocus
                placeholder="you@agency.com"
                {...signInForm.register('email')}
              />
            </Field>
            <Field label="Password" error={signInForm.formState.errors.password?.message} required>
              <Input
                type="password"
                autoComplete="current-password"
                {...signInForm.register('password')}
              />
            </Field>
            <Button
              type="submit"
              variant="primary"
              size="lg"
              fullWidth
              isLoading={signInForm.formState.isSubmitting || isAutoJoining}
              className="rounded-full font-semibold"
            >
              Sign in and join
            </Button>
          </form>
        ) : (
          <form
            onSubmit={(event) => void submitCreatePassword(event)}
            className="space-y-4"
            noValidate
          >
            <Field
              label="Your name"
              error={createPasswordForm.formState.errors.fullName?.message}
              required
            >
              <Input autoComplete="name" autoFocus {...createPasswordForm.register('fullName')} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Create password"
                error={createPasswordForm.formState.errors.password?.message}
                hint="At least 8 characters."
                required
              >
                <Input
                  type="password"
                  autoComplete="new-password"
                  {...createPasswordForm.register('password')}
                />
              </Field>
              <Field
                label="Confirm password"
                error={createPasswordForm.formState.errors.confirmPassword?.message}
                required
              >
                <Input
                  type="password"
                  autoComplete="new-password"
                  {...createPasswordForm.register('confirmPassword')}
                />
              </Field>
            </div>
            <Button
              type="submit"
              variant="primary"
              size="lg"
              fullWidth
              isLoading={createPasswordForm.formState.isSubmitting || isAutoJoining}
              className="rounded-full font-semibold"
            >
              Create password &amp; join
            </Button>
            <p className="text-ink-subtle text-[0.75rem] leading-4">
              Creates your account for {invitation.emailMasked}, logs you straight into{' '}
              {invitation.organizationName}, and lets you sign in anytime with that email and
              password.
            </p>
          </form>
        )}
      </div>
    </AuthLayout>
  )
}
