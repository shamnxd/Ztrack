import { Search, SearchX, UserPlus } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'

import { ErrorState } from '@/components/feedback/ErrorState'
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Input,
  PageHeader,
  Select,
  useToast,
} from '@/components/ui'
import { InvitationsPanel } from '@/features/team/components/InvitationsPanel'
import { InviteDialog } from '@/features/team/components/InviteDialog'
import { ManualLinkDialog } from '@/features/team/components/ManualLinkDialog'
import {
  ChangeRoleDialog,
  LeaveOrganizationDialog,
  RemoveMemberDialog,
  TransferOwnershipDialog,
} from '@/features/team/components/MembershipDialogs'
import { TeamActivity } from '@/features/team/components/TeamActivity'
import { TeamMembersTable } from '@/features/team/components/TeamMembersTable'
import { recordManualLinkShown } from '@/features/team/api'
import { assignableRoles } from '@/features/team/domain'
import { matchesArabicSearch } from '@/lib/i18n/arabic'
import {
  EVENTS_PAGE_SIZE,
  INVITATIONS_PAGE_SIZE,
  useChangeMemberRole,
  useInviteMember,
  useLeaveOrganization,
  useRemoveMember,
  useResendInvitation,
  useRevokeInvitation,
  useTeamEvents,
  useTeamInvitations,
  useTeamMembers,
  useTransferOwnership,
} from '@/features/team/queries'
import {
  useOrganization,
  usePermission,
  useWorkspace,
} from '@/features/workspace/workspace-context'
import { ROLE_LABELS } from '@/lib/authz/permissions'
import { useAppTranslation } from '@/lib/i18n/i18n'
import { toErrorMessage } from '@/lib/supabase/errors'
import type { OrgRole, TeamInvitationRow, TeamMemberRow } from '@/types/database'

/**
 * Team.
 *
 * One workspace with three sections — who is here, who has been invited, and
 * what has changed — rather than three pages that each know a third of the
 * answer. Everything below `staff` sees is the roster; invitations and history
 * are an administrator's, because both name people who are not members.
 *
 * Nothing on this page is a security control. Every action it offers is decided
 * again by the database, which holds the only copy of the rules; hiding a button
 * spares somebody a refusal, it does not create one.
 */
export function TeamPage() {
  const { t, locale: activeLocale } = useAppTranslation()
  const organization = useOrganization()
  const locale = activeLocale || organization.locale
  const { role } = useWorkspace()
  const toast = useToast()

  const canManage = usePermission('team.invite')
  const canSeeHistory = usePermission('team.history')

  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState<'all' | OrgRole>('all')
  const [showHistory, setShowHistory] = useState(false)
  const [eventPage, setEventPage] = useState(0)
  const [invitationPage, setInvitationPage] = useState(0)
  const [inviteOpen, setInviteOpen] = useState(false)

  const [roleTarget, setRoleTarget] = useState<TeamMemberRow | null>(null)
  const [removeTarget, setRemoveTarget] = useState<TeamMemberRow | null>(null)
  const [transferTarget, setTransferTarget] = useState<TeamMemberRow | null>(null)
  const [leaveOpen, setLeaveOpen] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [busyInvitation, setBusyInvitation] = useState<string | null>(null)
  /**
   * The one-time link, when nothing could carry the invitation.
   *
   * Held here rather than inside whichever dialog produced it, because both
   * inviting somebody and sending an existing invitation again can end this way
   * — and a resend that rotates the token and then throws the new link away
   * leaves an administrator strictly worse off than before they clicked.
   */
  const [manualLink, setManualLink] = useState<{
    link: string
    roleLabel: string
    email: string
    detail: string | null
    emailSent: boolean
  } | null>(null)
  const lastIssueDeliveryRef = useRef<string | null>(null)

  /**
   * Shows the invite link dialog and records manual disclosure when no email was sent.
   */
  const showManualLink = (
    invitationId: string | null,
    link: string,
    roleLabel: string,
    email: string,
    detail: string | null,
    delivery?: string | null,
  ) => {
    const resolvedDelivery = delivery ?? lastIssueDeliveryRef.current
    lastIssueDeliveryRef.current = null
    const emailSent = resolvedDelivery === 'accepted_by_provider'
    setManualLink({ link, roleLabel, email, detail, emailSent })
    if (invitationId && !emailSent) void recordManualLinkShown(invitationId)
  }

  const membersQuery = useTeamMembers()
  const invitationsQuery = useTeamInvitations(showHistory, invitationPage, canManage)
  const eventsQuery = useTeamEvents(eventPage, canSeeHistory)

  const invite = useInviteMember()
  const resend = useResendInvitation()
  const revoke = useRevokeInvitation()
  const changeRole = useChangeMemberRole()
  const remove = useRemoveMember()
  const leave = useLeaveOrganization()
  const transfer = useTransferOwnership()

  const members = useMemo(() => membersQuery.data ?? [], [membersQuery.data])

  const filtered = useMemo(() => {
    return members.filter((member) => {
      if (roleFilter !== 'all' && member.role !== roleFilter) return false
      return matchesArabicSearch(search, [member.display_name, member.email])
    })
  }, [members, search, roleFilter])

  const invitations = useMemo(() => {
    const rows = invitationsQuery.data ?? []
    return rows.filter((row) => matchesArabicSearch(search, [row.email]))
  }, [invitationsQuery.data, search])

  const events = eventsQuery.data ?? []
  const eventTotal = events[0]?.total_count ?? 0
  const invitationTotal = invitationsQuery.data?.[0]?.total_count ?? 0
  const invitationsFiltered = search.trim().length > 0

  const canInviteRoles = assignableRoles(role, 'staff')

  /*
   * A failed read is not an empty team.
   *
   * Rendering "No members" because a query errored tells an owner their agency
   * is empty, which is a factual claim about their business that the product has
   * no basis for. The error is shown as an error.
   */
  if (membersQuery.isError) {
    return (
      <div className="space-y-6">
        <PageHeader title={t('workspace.extra.workspaceOpsDeep.teamFallbackTitle')} />
        <Card>
          <ErrorState error={membersQuery.error} onRetry={() => void membersQuery.refetch()} />
        </Card>
      </div>
    )
  }

  const handleRemove = () => {
    if (!removeTarget) return
    setActionError(null)
    remove.mutate(removeTarget.user_id, {
      onSuccess: () => {
        toast.success(
          t('workspace.extra.workspaceOpsDeep.memberRemovedToast'),
          t('workspace.extra.workspaceOpsDeep.memberRemovedDesc', {
            name: removeTarget.display_name,
          }),
        )
        setRemoveTarget(null)
      },
      onError: (error) => setActionError(toErrorMessage(error)),
    })
  }

  const handleLeave = () => {
    setActionError(null)
    leave.mutate(undefined, {
      onSuccess: () => setLeaveOpen(false),
      onError: (error) => setActionError(toErrorMessage(error)),
    })
  }

  const handleResend = (invitation: TeamInvitationRow) => {
    setBusyInvitation(invitation.id)
    resend.mutate(invitation.id, {
      onSettled: () => setBusyInvitation(null),
      onSuccess: (result) => {
        if (result.manualLink) {
          // A link is a bearer secret, so it never goes in a toast — it goes in
          // the dialog that says what it is.
          showManualLink(
            invitation.id,
            result.manualLink,
            ROLE_LABELS[invitation.role],
            invitation.email,
            result.deliveryDetail,
            result.delivery,
          )
          return
        }
        toast.success(
          t('workspace.extra.workspaceOpsDeep.invitationResentToast'),
          t('workspace.extra.workspaceOpsDeep.previousLinkInvalidDesc'),
        )
      },
      onError: (error) =>
        toast.error(
          t('workspace.extra.workspaceOpsDeep.couldNotResendToast'),
          toErrorMessage(error),
        ),
    })
  }

  const handleRevoke = (invitation: TeamInvitationRow) => {
    setBusyInvitation(invitation.id)
    revoke.mutate(
      {
        invitationId: invitation.id,
        reason: t('workspace.extra.workspaceOpsDeep.withdrawnByAdminReason'),
      },
      {
        onSettled: () => setBusyInvitation(null),
        onSuccess: () =>
          toast.success(
            t('workspace.extra.workspaceOpsDeep.invitationWithdrawnToast'),
            t('workspace.extra.workspaceOpsDeep.withdrawnLinkInvalidDesc'),
          ),
        onError: (error) =>
          toast.error(
            t('workspace.extra.workspaceOpsDeep.couldNotWithdrawToast'),
            toErrorMessage(error),
          ),
      },
    )
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('workspace.pages.teamTitle')}
        description={t('workspace.pages.teamDesc')}
        actions={
          canManage ? (
            <Button
              variant="primary"
              leadingIcon={<UserPlus />}
              onClick={() => setInviteOpen(true)}
            >
              {t('workspace.extra.workspaceOpsDeep.inviteMemberBtn')}
            </Button>
          ) : undefined
        }
      />

      <Card>
        <CardHeader
          title={t('workspace.extra.peopleAndSettingsUi.membersTitle')}
          description={
            membersQuery.isPending
              ? undefined
              : t('workspace.extra.workspaceOpsDeep.peopleWithAccess', {
                  count: members.length,
                  unit:
                    members.length === 1
                      ? t('workspace.extra.workspaceOpsDeep.personSingle')
                      : t('workspace.extra.workspaceOpsDeep.personPlural'),
                })
          }
          actions={
            members.length > 4 ? (
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-full sm:w-56">
                  <Search
                    className="text-ink-subtle pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2"
                    aria-hidden="true"
                  />
                  <Input
                    aria-label={t('workspace.extra.peopleAndSettingsUi.searchMembers')}
                    placeholder={t('workspace.extra.peopleAndSettingsUi.nameOrEmail')}
                    className="h-8 ps-8 text-[0.8125rem]"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                  />
                </div>
                <Select
                  aria-label={t('workspace.extra.workspaceOpsDeep.filterByRoleAria')}
                  className="h-8 w-40 text-[0.8125rem]"
                  value={roleFilter}
                  onChange={(event) => setRoleFilter(event.target.value as 'all' | OrgRole)}
                  options={[
                    { value: 'all', label: t('workspace.extra.workspaceOpsDeep.everyRoleOption') },
                    {
                      value: 'owner',
                      label: t('workspace.extra.workspaceOpsDeep.ownerRoleOption'),
                    },
                    {
                      value: 'admin',
                      label: t('workspace.extra.workspaceOpsDeep.administratorsOption'),
                    },
                    {
                      value: 'manager',
                      label: t('workspace.extra.workspaceOpsDeep.managersOption'),
                    },
                    { value: 'staff', label: t('workspace.extra.workspaceOpsDeep.staffOption') },
                  ]}
                />
              </div>
            ) : undefined
          }
        />
        <CardBody className="p-0">
          {!membersQuery.isPending && filtered.length === 0 ? (
            <EmptyState
              size="sm"
              icon={SearchX}
              title={t('workspace.extra.workspaceOpsDeep.noMemberMatchesTitle')}
              description={t('workspace.extra.workspaceOpsDeep.noMemberMatchesDesc')}
            />
          ) : (
            <TeamMembersTable
              members={filtered}
              actorRole={role}
              locale={locale}
              timeZone={organization.time_zone}
              isLoading={membersQuery.isPending}
              onChangeRole={setRoleTarget}
              onRemove={(member) => {
                setActionError(null)
                setRemoveTarget(member)
              }}
              onTransferOwnership={setTransferTarget}
              onLeave={() => {
                setActionError(null)
                setLeaveOpen(true)
              }}
            />
          )}
        </CardBody>
      </Card>

      {canManage ? (
        <Card>
          <CardHeader
            title={t('workspace.extra.workspaceOpsDeep.invitationsTitle')}
            description={
              showHistory
                ? t('workspace.extra.workspaceOpsDeep.invitationsHistoryDesc')
                : t('workspace.extra.workspaceOpsDeep.invitationsOutstandingDesc')
            }
            actions={
              <div className="flex items-center gap-2">
                {invitationTotal > INVITATIONS_PAGE_SIZE ? (
                  <Badge tone="neutral">
                    {t('workspace.extra.workspaceOpsDeep.totalBadge', {
                      count: invitationTotal,
                    })}
                  </Badge>
                ) : null}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setShowHistory((value) => !value)
                    setInvitationPage(0)
                  }}
                >
                  {showHistory
                    ? t('workspace.extra.workspaceOpsDeep.showOutstandingOnlyBtn')
                    : t('workspace.extra.workspaceOpsDeep.showAllHistoryBtn')}
                </Button>
              </div>
            }
          />
          <CardBody className="p-0">
            {invitationsQuery.isError ? (
              <ErrorState
                error={invitationsQuery.error}
                onRetry={() => void invitationsQuery.refetch()}
              />
            ) : (
              <InvitationsPanel
                invitations={invitations}
                locale={locale}
                timeZone={organization.time_zone}
                isLoading={invitationsQuery.isPending}
                showingHistory={showHistory}
                isFiltered={invitationsFiltered}
                canManage={canManage}
                pendingId={busyInvitation}
                onResend={handleResend}
                onRevoke={handleRevoke}
                onInvite={() => setInviteOpen(true)}
              />
            )}

            {/*
              Without this the list was pinned to the first twenty rows while the
              header cheerfully reported a larger total, so the twenty-first
              invitation could never be resent or withdrawn from the interface.
            */}
            {invitationTotal > INVITATIONS_PAGE_SIZE ? (
              <div className="border-line flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3">
                <p className="text-ink-subtle text-[0.75rem]">
                  {t('workspace.extra.workspaceOpsDeep.paginationRangeOfTotal', {
                    start: invitationPage * INVITATIONS_PAGE_SIZE + 1,
                    end: Math.min((invitationPage + 1) * INVITATIONS_PAGE_SIZE, invitationTotal),
                    total: invitationTotal,
                  })}
                </p>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={invitationPage === 0 || invitationsQuery.isFetching}
                    onClick={() => setInvitationPage((page) => page - 1)}
                  >
                    {t('workspace.extra.workspaceOpsDeep.newerBtn')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={
                      (invitationPage + 1) * INVITATIONS_PAGE_SIZE >= invitationTotal ||
                      invitationsQuery.isFetching
                    }
                    onClick={() => setInvitationPage((page) => page + 1)}
                  >
                    {t('workspace.extra.workspaceOpsDeep.olderBtn')}
                  </Button>
                </div>
              </div>
            ) : null}
          </CardBody>
        </Card>
      ) : null}

      {canSeeHistory ? (
        <Card>
          <CardHeader
            title={t('workspace.extra.workspaceOpsDeep.recentActivityTitle')}
            description={t('workspace.extra.workspaceOpsDeep.recentActivityDesc')}
          />
          <CardBody className="p-0">
            {eventsQuery.isError ? (
              <ErrorState error={eventsQuery.error} onRetry={() => void eventsQuery.refetch()} />
            ) : (
              <TeamActivity
                events={events}
                locale={locale}
                timeZone={organization.time_zone}
                isLoading={eventsQuery.isPending}
                page={eventPage}
                pageSize={EVENTS_PAGE_SIZE}
                total={eventTotal}
                isFetchingMore={eventsQuery.isFetching}
                onPageChange={setEventPage}
              />
            )}
          </CardBody>
        </Card>
      ) : null}

      <InviteDialog
        open={inviteOpen}
        onOpenChange={setInviteOpen}
        actorRole={role}
        assignableRoles={canInviteRoles}
        isPending={invite.isPending}
        onSubmit={async (input) => {
          const result = await invite.mutateAsync(input)
          lastIssueDeliveryRef.current = result.delivery
          return result
        }}
        onManualLink={(invitationId, link, roleLabel, email, detail) =>
          showManualLink(invitationId, link, roleLabel, email, detail)
        }
      />

      <ManualLinkDialog
        link={manualLink?.link ?? null}
        roleLabel={manualLink?.roleLabel ?? ''}
        email={manualLink?.email ?? null}
        detail={manualLink?.detail ?? null}
        emailSent={manualLink?.emailSent ?? false}
        onClose={() => {
          setManualLink(null)
          // Nothing keeps a copy: the mutation cache held the resolved value,
          // token and all, long after the dialog said "shown once".
          invite.reset()
          resend.reset()
        }}
      />

      <ChangeRoleDialog
        member={roleTarget}
        actorRole={role}
        isPending={changeRole.isPending}
        onCancel={() => setRoleTarget(null)}
        onConfirm={async (nextRole, nextOverrides) => {
          if (!roleTarget) return
          await changeRole.mutateAsync({
            userId: roleTarget.user_id,
            role: nextRole,
            permissionOverrides: nextOverrides,
          })
          if (nextRole === roleTarget.role) {
            toast.success(
              t('workspace.extra.workspaceOpsDeep.permissionsUpdatedToast'),
              t('workspace.extra.workspaceOpsDeep.customRbacUpdatedDesc', {
                name: roleTarget.display_name,
              }),
            )
          } else {
            toast.success(
              t('workspace.extra.workspaceOpsDeep.roleChangedToast'),
              t('workspace.extra.workspaceOpsDeep.memberIsNowRoleDesc', {
                name: roleTarget.display_name,
                role: ROLE_LABELS[nextRole],
              }),
            )
          }
          setRoleTarget(null)
        }}
      />

      <RemoveMemberDialog
        member={removeTarget}
        isPending={remove.isPending}
        error={actionError}
        onCancel={() => setRemoveTarget(null)}
        onConfirm={handleRemove}
      />

      <TransferOwnershipDialog
        member={transferTarget}
        organizationName={organization.name}
        isPending={transfer.isPending}
        onCancel={() => setTransferTarget(null)}
        onConfirm={async (outgoingRole) => {
          if (!transferTarget) return
          await transfer.mutateAsync({ userId: transferTarget.user_id, outgoingRole })
          toast.success(
            t('workspace.extra.workspaceOpsDeep.ownershipTransferredToast'),
            t('workspace.extra.workspaceOpsDeep.ownershipTransferredDesc', {
              name: transferTarget.display_name,
              organization: organization.name,
              role: ROLE_LABELS[outgoingRole],
            }),
          )
          setTransferTarget(null)
        }}
      />

      <LeaveOrganizationDialog
        open={leaveOpen}
        organizationName={organization.name}
        isOwner={role === 'owner'}
        isPending={leave.isPending}
        error={actionError}
        onCancel={() => setLeaveOpen(false)}
        onConfirm={handleLeave}
      />
    </div>
  )
}
