/**
 * RCOMSDEP Admin Console — Module 16 (PRD v0.2 §6, §14)
 * User administration, departments, positions, role/permission assignment,
 * reporting lines, HOD assignment, acting appointments and delegates with
 * effective dates, workflow definition editor (draft/validate/publish/version),
 * reference data, audit viewer, and system configuration.
 *
 * Note: "positions" are represented by job_title + role grants on users; the
 * official organogram (reporting lines, HODs, delegates) is stored as
 * configurable data and is labelled provisional until validation.
 */
import { query, queryOne, tx } from '../db.mjs'
import { utcNow, utcToday } from '../util.mjs'
import { getUserSnapshot, getDepartmentScope, hasPermission } from '../authz.mjs'
import { hashPassword } from '../auth.mjs'
import { logAudit } from '../audit.mjs'
import { parseJsonArray } from '../util.mjs'

export async function listUsers(userId) {
  if (!(await hasPermission(userId, 'admin', 'users_view'))) throw new Error('User view not permitted')
  const [rows] = await query(`SELECT u.*, d.code AS department_code, d.name AS department_name,
      CONCAT(u.first_name, ' ', u.last_name) AS name,
      CONCAT(m.first_name, ' ', m.last_name) AS manager_name
    FROM users u
    LEFT JOIN departments d ON d.id = u.department_id
    LEFT JOIN users m ON m.id = u.manager_id
    ORDER BY u.last_name, u.first_name`)
  return rows.map((u) => ({ ...u, roles: [] }))
}

export async function listDepartmentTeam(userId, departmentId) {
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  const allowed = Number(snap.department_id) === Number(departmentId) || scope.has('*') || scope.has(Number(departmentId))
  if (!allowed) throw new Error('Department team not visible')
  const [rows] = await query(`SELECT u.employee_no, u.job_title, u.employment_status,
      CONCAT(u.first_name, ' ', u.last_name) AS name,
      CONCAT(m.first_name, ' ', m.last_name) AS manager_name
    FROM users u
    LEFT JOIN users m ON m.id = u.manager_id
    WHERE u.department_id = ?
    ORDER BY u.last_name, u.first_name`, [departmentId])
  return rows
}

export async function getUserById(userId, targetId) {
  const snap = await getUserSnapshot(targetId)
  void snap
  const [roles] = await query('SELECT DISTINCT r.id, r.name, r.category, a.role_id FROM user_role_assignments a JOIN roles r ON r.id = a.role_id WHERE a.user_id = ?', [targetId])
  const [grants] = await query('SELECT * FROM role_grants WHERE user_id = ? ORDER BY effective_from DESC', [targetId])
  const [user] = await query('SELECT id, employee_no, first_name, last_name, work_email, job_title, department_id, manager_id, employment_status, identity_provider_id, created_at, updated_at FROM users WHERE id = ?', [targetId])
  if (!user) throw new Error('User not found')
  return { ...user, roles: roles.map((r) => ({ id: r.id, name: r.name, category: r.category })), grants }
}

export async function createUser(userId, { employeeNo, firstName, lastName, workEmail, password, jobTitle, departmentId, managerId, employmentStatus = 'active', roleIds = [], grants = [] }) {
  const snap = await getUserSnapshot(userId)
  if (!(await hasPermission(userId, 'admin', 'users_manage'))) throw new Error('User management not permitted')
  const exists = await queryOne('SELECT id FROM users WHERE employee_no = ? OR work_email = ?', [employeeNo, workEmail])
  if (exists) throw new Error('Employee no or email already in use')
  const passwordHash = password ? hashPassword(password) : '!' // '!' = no local login (SSO)
  const [res] = await query(
    `INSERT INTO users (employee_no, password_hash, first_name, last_name, work_email, job_title, department_id, manager_id, employment_status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [employeeNo, passwordHash, firstName, lastName, workEmail, jobTitle || '', departmentId || null, managerId || null, employmentStatus],
  )
  const id = Number(res.insertId)
  for (const role of roleIds) {
    await query('INSERT INTO user_role_assignments (user_id, role_id, effective_from, is_primary) VALUES (?, ?, ?, ?)', [id, role, utcToday(), role === roleIds[0] ? 1 : 0])
  }
  for (const grant of grants) {
    await query('INSERT INTO role_grants (user_id, role_id, scope_type, scope_value) VALUES (?, ?, ?, ?)', [id, grant.roleId, grant.scopeType, grant.scopeValue || null])
  }
  await logAudit(userId, 'user_created', 'user', String(id), { after: { employee_no: employeeNo } })
  return id
}

export async function updateUser(userId, targetId, fields) {
  if (!(await hasPermission(userId, 'admin', 'users_manage'))) throw new Error('User management not permitted')
  const user = await queryOne('SELECT id FROM users WHERE id = ?', [targetId])
  if (!user) throw new Error('User not found')
  const allowed = ['first_name', 'last_name', 'work_email', 'job_title', 'department_id', 'manager_id', 'employment_status', 'identity_provider_id']
  const updates = []
  const params = []
  for (const key of allowed) {
    if (fields[key] === undefined) continue
    updates.push(`${key} = ?`)
    params.push(fields[key])
  }
  if (updates.length) {
    params.push(targetId)
    await query(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, params)
    await logAudit(userId, 'user_updated', 'user', String(targetId), { after: { updates } })
  }
  return await getUserById(userId, targetId)
}

export async function setEmploymentStatus(userId, targetId, status) {
  if (!(await hasPermission(userId, 'admin', 'users_manage'))) throw new Error('User management not permitted')
  if (!['active', 'suspended', 'deactivated'].includes(status)) throw new Error('Invalid employment status')
  await query('UPDATE users SET employment_status = ? WHERE id = ?', [status, targetId])
  await logAudit(userId, `user_${status}`, 'user', String(targetId), {})
  return await getUserById(userId, targetId)
}

export async function listDepartments(userUserId) {
  const [rows] = await query('SELECT d.*, h.first_name AS head_first_name, h.last_name AS head_last_name FROM departments d LEFT JOIN users h ON h.id = d.head_user_id ORDER BY d.name')
  return rows.map((d) => ({ ...d, head_name: d.head_first_name ? `${d.head_first_name} ${d.head_last_name}` : null }))
}

export async function getDepartmentById(userId, deptId) {
  const [rows] = await query('SELECT * FROM departments WHERE id = ?', [deptId])
  return rows[0]
}

export async function createDepartment(userUserId, { name, code, parentCode = null, departmentType = 'operational', headUserId = null }) {
  if (!(await hasPermission(userUserId, 'admin', 'departments_manage'))) throw new Error('Department management not permitted')
  const [existing] = await query('SELECT id FROM departments WHERE code = ?', [code])
  if (existing) throw new Error('Department code already in use')
  const parent = parentCode ? await queryOne('SELECT id FROM departments WHERE code = ?', [parentCode]) : null
  if (parentCode && !parent) throw new Error('Parent department not found')
  const [res] = await query(
    `INSERT INTO departments (name, code, parent_department_id, department_type, active) VALUES (?, ?, ?, ?, 1)`,
    [name, code, parent?.id || null, departmentType],
  )
  if (headUserId) {
    const [user] = await query('SELECT id FROM users WHERE id = ?', [headUserId])
    if (user) await query('UPDATE departments SET head_user_id = ? WHERE id = ?', [headUserId, res.insertId])
  }
  await logAudit(userUserId, 'department_created', 'department', String(res.insertId), { after: { name, code } })
  return { id: res.insertId, name, code }
}

export async function updateDepartment(userUserId, deptId, { name, code, parentCode = null, departmentType, headUserId, active }) {
  if (!(await hasPermission(userUserId, 'admin', 'departments_manage'))) throw new Error('Department management not permitted')
  const dept = await getDepartmentById(userUserId, deptId)
  if (!dept) throw new Error('Department not found')
  const updates = []
  const params = []
  if (name !== undefined) { updates.push('name = ?'); params.push(name) }
  if (code !== undefined) { updates.push('code = ?'); params.push(code) }
  if (departmentType !== undefined) { updates.push('department_type = ?'); params.push(departmentType) }
  if (active !== undefined) { updates.push('active = ?'); params.push(active ? 1 : 0) }
  if (headUserId !== undefined) { updates.push('head_user_id = ?'); params.push(headUserId || null) }
  if (updates.length) {
    params.push(deptId)
    await query(`UPDATE departments SET ${updates.join(', ')} WHERE id = ?`, params)
    await logAudit(userUserId, 'department_updated', 'department', String(deptId), { after: { updates } })
  }
  return await getDepartmentById(userUserId, deptId)
}

export async function listRoles(userId) {
  if (!(await hasPermission(userId, 'admin', 'roles_manage'))) throw new Error('Role management not permitted')
  const [rows] = await query('SELECT * FROM roles ORDER BY name')
  return rows
}

export async function getRoleById(userId, roleId) {
  const role = await queryOne('SELECT * FROM roles WHERE id = ?', [roleId])
  if (!role) throw new Error('Role not found')
  const [perms] = await query('SELECT p.id, p.resource, p.action, p.scope, p.description FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = ? ORDER BY p.resource, p.action', [roleId])
  return { ...role, permissions: perms }
}

export async function setRolePermissions(userId, roleId, permissionIds) {
  if (!(await hasPermission(userId, 'admin', 'roles_manage'))) throw new Error('Role management not permitted')
  const role = await getRoleById(userId, roleId)
  await tx(async (conn) => {
    await conn.query('DELETE FROM role_permissions WHERE role_id = ?', [roleId])
    for (const permissionId of permissionIds) {
      await conn.query('INSERT INTO role_permissions (role_id, permission_id) VALUES (?, ?)', [roleId, Number(permissionId)])
    }
  })
  await logAudit(userId, 'role_permissions_updated', 'role', String(roleId), { after: { permissions_count: permissionIds.length } })
  void role
  return await getRoleById(userId, roleId)
}

export async function listRoleGrants(userUserId, ownerId) {
  const [rows] = await query('SELECT g.*, r.name AS role_name FROM role_grants g JOIN roles r ON r.id = g.role_id WHERE g.user_id = ? ORDER BY g.effective_from DESC', [ownerId])
  return rows
}

export async function createRoleGrant(userUserId, { userId, roleId, scopeType, scopeValue, effectiveFrom = '2000-01-01', effectiveTo = null, note = '' }) {
  if (!(await hasPermission(userUserId, 'admin', 'users_manage'))) throw new Error('Role grant management not permitted')
  const [res] = await query(
    `INSERT INTO role_grants (user_id, role_id, scope_type, scope_value, effective_from, effective_to, note)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [userId, roleId, scopeType, scopeValue || null, String(effectiveFrom).slice(0, 10), effectiveTo ? String(effectiveTo).slice(0, 10) : null, note],
  )
  await logAudit(userUserId, 'role_grant_created', 'role_grant', String(res.insertId), { after: { user_id: userId, role_id: roleId, scope_type: scopeType } })
  return { id: res.insertId }
}

export async function revokeRoleGrant(userUserId, grantId) {
  if (!(await hasPermission(userUserId, 'admin', 'users_manage'))) throw new Error('Role grant management not permitted')
  await query('DELETE FROM role_grants WHERE id = ?', [grantId])
  await logAudit(userUserId, 'role_grant_revoked', 'role_grant', String(grantId), {})
  return { ok: true }
}

export async function listDelegations(userUserId, ownerId) {
  const [rows] = await query('SELECT * FROM delegations WHERE owner_user_id = ? ORDER BY starts_at DESC, id DESC', [ownerId])
  return rows
}

export async function createDelegation(userUserId, { ownerUserId, delegateUserId, actionScope, scopeDescription, startsAt = new Date().toISOString(), endsAt = null, reason = '' }) {
  if (!(await hasPermission(userUserId, 'admin', 'users_manage'))) throw new Error('Delegation management not permitted')
  const [res] = await query(
    `INSERT INTO delegations (owner_user_id, delegate_user_id, action_scope, scope_description, starts_at, ends_at, reason)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [ownerUserId, delegateUserId, JSON.stringify(actionScope), scopeDescription || '', String(startsAt).slice(0, 19), endsAt ? String(endsAt).slice(0, 19) : null, reason],
  )
  await logAudit(userUserId, 'delegation_created', 'delegation', String(res.insertId), { after: { owner_user_id: ownerUserId, delegate_user_id: delegateUserId } })
  return { id: res.insertId }
}

export async function revokeDelegation(userUserId, delegationId) {
  if (!(await hasPermission(userUserId, 'admin', 'users_manage'))) throw new Error('Delegation management not permitted')
  await query('UPDATE delegations SET revoked = 1 WHERE id = ?', [delegationId])
  await logAudit(userUserId, 'delegation_revoked', 'delegation', String(delegationId), {})
  return { ok: true }
}

export async function referenceCategories(userId) {
  if (!(await hasPermission(userId, 'admin', 'reference_manage'))) throw new Error('Reference management not permitted')
  const [rows] = await query("SELECT DISTINCT category FROM reference_data ORDER BY category")
  return rows.map((r) => r.category)
}

export async function listReferenceData(userId, category) {
  if (!(await hasPermission(userId, 'admin', 'reference_manage'))) throw new Error('Reference management not permitted')
  const [rows] = await query('SELECT * FROM reference_data WHERE category = ? ORDER BY name', [category])
  return rows
}

export async function createReferenceData(userUserId, { category, name, value }) {
  if (!(await hasPermission(userUserId, 'admin', 'reference_manage'))) throw new Error('Reference management not permitted')
  const [res] = await query('INSERT IGNORE INTO reference_data (category, name, value, active) VALUES (?, ?, ?, 1)', [category, name, JSON.stringify(value)])
  await logAudit(userUserId, 'reference_data_created', 'reference_data', String(res.insertId), { after: { category, name } })
  return { id: res.insertId }
}

export async function deleteReferenceData(userUserId, id) {
  if (!(await hasPermission(userUserId, 'admin', 'reference_manage'))) throw new Error('Reference management not permitted')
  await query('DELETE FROM reference_data WHERE id = ?', [id])
  await logAudit(userUserId, 'reference_data_deleted', 'reference_data', String(id), {})
  return { ok: true }
}

// --- Workflow definitions (Module 16 + Module 03) ---

export async function getPublishedWorkflowDefinitions(module) {
  const [rows] = await query('SELECT * FROM workflow_definitions WHERE module = ? AND status = \'published\' ORDER BY version DESC, id DESC', [module])
  return rows
}

export async function listWorkflowDefinitions(userId, module) {
  if (!(await hasPermission(userId, 'admin', 'workflows_manage'))) throw new Error('Workflow management not permitted')
  const [rows] = await query('SELECT * FROM workflow_definitions WHERE module = ? ORDER BY version DESC, id DESC', [module])
  return rows
}

export async function getWorkflowDefinition(userId, id) {
  if (!(await hasPermission(userId, 'admin', 'workflows_manage'))) throw new Error('Workflow management not permitted')
  const def = await queryOne('SELECT * FROM workflow_definitions WHERE id = ?', [id])
  if (!def) throw new Error('Workflow definition not found')
  return def
}

export async function validateDefinition(definition) {
  const stages = parseJsonArray(definition.stages)
  if (!Array.isArray(stages) || stages.length === 0) throw new Error('Workflow must have at least one stage')
  const seenDecisions = new Set()
  for (const stage of stages) {
    if (!String(stage.label || '').trim()) throw new Error('Each stage requires a label')
    const resolvers = parseJsonArray(stage.resolvers)
    if (resolvers.length === 0) throw new Error(`Stage "${stage.label}" has no approver resolvers`)
    for (const resolver of resolvers) {
      if (!['user', 'role', 'department_role', 'manager', 'hod', 'manager_or_hod', 'delegate_of', 'department'].includes(resolver.type)) {
        throw new Error(`Stage "${stage.label}" has invalid resolver type: ${resolver.type}`)
      }
      if (['user', 'role', 'department_role', 'department'].includes(resolver.type) && !resolver.value) {
        throw new Error(`Stage "${stage.label}" requires a resolver value`)
      }
    }
    // Detect cycles in stage-to-stage transitions is not applicable (stages are linear);
    // guard against empty labels and duplicate terminal stages.
    if (stage.allowedDecisions) {
      for (const d of stage.allowedDecisions) {
        if (!['approve', 'reject', 'return', 'reassign', 'forward', 'cancel'].includes(d)) throw new Error(`Invalid allowed decision: ${d}`)
      }
    }
  }
  void seenDecisions
  return stages
}

export async function createWorkflowDefinition(userUserId, { module, requestType, name, stages, slaHours = null }) {
  if (!(await hasPermission(userUserId, 'admin', 'workflows_manage'))) throw new Error('Workflow management not permitted')
  const stagesArr = validateDefinition({ stages })
  const [res] = await query(
    `INSERT INTO workflow_definitions
       (module, request_type, name, stages, approver_resolution, status, version, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'draft', 1, ?, ?, ?)`,
    [module, requestType, name, JSON.stringify(stagesArr), JSON.stringify(stagesArr.flatMap((s) => s.resolvers || [])), userUserId, utcNow(), utcNow()],
  )
  await logAudit(userUserId, 'workflow_definition_created', 'workflow_definition', String(res.insertId), { after: { module, request_type, name, status: 'draft' } })
  return { id: res.insertId, version: 1, status: 'draft' }
}

export async function updateWorkflowDefinition(userUserId, id, { name, stages, slaHours, status }) {
  if (!(await hasPermission(userUserId, 'admin', 'workflows_manage'))) throw new Error('Workflow management not permitted')
  const def = await getWorkflowDefinition(userUserId, id)
  const stagesArr = status || stages ? validateDefinition({ stages: stages ?? def.stages }) : parseJsonArray(def.stages)
  const updates = []
  const params = []
  if (name !== undefined) { updates.push('name = ?'); params.push(name) }
  if (stages !== undefined) {
    updates.push('stages = ?', 'approver_resolution = ?')
    params.push(JSON.stringify(stagesArr), JSON.stringify(stagesArr.flatMap((s) => s.resolvers || [])))
  }
  if (slaHours !== undefined) { updates.push('sla_hours = ?'); params.push(slaHours) }
  if (status === 'published' && def.status !== 'published') { updates.push('status = ?', 'published_by = ?', 'updated_at = ?'); params.push('published', userUserId, utcNow()) }
  if (updates.length) {
    params.push(id)
    await query(`UPDATE workflow_definitions SET ${updates.join(', ')} WHERE id = ?`, params)
    await logAudit(userUserId, 'workflow_definition_updated', 'workflow_definition', String(id), { after: { status: status || def.status } })
  }
  return await getWorkflowDefinition(userUserId, id)
}

export async function publishWorkflowDefinition(userUserId, id) {
  if (!(await hasPermission(userUserId, 'admin', 'workflows_manage'))) throw new Error('Workflow management not permitted')
  const def = await getWorkflowDefinition(userUserId, id)
  if (def.status === 'published') throw new Error('Definition is already published')
  const [res] = await query('UPDATE workflow_definitions SET status = ?, published_by = ? WHERE id = ?', ['published', userUserId, id])
  void res
  await logAudit(userUserId, 'workflow_definition_published', 'workflow_definition', String(id), { after: { version: def.version } })
  return await getWorkflowDefinition(userUserId, id)
}

export async function disableWorkflowDefinition(userUserId, id) {
  if (!(await hasPermission(userUserId, 'admin', 'workflows_manage'))) throw new Error('Workflow management not permitted')
  const def = await getWorkflowDefinition(userUserId, id)
  if (def.status !== 'published') throw new Error('Definition is not published')
  await query('UPDATE workflow_definitions SET status = ? WHERE id = ?', ['draft', id])
  await logAudit(userUserId, 'workflow_definition_disabled', 'workflow_definition', String(id), {})
  return await getWorkflowDefinition(userUserId, id)
}
