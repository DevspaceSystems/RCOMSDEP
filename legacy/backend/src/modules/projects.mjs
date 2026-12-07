/**
 * RCOMSDEP projects — Kanban board (Module 18).
 * Projects are visible per department scope; tasks are ordered via the
 * `position` column and the board has fixed columns in BOARD_COLUMNS order.
 */
import { query, queryOne } from '../db.mjs'
import { getUserSnapshot, getDepartmentScope, hasPermission } from '../authz.mjs'
import { nextReference, utcNow } from '../util.mjs'
import { logAudit } from '../audit.mjs'

export const PROJECT_STATUSES = ['planning', 'active', 'on_hold', 'completed', 'cancelled']
export const BOARD_COLUMNS = ['todo', 'in_progress', 'in_review', 'done']
export const TASK_STATUSES = ['todo', 'in_progress', 'in_review', 'done', 'cancelled']

async function projectVisible(snap, scope, project) {
  if (scope.has('*')) return true
  return Number(project.department_id) > 0 ? scope.has(Number(project.department_id)) : false
}

function projectScopeFilter(scope, alias = 'p') {
  if (scope.has('*')) return '1 = 1'
  const depts = [...scope].filter((v) => typeof v === 'number')
  return depts.length ? `${alias}.department_id IN (${depts.map(() => '?').join(',')})` : '0 = 1'
}

function projectRowToApi(p) {
  return p
}

async function getProjectRow(projectId) {
  const [rows] = await query('SELECT * FROM projects WHERE id = ?', [projectId])
  return rows[0] || null
}

export async function listProjects(userId) {
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  const cond = projectScopeFilter(scope, 'p')
  const deptIds = [...scope].filter((v) => typeof v === 'number')
  const [rows] = await query(`SELECT * FROM projects p WHERE p.archived = 0 AND (${cond}) ORDER BY p.updated_at DESC, p.id DESC`, deptIds)
  const ids = rows.map((p) => p.id)
  const stats = new Map()
  if (ids.length) {
    const placeholders = ids.map(() => '?').join(',')
    const [countRows] = await query(
      `SELECT project_id, status, COUNT(*) AS c FROM project_tasks WHERE project_id IN (${placeholders}) GROUP BY project_id, status`,
      ids,
    )
    for (const r of countRows) {
      const m = stats.get(r.project_id) || { open: 0, total: 0 }
      m.total += r.c
      if (!['done', 'cancelled'].includes(r.status)) m.open += r.c
      stats.set(r.project_id, m)
    }
  }
  const ownerNames = await userNames([...rows].map((p) => p.owner_user_id).filter(Boolean))
  return rows.map((p) => {
    const s = stats.get(p.id) || { open: 0, total: 0 }
    const api = projectRowToApi(p)
    return {
      ...api,
      owner_name: ownerNames.get(Number(api.owner_user_id)) || '',
      open_tasks: s.open,
      total_tasks: s.total,
      completion_pct: s.total ? Math.round(((s.total - s.open) / s.total) * 100) : 0,
    }
  })
}

export async function getProject(userId, projectId) {
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  const project = await getProjectRow(projectId)
  if (!project) throw new Error('Project not found')
  if (!await projectVisible(snap, scope, project)) throw new Error('Project not visible')
  const [rows] = await query('SELECT * FROM project_tasks WHERE project_id = ?', [project.id])
  const byStatus = new Map()
  for (const t of rows) {
    const key = t.status
    byStatus.set(key, byStatus.get(key) || [])
    byStatus.get(key).push(t)
  }
  // Order columns by the board order
  const tasks = {}
  for (const col of TASK_STATUSES) {
    const colTasks = byStatus.get(col) || []
    colTasks.sort((a, b) => a.position - b.position || a.id - b.id)
    tasks[col] = colTasks
  }
  const ownerNames = await userNames([...rows].map((t) => t.owner_user_id).filter(Boolean))
  const withNames = (list) => list.map((t) => ({ ...t, owner_name: ownerNames.get(Number(t.owner_user_id)) || '' }))
  const [ownerRow] = await query('SELECT first_name, last_name FROM users WHERE id = ?', [project.owner_user_id])
  const out = { ...projectRowToApi(project), owner_name: ownerRow && `${ownerRow[0].first_name ?? ''} ${ownerRow[0].last_name ?? ''}`.trim() }
  const grouped = {}
  for (const col of BOARD_COLUMNS) {
    grouped[col] = withNames(tasks[col] || [])
  }
  grouped.cancelled = withNames(tasks.cancelled || [])
  out.tasks = grouped
  out.columns = BOARD_COLUMNS
  return out
}

export async function createProject(userId, { name, description, status, department_id, start_date, end_date, owner_user_id }) {
  if (!(await hasPermission(userId, 'projects', 'create'))) throw new Error('Project creation not permitted')
  const snap = await getUserSnapshot(userId)
  const ref = await nextReference('project', 'PJ')
  const validStatus = PROJECT_STATUSES.includes(status) ? status : 'planning'
  const [res] = await query(
    `INSERT INTO projects (reference_no, name, description, status, department_id, start_date, end_date, owner_user_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [ref, String(name || '').trim(), String(description || ''), validStatus,
      department_id ? Number(department_id) : snap.department_id || null,
      start_date || null, end_date || null, owner_user_id ? Number(owner_user_id) : userId],
  )
  await logAudit(userId, 'project_created', 'project', String(res.insertId), { after: { reference_no: ref, name } })
  return { id: res.insertId, reference_no: ref }
}

export async function updateProject(userId, projectId, { name, description, status, start_date, end_date, owner_user_id }) {
  const project = await getProjectRow(projectId)
  if (!project) throw new Error('Project not found')
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  if (!await projectVisible(snap, scope, project)) throw new Error('Project not visible')
  if (!(await hasPermission(userId, 'projects', 'edit'))) throw new Error('Project edit not permitted')
  const updates = []
  const params = []
  if (name !== undefined) { updates.push('name = ?'); params.push(String(name || '').trim()) }
  if (description !== undefined) { updates.push('description = ?'); params.push(String(description || '')) }
  if (status !== undefined) {
    if (!PROJECT_STATUSES.includes(status)) throw new Error('Invalid project status')
    updates.push('status = ?'); params.push(status)
  }
  if (start_date !== undefined) { updates.push('start_date = ?'); params.push(start_date || null) }
  if (end_date !== undefined) { updates.push('end_date = ?'); params.push(end_date || null) }
  if (owner_user_id !== undefined) { updates.push('owner_user_id = ?'); params.push(Number(owner_user_id)) }
  if (updates.length) {
    params.push(projectId)
    await query(`UPDATE projects SET ${updates.join(', ')}`, params)
  }
  await logAudit(userId, 'project_updated', 'project', String(projectId), { after: {} })
  return await getProject(userId, projectId)
}

async function getTaskRow(taskId) {
  const [rows] = await query('SELECT * FROM project_tasks WHERE id = ?', [taskId])
  return rows[0] || null
}

export async function createTask(userId, projectId, { title, description, status, owner_user_id, priority, due_date }) {
  if (!(await hasPermission(userId, 'projects', 'create'))) throw new Error('Project task creation not permitted')
  const snap = await getUserSnapshot(userId)
  const project = await getProjectRow(projectId)
  if (!project) throw new Error('Project not found')
  const scope = getDepartmentScope(snap)
  if (!await projectVisible(snap, scope, project)) throw new Error('Project not visible')
  if (!TASK_STATUSES.includes(status || 'todo')) throw new Error('Invalid task status')
  if (!['low', 'normal', 'high', 'urgent'].includes(priority || 'normal')) throw new Error('Invalid priority')
  const [rows] = await query('SELECT COALESCE(MAX(position), -1) + 1 AS next_pos FROM project_tasks WHERE project_id = ?', [projectId])
  const nextPos = Number(rows[0].next_pos)
  const [res] = await query(
    `INSERT INTO project_tasks (project_id, title, description, status, owner_user_id, priority, due_date, position)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [projectId, String(title || '').trim(), String(description || ''), status || 'todo',
      owner_user_id ? Number(owner_user_id) : userId, priority || 'normal', due_date || null, nextPos],
  )
  const taskId = res.insertId
  await logAudit(userId, 'project_task_created', 'project_task', String(taskId), { after: { project_id: projectId, title: String(title || '').trim() } })
  return await getTask(userId, taskId)
}

export async function updateTask(userId, projectId, taskId, { title, description, status, owner_user_id, priority, due_date }) {
  if (!(await hasPermission(userId, 'projects', 'edit'))) throw new Error('Project edit not permitted')
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  const task = await getTaskRow(taskId)
  if (!task) throw new Error('Project task not found')
  const taskProject = await getProjectRow(task.project_id)
  if (!taskProject) throw new Error('Project not found')
  if (!await projectVisible(snap, scope, taskProject)) throw new Error('Project task not visible')
  const updates = []
  const params = []
  if (title !== undefined) { updates.push('title = ?'); params.push(String(title || '').trim()) }
  if (description !== undefined) { updates.push('description = ?'); params.push(String(description || '')) }
  if (status !== undefined) {
    if (!TASK_STATUSES.includes(status)) throw new Error('Invalid task status')
    updates.push('status = ?'); params.push(status)
  }
  if (priority !== undefined) {
    if (!['low', 'normal', 'high', 'urgent'].includes(priority)) throw new Error('Invalid priority')
    updates.push('priority = ?'); params.push(priority)
  }
  if (owner_user_id !== undefined) { updates.push('owner_user_id = ?'); params.push(Number(owner_user_id)) }
  if (due_date !== undefined) { updates.push('due_date = ?'); params.push(due_date || null) }
  if (updates.length) {
    params.push(taskId)
    await query(`UPDATE project_tasks SET ${updates.join(', ')}`, params)
  }
  await logAudit(userId, 'project_task_updated', 'project_task', String(taskId), { after: {} })
  return await getTask(userId, taskId)
}

export async function getTask(userId, taskId) {
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  const task = await getTaskRow(taskId)
  if (!task) throw new Error('Project task not found')
  const taskProject = await getProjectRow(task.project_id)
  if (!taskProject) throw new Error('Project not found')
  if (!await projectVisible(snap, scope, taskProject)) throw new Error('Project task not visible')
  return task
}

export async function deleteTask(userId, taskId) {
  if (!(await hasPermission(userId, 'projects', 'edit'))) throw new Error('Project edit not permitted')
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  const task = await getTaskRow(taskId)
  if (!task) throw new Error('Project task not found')
  const taskProject = await getProjectRow(task.project_id)
  if (!taskProject) throw new Error('Project not found')
  if (!await projectVisible(snap, scope, taskProject)) throw new Error('Project task not visible')
  await query('DELETE FROM project_tasks WHERE id = ?', [taskId])
  await logAudit(userId, 'project_task_deleted', 'project_task', String(taskId), { before: { title: task.title } })
  return { id: taskId, deleted: true }
}

export async function duplicateTask(userId, taskId) {
  if (!(await hasPermission(userId, 'projects', 'edit'))) throw new Error('Project edit not permitted')
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  const task = await getTaskRow(taskId)
  if (!task) throw new Error('Project task not found')
  const taskProject = await getProjectRow(task.project_id)
  if (!taskProject) throw new Error('Project not found')
  if (!await projectVisible(snap, scope, taskProject)) throw new Error('Project task not visible')
  const [rows] = await query('SELECT * FROM project_tasks WHERE project_id = ? AND status = ? ORDER BY position ASC, id ASC', [task.project_id, task.status])
  const col = rows.filter((t) => Number(t.id) !== taskId)
  const [res] = await query(
    `INSERT INTO project_tasks (project_id, title, description, status, owner_user_id, priority, due_date, position)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [task.project_id, task.title + ' (copy)', task.description, task.status, task.owner_user_id, task.priority, task.due_date, col.length],
  )
  await logAudit(userId, 'project_task_duplicated', 'project_task', String(res.insertId), { after: { title: task.title } })
  return await getTask(userId, res.insertId)
}

/**
 * Move a task to a new column at a given index, then re-numbers the column
 * by position so ordering persists. index defaults to the end of the column.
 */
export async function moveTask(userId, taskId, newStatus, index) {
  if (!(await hasPermission(userId, 'projects', 'edit'))) throw new Error('Project edit not permitted')
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  const task = await getTaskRow(taskId)
  if (!task) throw new Error('Project task not found')
  const taskProject = await getProjectRow(task.project_id)
  if (!taskProject) throw new Error('Project not found')
  if (!await projectVisible(snap, scope, taskProject)) throw new Error('Project task not visible')
  if (!TASK_STATUSES.includes(newStatus)) throw new Error('Invalid task status')
  let target = index === undefined ? null : Number(index)
  if (target !== null && (!Number.isInteger(target) || target < 0)) target = 0
  // Fetch the target column (task removed if it was already there).
  const [colRows] = await query('SELECT * FROM project_tasks WHERE project_id = ? AND status = ? ORDER BY position ASC, id ASC', [task.project_id, newStatus])
  const col = colRows.filter((t) => Number(t.id) !== taskId)
  const clamped = target === null ? col.length : Math.min(target, col.length)
  col.splice(clamped, 0, task)
  // Renumber the whole column so ordering persists.
  for (const [i, t] of col.entries()) {
    await query('UPDATE project_tasks SET status = ?, position = ? WHERE id = ?', [newStatus, i, Number(t.id)])
  }
  await logAudit(userId, 'project_task_moved', 'project_task', String(taskId), { after: { status: newStatus, position: clamped } })
  return await getTask(userId, taskId)
}

async function userNames(userIds) {
  const ids = [...new Set(userIds.filter((id) => typeof id === 'number' && id > 0))]
  const map = new Map()
  if (ids.length) {
    const [rows] = await query(`SELECT id, first_name, last_name FROM users WHERE id IN (${ids.map(() => '?').join(',')})`, ids)
    for (const r of rows) {
      const name = String(`${r.first_name || ''} ${r.last_name || ''}`).trim()
      if (name) map.set(Number(r.id), name)
    }
  }
  return map
}
