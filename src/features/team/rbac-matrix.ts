import {
  type Permission,
  type PermissionOverrides,
  can,
  requiredRoleFor,
} from '@/lib/authz/permissions'
import type { OrgRole } from '@/types/database'

export interface ActionCellSpec {
  /** Primary permission representing this cell in the summary & checked state. */
  readonly primary: Permission
  /** Companion permissions kept in sync when toggling this cell (e.g. customer docs with customers). */
  readonly group: readonly Permission[]
}

export interface ModulePermissionRow {
  readonly module: string
  readonly note?: string
  readonly view: ActionCellSpec | null
  readonly create: ActionCellSpec | null
  readonly edit: ActionCellSpec | null
  readonly remove: ActionCellSpec | null
}

const cell = (primary: Permission, ...companions: Permission[]): ActionCellSpec => ({
  primary,
  group: [primary, ...companions],
})

/**
 * Action-level RBAC matrix derived directly from `PERMISSIONS` so the breakdown
 * shown when adding or updating a team member never drifts from Postgres RLS.
 */
export const RBAC_MATRIX: readonly ModulePermissionRow[] = [
  {
    module: 'Rentals & AR',
    view: cell('rentals.view'),
    create: cell('rentals.create'),
    edit: cell('rentals.update'),
    remove: cell('rentals.delete'),
  },
  {
    module: 'Payments & Deposits',
    view: cell('payments.view'),
    create: cell('payments.create'),
    edit: cell('payments.update'),
    remove: cell('payments.delete'),
  },
  {
    module: 'Drivers',
    view: cell('drivers.view'),
    create: cell('drivers.create'),
    edit: cell('drivers.update'),
    remove: cell('drivers.delete'),
  },
  {
    module: 'Tolls & fines',
    view: cell('tolls.view'),
    create: cell('tolls.create'),
    edit: cell('tolls.update'),
    remove: cell('tolls.delete'),
  },
  {
    module: 'Customers & IDs',
    note: 'Edit includes archive',
    view: cell('customers.view', 'customerDocuments.view'),
    create: cell('customers.create', 'customerDocuments.create'),
    edit: cell('customers.update', 'customers.archive', 'customerDocuments.update'),
    remove: cell('customers.delete', 'customerDocuments.delete'),
  },
  {
    module: 'Vehicles & Docs',
    view: cell('vehicles.view', 'vehicleDocuments.view'),
    create: cell('vehicles.create', 'vehicleDocuments.create'),
    edit: cell('vehicles.update', 'vehicleDocuments.update'),
    remove: cell('vehicles.delete', 'vehicleDocuments.delete'),
  },
  {
    module: 'Maintenance',
    view: cell('maintenance.view'),
    create: cell('maintenance.create'),
    edit: cell('maintenance.update'),
    remove: cell('maintenance.delete'),
  },
  {
    module: 'GPS tracking',
    note: 'Create = connect provider, Edit = assign & sync',
    view: cell('gps.view'),
    create: cell('gps.connect'),
    edit: cell('gps.assign', 'gps.sync'),
    remove: null,
  },
  {
    module: 'Expenses',
    note: 'Edit includes void & vendors',
    view: cell('expenses.view'),
    create: cell('expenses.create', 'expenseVendors.manage'),
    edit: cell('expenses.update', 'expenses.void', 'expenseVendors.manage'),
    remove: cell('expenses.delete', 'expenseCategories.manage'),
  },
  {
    module: 'Accounts payable',
    note: 'Vendor bills & partial payouts',
    view: cell('payables.view'),
    create: cell('payables.create'),
    edit: cell('payables.update'),
    remove: cell('payables.delete'),
  },
  {
    module: 'Invoices & credits',
    view: cell('invoices.view'),
    create: cell('invoices.create'),
    edit: cell('invoices.update'),
    remove: cell('invoices.delete'),
  },
  {
    module: 'Financing',
    note: 'Delete draft is Owner-only',
    view: cell(
      'financing.view',
      'financingPayments.view',
      'financingDocuments.view',
      'lenders.view',
    ),
    create: cell(
      'financing.create',
      'financingPayments.create',
      'financingDocuments.create',
      'lenders.manage',
    ),
    edit: cell(
      'financing.update',
      'financingPayments.void',
      'financingDocuments.delete',
      'lenders.manage',
    ),
    remove: cell('financing.delete'),
  },
  {
    module: 'Reports',
    view: cell('reports.view'),
    create: null,
    edit: null,
    remove: null,
  },
  {
    module: 'Team',
    note: 'Create = invite, Edit = change role',
    view: cell('team.view'),
    create: cell('team.invite'),
    edit: cell('team.update'),
    remove: cell('team.remove'),
  },
  {
    module: 'Settings & Support',
    view: cell('organization.view'),
    create: null,
    edit: cell('organization.update'),
    remove: null,
  },
  {
    module: 'Billing',
    note: 'Owner-only',
    view: cell('billing.manage'),
    create: null,
    edit: cell('billing.manage'),
    remove: null,
  },
]

export const ACTION_COLUMNS: readonly {
  key: 'view' | 'create' | 'edit' | 'remove'
  label: string
}[] = [
  { key: 'view', label: 'View' },
  { key: 'create', label: 'Create' },
  { key: 'edit', label: 'Edit' },
  { key: 'remove', label: 'Delete' },
]

const ADMIN_ONLY_TEAM_PERMISSIONS = new Set<Permission>([
  'team.invite',
  'team.update',
  'team.remove',
  'team.history',
])

export function lockReasonFor(
  permission: Permission,
  targetRole: OrgRole,
  actorRole?: OrgRole | null,
): string | null {
  if (requiredRoleFor(permission) === 'owner') {
    return 'Owner-only permission'
  }
  if (
    ADMIN_ONLY_TEAM_PERMISSIONS.has(permission) &&
    targetRole !== 'admin' &&
    targetRole !== 'owner'
  ) {
    return 'Requires Administrator role'
  }
  if (actorRole && !can(actorRole, permission)) {
    return 'Requires a higher role to grant'
  }
  return null
}

/**
 * Computes the updated sparse override map when toggling an action cell for a role.
 * Automatically keeps View enabled when enabling write actions and clears write
 * actions when disabling View, storing only differences from `targetRole` defaults.
 */
export function applyPermissionCellToggle(
  targetRole: OrgRole,
  currentOverrides: PermissionOverrides | null | undefined,
  rowIndex: number,
  actionKey: 'view' | 'create' | 'edit' | 'remove',
  nextAllowed: boolean,
  actorRole?: OrgRole | null,
): Record<string, boolean> {
  const row = RBAC_MATRIX[rowIndex]
  const spec = row?.[actionKey]
  if (!row || !spec) return { ...(currentOverrides ?? {}) }

  const next: Record<string, boolean> = { ...(currentOverrides ?? {}) }

  const applySpec = (targetSpec: ActionCellSpec | null, desired: boolean) => {
    if (!targetSpec) return
    for (const permission of targetSpec.group) {
      if (lockReasonFor(permission, targetRole, actorRole) !== null) continue
      const baseline = can(targetRole, permission)
      if (desired === baseline) {
        delete next[permission]
      } else {
        next[permission] = desired
      }
    }
  }

  applySpec(spec, nextAllowed)

  // Enabling Create/Edit/Delete requires View on the module; disabling View disables writes.
  if (actionKey !== 'view' && nextAllowed && row.view) {
    const viewGranted = can(targetRole, row.view.primary, next)
    if (!viewGranted) applySpec(row.view, true)
  } else if (actionKey === 'view' && !nextAllowed) {
    applySpec(row.create, false)
    applySpec(row.edit, false)
    applySpec(row.remove, false)
  }

  return next
}

export function countAllowed(
  role: OrgRole,
  overrides?: PermissionOverrides | null,
): { allowed: number; total: number } {
  let allowed = 0
  let total = 0
  for (const row of RBAC_MATRIX) {
    for (const col of ACTION_COLUMNS) {
      const spec = row[col.key]
      if (!spec) continue
      total += 1
      if (can(role, spec.primary, overrides)) allowed += 1
    }
  }
  return { allowed, total }
}

export function countCustomCells(role: OrgRole, overrides?: PermissionOverrides | null): number {
  if (!overrides) return 0
  let count = 0
  for (const row of RBAC_MATRIX) {
    for (const col of ACTION_COLUMNS) {
      const spec = row[col.key]
      if (!spec) continue
      if (can(role, spec.primary, overrides) !== can(role, spec.primary)) {
        count += 1
      }
    }
  }
  return count
}
