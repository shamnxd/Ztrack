import { useState } from 'react'

import { Alert, Button, ConfirmDialog, Dialog, DialogContent, Field, Select } from '@/components/ui'
import { ROLE_LABELS } from '@/lib/authz/permissions'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { OrgRole, TeamMemberRow } from '@/types/database'

import { ROLE_SUMMARY, assignableRoles } from '../domain'

import { RolePermissionsMatrix } from './RolePermissionsMatrix'

/**
 * The three dialogs that change who can do what.
 *
 * The confirmation copy states consequences rather than raising alarm. "Are you
 * sure?" tells nobody anything; "their contracts and costs stay exactly as they
 * are, and their account is untouched" is the sentence that lets an owner decide
 * — and it is also true, which matters more.
 */

// -----------------------------------------------------------------------------

function overridesEqual(
  a: Readonly<Record<string, boolean>> | null | undefined,
  b: Readonly<Record<string, boolean>> | null | undefined,
): boolean {
  const entriesA = Object.entries(a ?? {})
  const entriesB = Object.entries(b ?? {})
  if (entriesA.length !== entriesB.length) return false
  return entriesA.every(([key, value]) => b?.[key] === value)
}

export interface ChangeRoleDialogProps {
  member: TeamMemberRow | null
  actorRole: OrgRole | null
  isPending: boolean
  onCancel: () => void
  onConfirm: (
    role: Exclude<OrgRole, 'owner'>,
    permissionOverrides: Record<string, boolean>,
  ) => Promise<void>
}

export function ChangeRoleDialog({
  member,
  actorRole,
  isPending,
  onCancel,
  onConfirm,
}: ChangeRoleDialogProps) {
  const { t } = useAppTranslation()
  const options = member ? assignableRoles(actorRole, member.role) : []
  const [role, setRole] = useState<Exclude<OrgRole, 'owner'>>('staff')
  const [overrides, setOverrides] = useState<Record<string, boolean>>({})
  const [error, setError] = useState<string | null>(null)

  /*
   * Reset when the dialog is pointed at somebody else.
   *
   * Adjusted during render rather than in an effect: an effect would paint the
   * previous member's role for one frame — which, in a dialog whose whole job is
   * to say what somebody's role currently is, is a wrong answer on screen.
   * React re-runs this component immediately and commits nothing in between.
   */
  const [shownFor, setShownFor] = useState<string | null>(null)
  if (member && member.user_id !== shownFor) {
    setShownFor(member.user_id)
    setRole(member.role === 'owner' ? 'staff' : member.role)
    setOverrides({ ...(member.permission_overrides ?? {}) })
    setError(null)
  }

  const hasOverrideChanges = member
    ? !overridesEqual(overrides, member.permission_overrides)
    : false
  const isUnchanged = member?.role === role && !hasOverrideChanges

  const submit = async () => {
    setError(null)
    try {
      await onConfirm(role, overrides)
    } catch (cause) {
      setError(toErrorMessage(cause))
    }
  }

  /*
   * No roles to offer means no dialog.
   *
   * With two owners, `assignableRoles('owner', 'owner')` is correctly empty —
   * ownership moves by transfer — but the dialog still opened with an empty
   * dropdown and a live Change role button that submitted the state default,
   * silently proposing 'staff' for a co-owner.
   */
  if (member !== null && options.length === 0) {
    return (
      <Dialog open onOpenChange={(open) => !open && onCancel()}>
        <DialogContent
          title={t('workspace.extra.workspaceOpsDeep.nothingToChangeTitle')}
          size="sm"
          footer={
            <Button variant="primary" onClick={onCancel}>
              {t('workspace.extra.workspaceOpsDeep.closeBtn')}
            </Button>
          }
        >
          <p className="text-[0.8125rem] leading-5">
            {t('workspace.extra.workspaceOpsDeep.ownerOnlyTransferMsg', {
              name: member.display_name,
            })}
          </p>
        </DialogContent>
      </Dialog>
    )
  }

  return (
    <Dialog open={member !== null} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent
        title={t('workspace.extra.workspaceOpsDeep.changeRoleAction')}
        description={
          member
            ? t('workspace.extra.workspaceOpsDeep.changeRoleDesc', { name: member.display_name })
            : undefined
        }
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={onCancel} disabled={isPending}>
              {t('workspace.extra.workspaceOpsDeep.cancelBtn')}
            </Button>
            <Button
              variant="primary"
              onClick={() => void submit()}
              isLoading={isPending}
              disabled={isUnchanged}
            >
              {member?.role === role && hasOverrideChanges
                ? t('workspace.extra.workspaceOpsDeep.savePermissionsBtn')
                : t('workspace.extra.workspaceOpsDeep.changeRoleAction')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {error ? <Alert tone="critical">{error}</Alert> : null}

          <Field label={t('workspace.extra.workspaceOpsDeep.roleLabel')} hint={ROLE_SUMMARY[role]}>
            <Select
              value={role}
              onChange={(event) => {
                const nextRole = event.target.value as Exclude<OrgRole, 'owner'>
                setRole(nextRole)
                setOverrides(
                  member && nextRole === member.role
                    ? { ...(member.permission_overrides ?? {}) }
                    : {},
                )
              }}
              options={options.map((value) => ({ value, label: ROLE_LABELS[value] }))}
            />
          </Field>

          <RolePermissionsMatrix
            role={role}
            overrides={overrides}
            editable
            actorRole={actorRole}
            onChange={setOverrides}
          />

          <p className="text-ink-subtle text-[0.75rem] leading-4">
            {t('workspace.extra.workspaceOpsDeep.roleChangeImmediateHint')}
          </p>
        </div>
      </DialogContent>
    </Dialog>
  )
}

// -----------------------------------------------------------------------------

export interface RemoveMemberDialogProps {
  member: TeamMemberRow | null
  isPending: boolean
  error: string | null
  onCancel: () => void
  onConfirm: () => void
}

export function RemoveMemberDialog({
  member,
  isPending,
  error,
  onCancel,
  onConfirm,
}: RemoveMemberDialogProps) {
  const { t } = useAppTranslation()
  return (
    <ConfirmDialog
      open={member !== null}
      onOpenChange={(open) => !open && onCancel()}
      title={
        member
          ? t('workspace.extra.workspaceOpsDeep.removeMemberNamedTitle', {
              name: member.display_name,
            })
          : t('workspace.extra.workspaceOpsDeep.removeMemberTitle')
      }
      confirmLabel={t('workspace.extra.workspaceOpsDeep.removeFromAgencyAction')}
      tone="danger"
      isPending={isPending}
      onConfirm={onConfirm}
    >
      <div className="space-y-3 text-[0.8125rem] leading-5">
        {error ? <Alert tone="critical">{error}</Alert> : null}
        <p>{t('workspace.extra.workspaceOpsDeep.removeMemberWarning')}</p>
        {/*
          Said plainly because it is what people actually worry about, and
          because it is true: this deletes a membership, not a person and not
          their work.
        */}
        <ul className="text-ink-muted list-disc space-y-1 ps-5">
          <li>{t('workspace.extra.workspaceOpsDeep.removeMemberBullet1')}</li>
          <li>{t('workspace.extra.workspaceOpsDeep.removeMemberBullet2')}</li>
          <li>{t('workspace.extra.workspaceOpsDeep.removeMemberBullet3')}</li>
        </ul>
      </div>
    </ConfirmDialog>
  )
}

// -----------------------------------------------------------------------------

export interface LeaveOrganizationDialogProps {
  open: boolean
  organizationName: string
  isOwner: boolean
  isPending: boolean
  error: string | null
  onCancel: () => void
  onConfirm: () => void
}

export function LeaveOrganizationDialog({
  open,
  organizationName,
  isOwner,
  isPending,
  error,
  onCancel,
  onConfirm,
}: LeaveOrganizationDialogProps) {
  const { t } = useAppTranslation()
  if (isOwner) {
    return (
      <Dialog open={open} onOpenChange={(next) => !next && onCancel()}>
        <DialogContent
          title={t('workspace.extra.workspaceOpsDeep.transferOwnershipFirstTitle')}
          size="sm"
          footer={
            <Button variant="primary" onClick={onCancel}>
              {t('workspace.extra.workspaceOpsDeep.closeBtn')}
            </Button>
          }
        >
          <p className="text-[0.8125rem] leading-5">
            {t('workspace.extra.workspaceOpsDeep.ownerCannotLeaveMsg', {
              organization: organizationName,
            })}
          </p>
        </DialogContent>
      </Dialog>
    )
  }

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => !next && onCancel()}
      title={t('workspace.extra.workspaceOpsDeep.leaveAgencyNamedTitle', {
        organization: organizationName,
      })}
      confirmLabel={t('workspace.extra.workspaceOpsDeep.leaveAgencyBtn')}
      tone="danger"
      isPending={isPending}
      onConfirm={onConfirm}
    >
      <div className="space-y-3 text-[0.8125rem] leading-5">
        {error ? <Alert tone="critical">{error}</Alert> : null}
        <p>{t('workspace.extra.workspaceOpsDeep.leaveAgencyBody')}</p>
        <p className="text-ink-muted">
          {t('workspace.extra.workspaceOpsDeep.leaveAgencyReinviteNote')}
        </p>
      </div>
    </ConfirmDialog>
  )
}

// -----------------------------------------------------------------------------

export interface TransferOwnershipDialogProps {
  member: TeamMemberRow | null
  organizationName: string
  isPending: boolean
  onCancel: () => void
  onConfirm: (outgoingRole: Exclude<OrgRole, 'owner'>) => Promise<void>
}

/**
 * Ownership transfer.
 *
 * More weight than a role change, and less noise than a deletion: this is a
 * deliberate handover, not an accident waiting to happen, so the copy is serious
 * and the styling is not. The one thing it insists on is that the outgoing owner
 * chooses what they keep, because "and then what am I?" is the question the
 * dialog exists to answer.
 */
export function TransferOwnershipDialog({
  member,
  organizationName,
  isPending,
  onCancel,
  onConfirm,
}: TransferOwnershipDialogProps) {
  const { t } = useAppTranslation()
  const [outgoingRole, setOutgoingRole] = useState<Exclude<OrgRole, 'owner'>>('admin')
  const [error, setError] = useState<string | null>(null)

  const [shownFor, setShownFor] = useState<string | null>(null)
  if (member && member.user_id !== shownFor) {
    setShownFor(member.user_id)
    setOutgoingRole('admin')
    setError(null)
  }

  const submit = async () => {
    setError(null)
    try {
      await onConfirm(outgoingRole)
    } catch (cause) {
      setError(toErrorMessage(cause))
    }
  }

  return (
    <Dialog open={member !== null} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent
        title={t('workspace.extra.workspaceOpsDeep.transferOwnershipTitle')}
        description={t('workspace.extra.workspaceOpsDeep.newOwnerDesc', {
          organization: organizationName,
        })}
        size="md"
        footer={
          <>
            <Button variant="ghost" onClick={onCancel} disabled={isPending}>
              {t('workspace.extra.workspaceOpsDeep.cancelBtn')}
            </Button>
            <Button variant="primary" onClick={() => void submit()} isLoading={isPending}>
              {t('workspace.extra.workspaceOpsDeep.transferOwnershipTitle')}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {error ? <Alert tone="critical">{error}</Alert> : null}

          <div className="border-line rounded-md border p-3">
            <p className="text-[0.8125rem] leading-5">
              <span className="font-medium">{member?.display_name}</span>{' '}
              {t('workspace.extra.workspaceOpsDeep.becomesOwnerOf', {
                organization: organizationName,
              })}
            </p>
            <p className="text-ink-muted mt-1 text-[0.75rem] leading-4">{member?.email}</p>
          </div>

          <Field
            label={t('workspace.extra.workspaceOpsDeep.yourRoleAfterwardsLabel')}
            hint={ROLE_SUMMARY[outgoingRole]}
          >
            <Select
              value={outgoingRole}
              onChange={(event) => setOutgoingRole(event.target.value as Exclude<OrgRole, 'owner'>)}
              options={(['admin', 'manager', 'staff'] as const).map((value) => ({
                value,
                label: ROLE_LABELS[value],
              }))}
            />
          </Field>

          <ul className="text-ink-muted list-disc space-y-1 ps-5 text-[0.8125rem] leading-5">
            <li>{t('workspace.extra.workspaceOpsDeep.transferBullet1')}</li>
            <li>{t('workspace.extra.workspaceOpsDeep.transferBullet2')}</li>
            <li>{t('workspace.extra.workspaceOpsDeep.transferBullet3')}</li>
          </ul>
        </div>
      </DialogContent>
    </Dialog>
  )
}
