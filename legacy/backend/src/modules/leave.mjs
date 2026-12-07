/**
 * RCOMSDEP e-leave — Module 12
 * Employee applications routed via the configurable workflow engine.
 * Leave policy (types, entitlements, approver chains) is NOT configured yet —
 * see PRD §13; balance display is withheld until an approved policy/source exists.
 */
import { query, queryOne } from '../db.mjs'
import { utcNow, nextReference, daysBetween } from '../util.mjs'
import { getUserSnapshot, getDepartmentScope, hasPermission, isHodOf, hasRole } from '../authz.mjs'
import { startWorkflow, actOnWorkflow } from '../workflow.mjs'
import { logAudit } from '../audit.mjs'

const RECORD_KIND = 'leave_request'

export async function listRequests({ userId, role }) {
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  const depts = [...scope].filter((v) => typeof v === 'number')
  const conds = []
  const params = []
  if (role === 'employee') {
    conds.push('l.requester_id = ?')
    params.push(userId)
  } else if (role === 'manager' || role === 'hod') {
    if (depts.length) {
      conds.push(`l.department_id IN (${depts.map(() => '?').join(',')})`)
      params.push(...depts)
    } else if (!scope.has('*')) {
      conds.push('0 = 1')
    }
  }
  const [rows] = await query(`SELECT l.*, CONCAT(u.first_name, ' ', u.last_name) AS requester_name
    FROM leave_requests l
    LEFT JOIN users u ON u.id = l.requester_id
    ${conds.length ? `WHERE ${conds.join(' AND ')}` : ''}
    ORDER BY l.created_at DESC, l.id DESC LIMIT 200`, params)
  return rows
}

export async function getRequest(userId, requestId) {
  const request = await queryOne('SELECT * FROM leave_requests WHERE id = ?', [requestId])
  if (!request) throw new Error('Leave request not found')
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  const visible = Number(request.requester_id) === Number(userId) ||
    scope.has(Number(request.department_id)) ||
    hasRole(snap, 'HR') ||
    await canApproveLeave(userId, request)
  if (!visible) {
    const error = new Error('Leave request not visible')
    error.status = 403
    throw error
  }
  const instanceRow = await queryOne('SELECT * FROM workflow_instances WHERE record_kind = ? AND record_id = ?', [RECORD_KIND, String(requestId)])
  return { ...request, instance: instanceRow ? { id: Number(instanceRow.id), status: instanceRow.status, current_stage: Number(instanceRow.current_stage) } : null }
}

async function canApproveLeave(userId, request) {
  const snap = await getUserSnapshot(userId)
  if (isHodOf(snap, request.department_id)) return true
  const [rows] = await query(
    `SELECT 1 FROM workflow_actions a JOIN workflow_instances w ON w.id = a.instance_id
     WHERE w.record_kind = 'leave_request' AND w.record_id = ? AND a.status = 'pending' AND a.assigned_to_user_id = ? LIMIT 1`,
    [request.id, userId],
  )
  return rows.length > 0
}

export async function applyLeave({ userId, leaveType, startDate, endDate, reason }) {
  const snap = await getUserSnapshot(userId)
  if (!await hasPermission(userId, 'leave', 'apply')) throw new Error('Leave application not permitted')
  const start = startDate && new Date(String(startDate).slice(0, 10))
  const end = endDate && new Date(String(endDate).slice(0, 10))
  if (!start || !end) throw new Error('Start and end dates are required')
  if (end < start) throw new Error('End date must not be before start date')
  const durationDays = daysBetween(start.toISOString().slice(0, 10), end.toISOString().slice(0, 10)) + 1
  if (durationDays <= 0) throw new Error('Invalid leave duration')
  const referenceNo = await nextReference('leave_request', 'LEV', 4)
  const [res] = await query(
    `INSERT INTO leave_requests (reference_no, requester_id, leave_type, start_date, end_date, reason, status, department_id)
     VALUES (?, ?, ?, ?, ?, ?, 'draft', ?)`,
    [referenceNo, userId, String(leaveType || '').trim(), start.toISOString().slice(0, 10), end.toISOString().slice(0, 10), String(reason || ''), snap.department_id],
  )
  await query('UPDATE leave_requests SET status = ?, submitted_at = ? WHERE id = ?', ['submitted', utcNow(), res.insertId])
  const { instance } = await startWorkflow({
    module: 'leave', requestType: 'standard', title: referenceNo,
    recordKind: RECORD_KIND, recordId: res.insertId, initiatorId: userId, departmentId: snap.department_id,
  })
  await logAudit(userId, 'leave_request_submitted', 'leave_request', String(res.insertId), { after: { reference_no: referenceNo, duration_days: durationDays } })
  return { id: res.insertId, reference_no: referenceNo, instance }
}

export async function actOnLeave(userId, requestId, decision, comment = '') {
  const instanceRow = await queryOne('SELECT * FROM workflow_instances WHERE record_kind = ? AND record_id = ?', [RECORD_KIND, String(requestId)])
  if (!instanceRow) throw new Error('Leave workflow not found')
  const request = await queryOne('SELECT * FROM leave_requests WHERE id = ?', [requestId])
  const result = await actOnWorkflow(userId, Number(instanceRow.id), decision, comment)
  const [updated] = await query('SELECT * FROM leave_requests WHERE id = ?', [requestId])
  let newStatus = updated?.status
  if (decision === 'approve' && result.instance_status === 'completed') newStatus = 'approved'
  if (decision === 'reject') newStatus = 'rejected'
  if (newStatus) {
    await query('UPDATE leave_requests SET status = ?, updated_at = ? WHERE id = ?', [newStatus, utcNow(), requestId])
  }
  await logAudit(userId, `leave_request_${decision}d`, 'leave_request', String(requestId), { after: { status: newStatus } })
  return { ...result, request: { id: requestId, status: newStatus } }
}

export async function balances(userId) {
  // Leave policy and balance data source are not supplied yet (PRD §13).
  // Return configured reference data when an admin publishes one; otherwise an empty state.
  const [rows] = await query('SELECT value FROM reference_data WHERE category = ? AND active = 1', ['leave_balances'])
  return {
    available: false,
    note: 'Leave balances are not configured until HR supplies the leave policy and balance source.',
    configured: rows && rows.length > 0 ? rows.map((r) => r.value) : [],
  }
}
