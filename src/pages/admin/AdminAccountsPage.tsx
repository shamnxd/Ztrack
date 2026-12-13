import { zodResolver } from '@hookform/resolvers/zod'
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useForm } from 'react-hook-form'

import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  Field,
  Input,
  PageHeader,
  useToast,
} from '@/components/ui'
import { useAuth } from '@/features/auth/auth-context'
import {
  type AdminAccountInput,
  type ChangeOwnPasswordInput,
  adminAccountSchema,
  changeOwnPasswordSchema,
} from '@/features/auth/schemas'
import {
  createPlatformAdmin,
  removePlatformAdmin,
  sendAdminResetEmail,
  setOwnAdminPassword,
} from '@/features/platform/api'
import { usePlatformAdmins, usePlatformOperator } from '@/features/platform/queries'
import { formatDate } from '@/lib/datetime/format'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { PlatformAdminRow } from '@/types/database'

/**
 * Admin accounts: who can sign in here, a new account, and a password change.
 *
 * Creating an account happens on the server, so the admin who is signed in
 * stays signed in. An agency account cannot be added from this page.
 */
export function AdminAccountsPage() {
  const client = useQueryClient()
  const toast = useToast()
  const { user } = useAuth()
  const operator = usePlatformOperator()
  const admins = usePlatformAdmins(operator.data === true)
  const [createError, setCreateError] = useState<string | null>(null)
  const [changingOwnPassword, setChangingOwnPassword] = useState(false)
  const [passwordError, setPasswordError] = useState<string | null>(null)
  const [sendingResetFor, setSendingResetFor] = useState<string | null>(null)
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null)
  const [rowError, setRowError] = useState<string | null>(null)

  const refresh = () => client.invalidateQueries({ queryKey: ['platform', 'admins'] })

  const createForm = useForm<AdminAccountInput>({
    resolver: zodResolver(adminAccountSchema),
    defaultValues: { fullName: '', email: '', password: '', confirmPassword: '' },
  })
  const passwordForm = useForm<ChangeOwnPasswordInput>({
    resolver: zodResolver(changeOwnPasswordSchema),
    defaultValues: { currentPassword: '', password: '', confirmPassword: '' },
  })

  const submitCreate = createForm.handleSubmit(async (values) => {
    setCreateError(null)
    try {
      await createPlatformAdmin(values)
      createForm.reset()
      await refresh()
    } catch (error) {
      setCreateError(toErrorMessage(error))
    }
  })

  const submitPassword = passwordForm.handleSubmit(async (values) => {
    setPasswordError(null)
    try {
      await setOwnAdminPassword(values.currentPassword, values.password)
      passwordForm.reset()
      setChangingOwnPassword(false)
      toast.success('Password updated', 'Other active sessions for your account were signed out.')
    } catch (error) {
      setPasswordError(toErrorMessage(error))
    }
  })

  const sendReset = async (account: PlatformAdminRow) => {
    setRowError(null)
    setSendingResetFor(account.user_id)
    try {
      await sendAdminResetEmail(account.user_id)
      toast.success(
        'Reset email sent',
        `Sent a password reset link to ${account.email ?? 'that admin'}.`,
      )
    } catch (error) {
      setRowError(toErrorMessage(error))
    } finally {
      setSendingResetFor(null)
    }
  }

  const remove = async (account: PlatformAdminRow) => {
    setRowError(null)
    try {
      await removePlatformAdmin(account.user_id)
      setConfirmRemove(null)
      await refresh()
    } catch (error) {
      setRowError(toErrorMessage(error))
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Admins"
        description="Accounts that can sign in to this area. An agency account cannot be added here."
      />

      <Card>
        <CardHeader
          title="Admin accounts"
          description="Change a password, or remove an account other than your own."
        />
        {admins.isLoading ? (
          <CardBody>
            <p className="text-ink-subtle text-[0.8125rem]">Loading admin accounts…</p>
          </CardBody>
        ) : admins.isError ? (
          <CardBody>
            <ErrorState error={admins.error} onRetry={() => void admins.refetch()} />
          </CardBody>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[40rem] text-start text-[0.8125rem]">
              <thead className="text-ink-subtle text-[0.75rem]">
                <tr>
                  <th className="w-10 py-3 ps-5 pe-2 font-medium">#</th>
                  <th className="px-5 py-3 font-medium">Name</th>
                  <th className="px-5 py-3 font-medium">Email</th>
                  <th className="px-5 py-3 font-medium">Added</th>
                  <th className="px-5 py-3 font-medium"> </th>
                </tr>
              </thead>
              <tbody>
                {(admins.data ?? []).map((account, index) => {
                  const isYou = account.user_id === user?.id
                  return (
                    <tr key={account.user_id} className="border-line border-t">
                      <td className="text-ink-subtle py-3 ps-5 pe-2 tabular-nums" data-numeric="">
                        {index + 1}
                      </td>
                      <td className="px-5 py-3 font-medium">
                        {account.full_name || 'Admin'}{' '}
                        {isYou ? <Badge tone="neutral">You</Badge> : null}
                      </td>
                      <td className="text-ink-muted px-5 py-3">{account.email ?? '—'}</td>
                      <td className="text-ink-muted px-5 py-3">
                        {formatDate(new Date(account.claimed_at), {
                          locale: 'en',
                          timeZone: 'UTC',
                        })}
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          {isYou ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                setPasswordError(null)
                                passwordForm.reset()
                                setChangingOwnPassword(true)
                                setConfirmRemove(null)
                              }}
                            >
                              Change password
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="secondary"
                              isLoading={sendingResetFor === account.user_id}
                              onClick={() => void sendReset(account)}
                            >
                              Send reset email
                            </Button>
                          )}
                          {isYou ? null : confirmRemove === account.user_id ? (
                            <>
                              <Button
                                size="sm"
                                variant="danger"
                                onClick={() => void remove(account)}
                              >
                                Remove
                              </Button>
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => setConfirmRemove(null)}
                              >
                                Cancel
                              </Button>
                            </>
                          ) : (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                setRowError(null)
                                setConfirmRemove(account.user_id)
                              }}
                            >
                              Remove
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        {rowError ? (
          <CardBody>
            <p className="text-critical-700 text-[0.8125rem]">{rowError}</p>
          </CardBody>
        ) : null}
      </Card>

      {changingOwnPassword ? (
        <Card>
          <CardHeader
            title="Change your password"
            description="Confirm your current password first. Other active sessions will be signed out."
          />
          <CardBody>
            <form
              onSubmit={(event) => void submitPassword(event)}
              className="max-w-md space-y-4"
              noValidate
            >
              <Field
                label="Current password"
                error={passwordForm.formState.errors.currentPassword?.message}
                required
              >
                <Input
                  type="password"
                  autoComplete="current-password"
                  {...passwordForm.register('currentPassword')}
                />
              </Field>
              <Field
                label="New password"
                error={passwordForm.formState.errors.password?.message}
                required
              >
                <Input
                  type="password"
                  autoComplete="new-password"
                  {...passwordForm.register('password')}
                />
              </Field>
              <Field
                label="Confirm new password"
                error={passwordForm.formState.errors.confirmPassword?.message}
                required
              >
                <Input
                  type="password"
                  autoComplete="new-password"
                  {...passwordForm.register('confirmPassword')}
                />
              </Field>
              {passwordError ? (
                <p className="text-critical-700 text-[0.8125rem]">{passwordError}</p>
              ) : null}
              <div className="flex gap-2">
                <Button
                  type="submit"
                  variant="primary"
                  isLoading={passwordForm.formState.isSubmitting}
                >
                  Save password
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setChangingOwnPassword(false)
                    setPasswordError(null)
                  }}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardHeader
          title="Create an admin"
          description="The new account can sign in on the admin page. It is not given an agency."
        />
        <CardBody>
          <form
            onSubmit={(event) => void submitCreate(event)}
            className="max-w-md space-y-4"
            noValidate
          >
            <Field label="Name" error={createForm.formState.errors.fullName?.message} required>
              <Input autoComplete="off" {...createForm.register('fullName')} />
            </Field>
            <Field label="Email" error={createForm.formState.errors.email?.message} required>
              <Input type="email" autoComplete="off" {...createForm.register('email')} />
            </Field>
            <Field label="Password" error={createForm.formState.errors.password?.message} required>
              <Input
                type="password"
                autoComplete="new-password"
                {...createForm.register('password')}
              />
            </Field>
            <Field
              label="Confirm password"
              error={createForm.formState.errors.confirmPassword?.message}
              required
            >
              <Input
                type="password"
                autoComplete="new-password"
                {...createForm.register('confirmPassword')}
              />
            </Field>
            {createError ? (
              <p className="text-critical-700 text-[0.8125rem]">{createError}</p>
            ) : null}
            <Button type="submit" variant="primary" isLoading={createForm.formState.isSubmitting}>
              Create admin
            </Button>
          </form>
        </CardBody>
      </Card>
    </div>
  )
}
