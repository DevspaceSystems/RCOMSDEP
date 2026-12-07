/**
 * RCOMSDEP authorization — RBAC + record-level scoping.
 *
 * Model (PRD v0.2 §3, §4.1):
 * - Users hold roles (multi-role). Some roles are granted to a user only within a
 *   department or user scope ("scoped grants"), e.g. HOD of Mining, Finance of Finance.
 * - Records are visible when the user has the module permission and one of:
 *     * owns the record (requester/initiator/owner),
 *     * is assigned to it (workflow owner / memo reviewer),
 *     * their department scope covers the record's department,
 *     * they hold a role that grants visibility (configurable).
 * - Confidential records are restricted by default: HR appraisals need the
 *   appraisal view_others permission; confidential correspondence needs
 *   correspondence read_confidential; confidential documents need
 *   documents view_confidential.
 * - CC/BCC do not confer edit or approval rights.
 */
import { query, queryOne } from './db.mjs'
import { utcNow, utcToday, parseJsonArray, parseJsonObject } from './util.mjs'

// ---------------------------------------------------------------------------
// Snapshots
// ---------------------------------------------------------------------------

export async function getUserSnapshot(userId) {
  const user = await queryOne('SELECT * FROM users WHERE id = ?', [userId])
  if (!user) return null

  const [roleRows] = await query(
    `SELECT DISTINCT r.id, r.name, r.category, r.active
     FROM user_role_assignments a
     JOIN roles r ON r.id = a.role_id
     WHERE a.user_id = ?
       AND (a.effective_from <= ? OR a.effective_from IS NULL)
       AND (a.effective_to IS NULL OR a.effective_to >= ?)
       AND r.active = 1`,
    [userId, utcToday(), utcToday()],
  )
  const [grantRows] = await query(
    `SELECT * FROM role_grants
     WHERE user_id = ?
       AND (effective_from <= ? OR effective_from IS NULL)
       AND (effective_to IS NULL OR effective_to >= ?)`,
    [userId, utcToday(), utcToday()],
  )
  const [delegationRows] = await query(
    `SELECT * FROM delegations
     WHERE owner_user_id = ? AND revoked = 0
       AND starts_at <= ? AND (ends_at IS NULL OR ends_at >= ?)`,
    [userId, utcNow(), utcNow()],
  )

  return {
    ...user,
    roles: roleRows.map((r) => ({ id: r.id, name: r.name, category: r.category })),
    roleNames: roleRows.map((r) => r.name),
    grants: grantRows,
    delegations: delegationRows,
  }
}

export function hasRole(snapshot, roleName) {
  return snapshot.roles.some((r) => r.name === roleName)
}

export function isHodOf(snapshot, departmentId) {
  if (!hasRole(snapshot, 'HOD')) return false
  if (!departmentId) return false
  // Scoped grant (primary), or user's own department head.
  const grant = snapshot.grants.find(
    (g) => g.role_id === roleIdOf(snapshot, 'HOD') && g.scope_type === 'department' && g.scope_value,
  )
  const deptMatch = Number(grant?.scope_value) === Number(departmentId)
  const ownDept = snapshot.department_id === Number(departmentId)
  return grant ? deptMatch : ownDept
}

async function roleIdOf(snapshot, roleName) {
  const row = await queryOne('SELECT id FROM roles WHERE name = ?', [roleName])
  return row ? row.id : null
}

// ---------------------------------------------------------------------------
// Permissions
// ---------------------------------------------------------------------------

export async function userPermissions(userId) {
  const [rows] = await query(
    `SELECT rp.permission_id, p.resource, p.action, p.scope
     FROM user_role_assignments a
     JOIN roles r ON r.id = a.role_id
     JOIN role_permissions rp ON rp.role_id = r.id
     JOIN permissions p ON p.id = rp.permission_id
     WHERE a.user_id = ?
       AND r.active = 1
       AND (a.effective_from <= ? OR a.effective_from IS NULL)
       AND (a.effective_to IS NULL OR a.effective_to >= ?)
       AND p.active = 1
     GROUP BY rp.permission_id`,
    [userId, utcToday(), utcToday()],
  )
  return rows
}

export async function hasPermission(userId, resource, action) {
  const rows = await userPermissions(userId)
  return rows.some((p) => p.resource === resource && p.action === action)
}

export async function hasAnyPermission(userId, perms) {
  const rows = await userPermissions(userId)
  const set = new Set(rows.map((p) => `${p.resource}:${p.action}`))
  return perms.some((p) => set.has(`${p.resource}:${p.action}`))
}

export async function requireModuleAccess(userId, resource, action = 'read') {
  const ok = await hasPermission(userId, resource, action)
  if (!ok) {
    const error = new Error(`Not authorized: ${resource}`)
    error.status = 403
    throw error
  }
}

// ---------------------------------------------------------------------------
// Department scopes
// ---------------------------------------------------------------------------

export function getDepartmentScope(snapshot) {
  const scope = new Set()
  if (snapshot.department_id) scope.add(Number(snapshot.department_id))
  for (const grant of snapshot.grants) {
    if (grant.scope_type === 'department' && grant.scope_value) scope.add(Number(grant.scope_value))
    if (grant.scope_type === 'global') scope.add('*') // universal scope marker
  }
  return scope
}

export function isGlobalScope(scope) {
  return scope.has('*')
}

export function canSeeDepartment(snapshot, departmentId) {
  if (!departmentId) return false
  const scope = getDepartmentScope(snapshot)
  return scope.has('*') || scope.has(Number(departmentId))
}

// ---------------------------------------------------------------------------
// Approver resolution (data-driven workflow engine support)
// ---------------------------------------------------------------------------

export async function isActiveDelegate(userId) {
  const [rows] = await query(
    'SELECT 1 AS ok FROM delegations WHERE delegate_user_id = ? AND revoked = 0 AND starts_at <= ? AND (ends_at IS NULL OR ends_at >= ?) LIMIT 1',
    [userId, utcNow(), utcNow()],
  )
  return rows.length > 0
}

export async function getDelegateFor(ownerUserId) {
  const now = utcNow()
  const delegation = await queryOne(
    `SELECT delegate_user_id, id FROM delegations
     WHERE owner_user_id = ? AND revoked = 0
       AND starts_at <= ? AND (ends_at IS NULL OR ends_at >= ?)
     ORDER BY starts_at DESC LIMIT 1`,
    [ownerUserId, now, now],
  )
  return delegation ? delegation.delegate_user_id : null
}

export async function resolveApprover(userId, resolver) {
  if (!resolver) return []
  const type = resolver.type
  const value = resolver.value
  const snap = await getUserSnapshot(userId)
  switch (type) {
    case 'user': {
      const target = Number(value)
      return target ? [target] : []
    }
    case 'role': {
      // Anyone holding the named role (and within the user's department scope when required).
      const [rows] = await query(
        `SELECT DISTINCT a.user_id
         FROM user_role_assignments a
         JOIN roles r ON r.id = a.role_id
         WHERE r.name = ? AND r.active = 1
           AND (a.effective_from <= ? OR a.effective_from IS NULL)
           AND (a.effective_to IS NULL OR a.effective_to >= ?)`,
        [value, utcToday(), utcToday()],
      )
      return rows.map((r) => Number(r.user_id))
    }
    case 'department_role': {
      const parts = String(value).split('|')
      const dept = await queryOne('SELECT id FROM departments WHERE code = ?', [parts[0]])
      if (!dept) return []
      const roleName = parts[1]
      const [rows] = await query(
        `SELECT DISTINCT a.user_id
         FROM user_role_assignments a
         JOIN roles r ON r.id = a.role_id
         JOIN role_grants g ON g.user_id = a.user_id AND g.role_id = r.id
         WHERE r.name = ? AND g.scope_type = 'department' AND g.scope_value = ?
           AND r.active = 1
           AND (a.effective_from <= ? OR a.effective_from IS NULL)
           AND (a.effective_to IS NULL OR a.effective_to >= ?)`,
        [roleName, String(dept.id), utcToday(), utcToday()],
      )
      return rows.map((r) => Number(r.user_id))
    }
    case 'manager': {
      if (!snap.manager_id) return []
      const delegate = await getDelegateFor(snap.manager_id)
      return delegate ? [delegate] : [snap.manager_id]
    }
    case 'hod': {
      const deptId = snap.department_id
      if (!deptId) return []
      const dept = await queryOne('SELECT head_user_id FROM departments WHERE id = ?', [deptId])
      if (!dept?.head_user_id) return []
      const delegate = await getDelegateFor(dept.head_user_id)
      return delegate ? [delegate] : [dept.head_user_id]
    }
    case 'manager_or_hod': {
      const out = []
      if (snap.manager_id) out.push(snap.manager_id)
      const dept = snap.department_id ? await queryOne('SELECT head_user_id FROM departments WHERE id = ?', [snap.department_id]) : null
      if (dept?.head_user_id && !out.includes(dept.head_user_id)) out.push(dept.head_user_id)
      // Delegations apply to both resolvers.
      const mapped = []
      for (const id of out) {
        const delegate = await getDelegateFor(id)
        mapped.push(delegate ? delegate : id)
      }
      return [...new Set(mapped)]
    }
    case 'delegate_of': {
      const ownerId = Number(value)
      const delegate = await getDelegateFor(ownerId)
      return delegate ? [delegate] : []
    }
    case 'department': {
      const deptId = Number(value)
      const [rows] = await query(
        'SELECT id FROM users WHERE department_id = ? AND employment_status = ?',
        [deptId, 'active'],
      )
      return rows.map((r) => Number(r.id))
    }
    default:
      return []
  }
}

// ---------------------------------------------------------------------------
// Self-approval prevention (separation of duties)
// ---------------------------------------------------------------------------

export function isSelfApproval(snapshot, initiatorId) {
  return Number(snapshot.id) === Number(initiatorId)
}

// ---------------------------------------------------------------------------
// User summary for API responses
// ---------------------------------------------------------------------------

export async function userSummary(userId) {
  const snap = await getUserSnapshot(userId)
  if (!snap) return null
  const dept = snap.department_id
    ? await queryOne('SELECT code, name FROM departments WHERE id = ?', [snap.department_id])
    : null
  const manager = snap.manager_id ? await queryOne('SELECT first_name, last_name FROM users WHERE id = ?', [snap.manager_id]) : null
  return {
    id: snap.id,
    employee_no: snap.employee_no,
    name: `${snap.first_name} ${snap.last_name}`,
    email: snap.work_email,
    job_title: snap.job_title,
    department_id: snap.department_id,
    department: dept ? dept.code : null,
    department_name: dept ? dept.name : null,
    manager_id: snap.manager_id,
    manager_name: manager ? `${manager.first_name} ${manager.last_name}` : null,
    employment_status: snap.employment_status,
    roles: snap.roleNames,
    scope_global: getDepartmentScope(snap).has('*'),
  }
}

export async function departmentScopeList(snapshot) {
  const scope = getDepartmentScope(snapshot)
  if (scope.has('*')) {
    const [rows] = await query('SELECT id, code FROM departments WHERE active = 1')
    return rows.map((r) => Number(r.id))
  }
  return [...scope].filter((id) => typeof id === 'number')
}

// ---------------------------------------------------------------------------
// BCC visibility helper (HR/finance/management/audit see BCC, ordinary recipients do not)
// ---------------------------------------------------------------------------

export async function canSeeBcc(snapshot, resource) {
  const confidentialActions = {
    memo: ['view_confidential'],
  }
  return hasAnyPermission(snapshot.id, confidentialActions[resource] ?? ['view_confidential', 'manage'])
}

export { getUserSnapshot as user, parseJsonObject, parseJsonArray }
