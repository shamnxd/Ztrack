import { Check, Lock, Minus, RotateCcw } from 'lucide-react'

import { Badge } from '@/components/ui'
import { type PermissionOverrides, ROLE_LABELS, can } from '@/lib/authz/permissions'
import { cn } from '@/lib/utils/cn'
import type { OrgRole } from '@/types/database'

import {
  ACTION_COLUMNS,
  RBAC_MATRIX,
  applyPermissionCellToggle,
  countAllowed,
  countCustomCells,
  lockReasonFor,
} from '../rbac-matrix'

export interface RolePermissionsMatrixProps {
  role: OrgRole
  overrides?: PermissionOverrides | null
  editable?: boolean
  actorRole?: OrgRole | null
  onChange?: (nextOverrides: Record<string, boolean>) => void
}

/**
 * Displays and optionally edits the action-level (View / Create / Edit / Delete)
 * RBAC matrix for a team member or invitation role.
 */
export function RolePermissionsMatrix({
  role,
  overrides,
  editable = false,
  actorRole,
  onChange,
}: RolePermissionsMatrixProps) {
  const { allowed, total } = countAllowed(role, overrides)
  const customCells = countCustomCells(role, overrides)

  return (
    <div className="border-line bg-surface rounded-md border">
      <div className="border-line bg-surface-muted flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-ink text-[0.75rem] font-semibold">
            RBAC permissions · {ROLE_LABELS[role]}
          </span>
          {customCells > 0 ? <Badge tone="brand">Custom</Badge> : null}
        </div>
        <div className="flex items-center gap-2">
          {editable && customCells > 0 && onChange ? (
            <button
              type="button"
              onClick={() => onChange({})}
              className="text-brand-600 hover:text-brand-700 inline-flex items-center gap-1 text-[0.75rem] font-medium"
            >
              <RotateCcw className="size-3" aria-hidden="true" />
              Reset defaults
            </button>
          ) : null}
          <Badge tone="neutral">
            {allowed} of {total} actions allowed
          </Badge>
        </div>
      </div>

      {editable ? (
        <p className="border-line bg-surface text-ink-subtle border-b px-3.5 py-1.5 text-[0.6875rem]">
          Click any permission below to customize what this member can view, create, edit, or
          delete.
        </p>
      ) : null}

      <div className="overflow-x-auto">
        <table
          className="w-full border-collapse text-[0.75rem]"
          aria-label={`${ROLE_LABELS[role]} role permissions`}
        >
          <thead>
            <tr className="border-line bg-surface-muted/50 text-ink-subtle border-b">
              <th scope="col" className="px-3.5 py-1.5 text-start font-medium">
                Module
              </th>
              {ACTION_COLUMNS.map((col) => (
                <th key={col.key} scope="col" className="w-16 px-2 py-1.5 text-center font-medium">
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-line divide-y">
            {RBAC_MATRIX.map((row, rowIndex) => (
              <tr key={row.module} className="hover:bg-surface-muted/40">
                <th scope="row" className="px-3.5 py-1.5 text-start font-medium">
                  <span className="text-ink block">{row.module}</span>
                  {row.note ? (
                    <span className="text-ink-subtle block text-[0.6875rem] font-normal">
                      {row.note}
                    </span>
                  ) : null}
                </th>
                {ACTION_COLUMNS.map((col) => {
                  const spec = row[col.key]
                  if (!spec) {
                    return (
                      <td
                        key={col.key}
                        className="text-ink-subtle/50 px-2 py-1.5 text-center"
                        title="Not applicable"
                      >
                        <span className="sr-only">Not applicable</span>
                        <span aria-hidden="true">·</span>
                      </td>
                    )
                  }

                  const baseline = can(role, spec.primary)
                  const granted = can(role, spec.primary, overrides)
                  const isCustomized = granted !== baseline
                  const lockReason = lockReasonFor(spec.primary, role, actorRole)
                  const canToggle = editable && lockReason === null && Boolean(onChange)

                  if (canToggle && onChange) {
                    return (
                      <td key={col.key} className="px-2 py-1.5 text-center">
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={granted}
                          aria-label={`${row.module} ${col.label}`}
                          title={`Toggle ${row.module} ${col.label}`}
                          onClick={() =>
                            onChange(
                              applyPermissionCellToggle(
                                role,
                                overrides,
                                rowIndex,
                                col.key,
                                !granted,
                                actorRole,
                              ),
                            )
                          }
                          className={cn(
                            'inline-flex size-6 items-center justify-center rounded border transition-colors focus-visible:outline-2 focus-visible:outline-offset-1',
                            granted
                              ? 'border-positive-300 bg-positive-50 text-positive-700 hover:bg-positive-100'
                              : 'border-line bg-surface text-ink-subtle hover:border-ink-muted hover:bg-surface-muted',
                            isCustomized && 'ring-brand-500/45 ring-2',
                          )}
                        >
                          {granted ? (
                            <Check className="size-3.5" aria-hidden="true" />
                          ) : (
                            <Minus className="size-3" aria-hidden="true" />
                          )}
                          <span className="sr-only">
                            {granted ? `${col.label} allowed` : `${col.label} not allowed`}
                          </span>
                        </button>
                      </td>
                    )
                  }

                  return (
                    <td
                      key={col.key}
                      className="px-2 py-1.5 text-center"
                      title={lockReason ?? undefined}
                    >
                      <span
                        className={cn(
                          'inline-flex size-6 items-center justify-center rounded',
                          granted
                            ? 'bg-positive-50 text-positive-700'
                            : 'bg-surface-inset text-ink-subtle',
                          editable && lockReason && 'opacity-60',
                        )}
                      >
                        {editable && lockReason && !granted ? (
                          <Lock className="size-3" aria-hidden="true" />
                        ) : granted ? (
                          <Check className="size-3.5" aria-hidden="true" />
                        ) : (
                          <Minus className="size-3" aria-hidden="true" />
                        )}
                        <span className="sr-only">
                          {granted ? `${col.label} allowed` : `${col.label} not allowed`}
                        </span>
                      </span>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
