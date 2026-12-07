/**
 * RCOMSDEP HRIS — Module 15 (PRD v0.2 §4.11)
 * Performance appraisal cycles: HR opens a cycle; employee completes a self
 * rating; the line manager completes an independent rating; the two are kept
 * separate until the authorized reconciliation stage; HR closes the cycle.
 * KPI templates and rating scales are placeholders — policy is not supplied yet.
 * Confidentiality: employee, assigned manager and authorized HR/management only.
 */
import { query, queryOne, tx } from '../db.mjs'
import { utcNow } from '../util.mjs'
import { getUserSnapshot, getDepartmentScope, hasPermission, hasRole } from '../authz.mjs'
import { logAudit } from '../audit.mjs'

export async function listCycles(userId) {
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  const [rows] = await query('SELECT * FROM appraisal_cycles ORDER BY opens_at DESC, id DESC')
  const canViewOthers = await hasPermission(userId, 'appraisal', 'view_others')
  const visible = rows.filter((cycle) => {
    if (scope.has('*')) return true
    if (cycle.department_id && scope.has(Number(cycle.department_id))) return true
    return canViewOthers
  })
  return visible
}

export async function getCycle(userId, cycleId) {
  const [cycle] = await query('SELECT * FROM appraisal_cycles WHERE id = ?', [cycleId])
  if (!cycle) throw new Error('Appraisal cycle not found')
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  const canViewOthers = await hasPermission(userId, 'appraisal', 'view_others')
  const visible = scope.has('*')
    || (cycle.department_id && scope.has(Number(cycle.department_id)))
    || canViewOthers
  if (!visible) throw new Error('Appraisal cycle not visible')
  return cycle
}

export async function cycleEligibleEmployees(userId, cycleId) {
  const [cycle] = await query('SELECT * FROM appraisal_cycles WHERE id = ?', [cycleId])
  if (!cycle) throw new Error('Appraisal cycle not found')
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  const [users] = await query('SELECT * FROM users WHERE employment_status = ? ORDER BY last_name, first_name', ['active'])
  return users.filter((u) => {
    if (cycle.department_id) return Number(u.department_id) === Number(cycle.department_id)
    return scope.has('*') || scope.has(Number(u.department_id)) || hasRole(snap, 'Management')
  })
}

export async function openCycle(userId, { name, departmentId = null, opensAt = new Date().toISOString(), closesAt }) {
  const snap = await getUserSnapshot(userId)
  if (!await hasPermission(userId, 'appraisal', 'open_cycle')) throw new Error('Cycle opening not permitted')
  if (!closesAt) throw new Error('Closes-at date is required')
  if (String(closesAt) < String(opensAt).slice(0, 10)) throw new Error('Closes-at must be after opens-at')
  const [res] = await query(
    `INSERT INTO appraisal_cycles (name, status, department_id, opens_at, closes_at, created_by)
     VALUES (?, 'open', ?, ?, ?, ?)`,
    [String(name).trim(), departmentId ? Number(departmentId) : null, String(opensAt).slice(0, 19), String(closesAt).slice(0, 19), userId],
  )
  await logAudit(userId, 'appraisal_cycle_opened', 'appraisal_cycle', String(res.insertId), { after: { name } })
  return { id: res.insertId, name }
}

export async function closeCycle(userId, cycleId) {
  const snap = await getUserSnapshot(userId)
  if (!await hasPermission(userId, 'appraisal', 'close_cycle')) throw new Error('Cycle closing not permitted')
  const cycle = await queryOne('SELECT * FROM appraisal_cycles WHERE id = ?', [cycleId])
  if (!cycle) throw new Error('Appraisal cycle not found')
  if (cycle.status === 'closed') throw new Error('Cycle already closed')
  const [missing] = await query(`
    SELECT COUNT(*) AS missing FROM appraisal_cycles c
    WHERE c.id = ? AND (
      SELECT COUNT(*) FROM appraisal_assessments a WHERE a.cycle_id = c.id AND a.assessment_type = 'self'
    ) = 0`, [cycleId])
  if (missing[0].missing) throw new Error('Cannot close: not all employees have submitted self assessments')
  await query('UPDATE appraisal_cycles SET status = ?, closed_at = ? WHERE id = ?', ['closed', new Date().toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ''), cycleId])
  await logAudit(userId, 'appraisal_cycle_closed', 'appraisal_cycle', String(cycleId), { after: { status: 'closed' } })
  return { id: cycleId, status: 'closed' }
}

export async function getAssessment(userId, cycleId, employeeId, type) {
  const snap = await getUserSnapshot(userId)
  const cycle = await queryOne('SELECT * FROM appraisal_cycles WHERE id = ?', [cycleId])
  if (!cycle) throw new Error('Appraisal cycle not found')
  const employee = await queryOne('SELECT * FROM users WHERE id = ?', [employeeId])
  if (!employee) throw new Error('Employee not found')
  // Confidentiality: employee, assigned manager, authorized HR/management.
  const canView =
    Number(employee.id) === Number(userId) ||
    (employee.manager_id && Number(employee.manager_id) === Number(userId)) ||
    await hasPermission(userId, 'appraisal', 'view_others')
  if (!canView) {
    const error = new Error('Appraisal assessment not visible')
    error.status = 403
    throw error
  }
  const [rows] = await query('SELECT * FROM appraisal_assessments WHERE cycle_id = ? AND employee_id = ? AND assessment_type = ?', [cycleId, employeeId, type])
  return rows[0] || null
}

export async function submitAssessment(userId, cycleId, employeeId, type, { assessments = {}, comments = '' }) {
  const snap = await getUserSnapshot(userId)
  const cycle = await queryOne('SELECT * FROM appraisal_cycles WHERE id = ?', [cycleId])
  if (!cycle) throw new Error('Appraisal cycle not found')
  if (cycle.status !== 'open' && cycle.status !== 'calibrating') throw new Error('Cycle is not open for assessment')
  const employee = await queryOne('SELECT * FROM users WHERE id = ?', [employeeId])
  if (!employee) throw new Error('Employee not found')
  const isSelf = Number(employee.id) === Number(userId)
  const isManager = employee.manager_id && Number(employee.manager_id) === Number(userId)
  if (type === 'self' && !isSelf) throw new Error('Self-assessment must be submitted by the employee')
  if (type === 'manager' && !isManager) throw new Error('Manager assessment must be submitted by the employee\'s line manager')
  if (type !== 'self' && type !== 'manager') throw new Error('Invalid assessment type')
  const existing = await queryOne('SELECT id FROM appraisal_assessments WHERE cycle_id = ? AND employee_id = ? AND assessment_type = ?', [cycleId, employeeId, type])
  if (existing) throw new Error(`${type === 'self' ? 'Self' : 'Manager'} assessment already submitted for this cycle`)
  if (Object.keys(assessments).length === 0) throw new Error('At least one KPI/competency rating is required')
  const [res] = await query(
    `INSERT INTO appraisal_assessments (cycle_id, employee_id, assessment_type, assessments, comments, submitted_at, submitted_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [cycleId, employeeId, type, JSON.stringify(assessments), String(comments).slice(0, 4000), new Date().toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ''), userId],
  )
  await logAudit(userId, `appraisal_${type}_assessment_submitted`, 'appraisal_assessment', String(res.insertId), { after: { employee_id: employeeId } })
  return { id: res.insertId, assessment_type: type }
}

export async function listReports(userId) {
  const snap = await getUserSnapshot(userId)
  const canViewOthers = await hasPermission(userId, 'appraisal', 'view_others')
  if (!canViewOthers) throw new Error('Reports require appraisal view_others permission')
  const [cycles] = await query('SELECT * FROM appraisal_cycles ORDER BY id DESC')
  const out = []
  for (const cycle of cycles) {
    const [selfCount] = await query('SELECT COUNT(*) AS c FROM appraisal_assessments WHERE cycle_id = ? AND assessment_type = \'self\'', [cycle.id])
    const [managerCount] = await query('SELECT COUNT(*) AS c FROM appraisal_assessments WHERE cycle_id = ? AND assessment_type = \'manager\'', [cycle.id])
    const [calibrations] = await query('SELECT * FROM appraisal_calibrations WHERE cycle_id = ? ORDER BY employee_id', [cycle.id])
    out.push({ ...cycle, self_assessments: Number(selfCount[0].c), manager_assessments: Number(managerCount[0].c), calibrations: calibrations.map((c) => ({ employee_id: c.employee_id, outcome: c.outcome, calibrated_at: c.calibrated_at })) })
  }
  void snap
  return out
}

export async function calibrateCycle(userId, cycleId, employeeId, { outcome, notes = '' }) {
  const snap = await getUserSnapshot(userId)
  if (!await hasPermission(userId, 'appraisal', 'view_others')) throw new Error('Calibration requires authorization')
  const cycle = await queryOne('SELECT id, status FROM appraisal_cycles WHERE id = ?', [cycleId])
  if (!cycle) throw new Error('Appraisal cycle not found')
  if (cycle.status !== 'calibrating') throw new Error('Cycle must be in calibrating state')
  const [existing] = await query('SELECT id FROM appraisal_calibrations WHERE cycle_id = ? AND employee_id = ?', [cycleId, employeeId])
  if (existing) {
    await query('UPDATE appraisal_calibrations SET outcome = ?, notes = ?, calibrated_by = ?, calibrated_at = ? WHERE cycle_id = ? AND employee_id = ?', [
      String(outcome || '').slice(0, 200), String(notes).slice(0, 4000), userId, new Date().toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ''), cycleId, employeeId,
    ])
  } else {
    await query('INSERT INTO appraisal_calibrations (cycle_id, employee_id, outcome, notes, calibrated_by, calibrated_at) VALUES (?, ?, ?, ?, ?, ?)', [
      cycleId, employeeId, String(outcome || '').slice(0, 200), String(notes).slice(0, 4000), userId, new Date().toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ''),
    ])
  }
  await logAudit(userId, 'appraisal_calibration_recorded', 'appraisal_calibration', String(cycleId), { after: { employee_id: employeeId, outcome } })
  void snap
  return { ok: true, employee_id: employeeId }
}
