import { zodResolver } from '@hookform/resolvers/zod'
import { useMemo, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { z } from 'zod'

import { Alert, Button, Dialog, DialogContent, Field, Input, Select } from '@/components/ui'
import { ROLE_LABELS } from '@/lib/authz/permissions'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { OrgRole } from '@/types/database'

import { INVITABLE_ROLES, ROLE_INVITE_HINT } from '../domain'
import type { IssueInvitationResult } from '../api'

import { RolePermissionsMatrix } from './RolePermissionsMatrix'

/**
 * The invite dialog.
 *
 * Two fields and a button. Owner is not among the roles — not hidden from a
 * dropdown that would otherwise offer it, but absent from the whole path: the
 * database refuses `owner` on an invitation with a CHECK constraint, and
 * ownership moves through its own workflow.
 */

interface InviteInput {
  email: string
  role: 'admin' | 'manager' | 'staff'
}

export interface InviteDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  actorRole?: OrgRole | null
  assignableRoles: readonly Exclude<OrgRole, 'owner'>[]
  isPending: boolean
  onSubmit: (
    input: InviteInput & { permissionOverrides: Record<string, boolean> },
  ) => Promise<IssueInvitationResult>
  /**
   * Called when an invitation was created but nothing could carry it.
   *
   * Handed upward rather than shown here, so the one-time link has exactly one
   * presentation whether it came from inviting somebody or from sending an
   * existing invitation again.
   */
  onManualLink: (
    invitationId: string | null,
    link: string,
    roleLabel: string,
    email: string,
    detail: string | null,
  ) => void
}

export function InviteDialog({
  open,
  onOpenChange,
  actorRole,
  assignableRoles,
  isPending,
  onSubmit,
  onManualLink,
}: InviteDialogProps) {
  const { t } = useAppTranslation()
  const [formError, setFormError] = useState<string | null>(null)
  const [permissionOverrides, setPermissionOverrides] = useState<Record<string, boolean>>({})

  const roles = assignableRoles.length > 0 ? assignableRoles : INVITABLE_ROLES

  const inviteSchema = useMemo(
    () =>
      z.object({
        email: z
          .string()
          .trim()
          .min(1, t('workspace.extra.workspaceOpsDeep.inviteEmailRequired'))
          .max(320, t('workspace.extra.workspaceOpsDeep.emailTooLong'))
          .email(t('workspace.extra.workspaceOpsDeep.inviteEmailInvalid')),
        role: z.enum(['admin', 'manager', 'staff']),
      }),
    [t],
  )

  const {
    register,
    handleSubmit,
    control,
    reset,
    formState: { errors },
  } = useForm<InviteInput>({
    resolver: zodResolver(inviteSchema),
    defaultValues: { email: '', role: roles.includes('staff') ? 'staff' : roles[0]! },
  })

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setFormError(null)
      setPermissionOverrides({})
      reset()
    }
    onOpenChange(next)
  }

  const role = useWatch({ control, name: 'role' })

  const submit = handleSubmit(async (values) => {
    setFormError(null)
    try {
      const outcome = await onSubmit({ ...values, permissionOverrides })
      if (outcome.outcome === 'already_member') {
        setFormError(t('workspace.extra.workspaceOpsDeep.alreadyMemberError'))
        return
      }
      handleOpenChange(false)
      if (outcome.manualLink) {
        onManualLink(
          outcome.invitationId,
          outcome.manualLink,
          ROLE_LABELS[values.role],
          values.email.trim(),
          outcome.deliveryDetail,
        )
      }
    } catch (error) {
      setFormError(toErrorMessage(error))
    }
  })

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        title={t('workspace.extra.workspaceOpsDeep.inviteSomeoneTitle')}
        description={t('workspace.extra.workspaceOpsDeep.inviteSomeoneDesc')}
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => handleOpenChange(false)} disabled={isPending}>
              {t('workspace.extra.workspaceOpsDeep.cancelBtn')}
            </Button>
            <Button
              variant="primary"
              onClick={() => void submit()}
              isLoading={isPending}
              type="submit"
              form="invite-form"
            >
              {t('workspace.extra.workspaceOpsDeep.sendInvitationBtn')}
            </Button>
          </>
        }
      >
        <form
          id="invite-form"
          onSubmit={(event) => void submit(event)}
          className="space-y-4"
          noValidate
        >
          {formError ? <Alert tone="critical">{formError}</Alert> : null}

          <Field
            label={t('workspace.extra.workspaceOpsDeep.emailAddressLabel')}
            error={errors.email?.message}
            required
          >
            <Input
              type="email"
              autoComplete="off"
              autoFocus
              placeholder={t('workspace.extra.workspaceOpsDeep.inviteEmailPlaceholder')}
              {...register('email')}
            />
          </Field>

          <Field
            label={t('workspace.extra.workspaceOpsDeep.roleLabel')}
            error={errors.role?.message}
            hint={ROLE_INVITE_HINT[role]}
            required
          >
            <Select
              options={roles.map((value) => ({ value, label: ROLE_LABELS[value] }))}
              {...register('role', {
                onChange: () => setPermissionOverrides({}),
              })}
            />
          </Field>

          <RolePermissionsMatrix
            role={role}
            overrides={permissionOverrides}
            editable
            actorRole={actorRole}
            onChange={setPermissionOverrides}
          />

          <p className="text-ink-subtle text-[0.75rem] leading-4">
            {t('workspace.extra.workspaceOpsDeep.ownershipInviteNote')}
          </p>
        </form>
      </DialogContent>
    </Dialog>
  )
}
