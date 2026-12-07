/**
 * RCOMSDEP petty cash — Module 07
 * Employee itemized request → HOD → Finance → disbursement → acknowledgement.
 *
 * Totals are computed server-side with decimal-safe money arithmetic; the
 * client-supplied total is ignored by design (tamper-proofing).
 */
import { query, queryOne, tx } from '../db.mjs'
import { utcNow, nextReference, toCents, centsToString, sumLineItems, formatMoney } from '../util.mjs'
import { getUserSnapshot, getDepartmentScope, hasPermission, isHodOf } from '../authz.mjs'
import { startWorkflow, actOnWorkflow, getInstanceView, terminalHooks } from '../workflow.mjs'
import { logAudit } from '../audit.mjs'
import { notify } from '../notify.mjs'

const RECORD_KIND = 'petty_cash_request'

terminalHooks.pettycash = async ({ conn, instance, decision }) => {
  const [rows] = await query('SELECT id, status FROM petty_cash_requests WHERE id = ?', [Number(instance.record_id)])
  if (!rows.length) return
  const request = rows[0]
  const status = decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : request.status
  if (['approved', 'disbursed', 'closed', 'rejected'].includes(status)) {
    await query('UPDATE petty_cash_requests SET status = ?, updated_at = ? WHERE id = ?', [status, utcNow(), Number(instance.record_id)])
  }
}

function lineTotalCents(quantityCents, unitPriceCents) {
  return Math.round((quantityCents / 100) * (unitPriceCents / 100) * 100)
}

export async function listLineItems(requestId) {
  return query('SELECT * FROM petty_cash_line_items WHERE request_id = ? ORDER BY id', [requestId])
}

export async function viewPettyCashRequest(userId, requestId, { full = true } = {}) {
  const request = await queryOne('SELECT * FROM petty_cash_requests WHERE id = ?', [requestId])
  if (!request) throw new Error('Petty cash request not found')
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  const visible =
    Number(request.requester_id) === Number(userId) ||
    (request.department_id && scope.has(Number(request.department_id))) ||
    isHodOf(snap, request.department_id) ||
    (await hasPermission(userId, 'pettycash', 'manage')) ||
    (await queryOne(
      `SELECT 1 FROM workflow_instances WHERE record_kind = ? AND record_id = ? AND status = 'in_progress' AND owner_user_id = ? LIMIT 1`,
      [RECORD_KIND, String(requestId), userId],
    ))
  if (!visible) {
    const error = new Error('Petty cash request not visible')
    error.status = 403
    throw error
  }
  const lineItems = full ? await listLineItems(requestId) : []
  const instanceRow = await queryOne('SELECT * FROM workflow_instances WHERE record_kind = ? AND record_id = ?', [RECORD_KIND, String(requestId)])
  const instance = instanceRow ? await getInstanceView(Number(instanceRow.id), userId) : null
  const totalCents = await sumLineItems(requestId)
  return { ...request, total_amount: formatMoney(totalCents), line_items: lineItems, instance }
}

export async function listPettyCash({ userId, role }) {
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  let instances = []
  if (role === 'hod') {
    instances = await query(
      `SELECT * FROM workflow_instances
       WHERE module = 'petty_cash' AND status = 'in_progress'
         AND owner_user_id IN (SELECT id FROM users WHERE department_id = ?)`,
      [snap.department_id],
    )
  } else if (role === 'finance') {
    instances = await query(
      `SELECT * FROM workflow_instances
       WHERE module = 'petty_cash' AND status = 'in_progress' AND owner_user_id = ?`,
      [userId],
    )
  }
  const requestIds = [...new Set(instances.map((i) => Number(i.record_id)).filter(Boolean))]
  let items = []
  if (requestIds.length) {
    const [requestRows] = await query(`SELECT * FROM petty_cash_requests WHERE id IN (${requestIds.map(() => '?').join(',')})`, requestIds)
    items = requestRows
  }
  if (role === 'employee') {
    const [own] = await query('SELECT * FROM petty_cash_requests WHERE requester_id = ?', [userId])
    const map = new Map([...items, ...own].map((r) => [r.id, r]))
    items = [...map.values()]
  }
  const requesterIds = [...new Set(items.map((i) => Number(i.requester_id)).filter(Boolean))]
  const names = new Map()
  if (requesterIds.length) {
    const [users] = await query(`SELECT id, first_name, last_name FROM users WHERE id IN (${requesterIds.map(() => '?').join(',')})`, requesterIds)
    for (const u of users) names.set(Number(u.id), `${u.first_name} ${u.last_name}`)
  }
  const out = []
  for (const item of items) {
    const totalCents = await sumLineItems(item.id)
    out.push({ ...item, requester_name: names.get(Number(item.requester_id)) || '', total_amount: formatMoney(totalCents) })
  }
  return out
}

export async function createPettyCashRequest({ userId, departmentId, title, purpose, details, requiredBy, lineItems }) {
  const snap = await getUserSnapshot(userId)
  if (!await hasPermission(userId, 'pettycash', 'create')) throw new Error('Create petty cash not permitted')
  const cleaned = (lineItems || []).map((item) => ({
    description: String(item.description || '').trim(),
    quantity: item.quantity,
    unitPrice: item.unitPrice ?? item.unit_price,
    lineTotal: item.lineTotal ?? item.line_total,
  }))
  if (cleaned.length === 0) throw new Error('At least one line item is required')
  let totalCents = 0
  const normalized = []
  for (const item of cleaned) {
    if (!item.description) throw new Error('Line item description is required')
    const qty = toCents(item.quantity)
    const unit = toCents(item.unitPrice)
    const lineTotal = lineTotalCents(qty, unit)
    totalCents += lineTotal
    normalized.push({ description: item.description, quantity: item.quantity ?? 1, unitPrice: item.unitPrice ?? 0, lineTotalCents: lineTotal })
  }
  if (!title || !String(title).trim()) throw new Error('Title is required')
  const referenceNo = await nextReference('petty_cash_request', 'PC', 4)
  const [res] = await query(
    `INSERT INTO petty_cash_requests
       (reference_no, department_id, title, purpose, details, required_by, total_amount, status, requester_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?)`,
    [referenceNo, Number(departmentId), String(title).trim(), purpose || '', details || '', requiredBy || null, centsToString(totalCents), userId],
  )
  for (const item of normalized) {
    await query(
      'INSERT INTO petty_cash_line_items (request_id, description, quantity, unit_price, line_total) VALUES (?, ?, ?, ?, ?)',
      [res.insertId, item.description, centsToString(toCents(item.quantity)), centsToString(toCents(item.unitPrice)), centsToString(item.lineTotalCents)],
    )
  }
  await logAudit(userId, 'petty_cash_created', 'petty_cash_request', String(res.insertId), { after: { reference_no: referenceNo, total: centsToString(totalCents) } })
  return { id: res.insertId, reference_no: referenceNo, total_amount: centsToString(totalCents) }
}

export async function submitPettyCashRequest(userId, requestId) {
  const snap = await getUserSnapshot(userId)
  const request = await queryOne('SELECT * FROM petty_cash_requests WHERE id = ?', [requestId])
  if (!request) throw new Error('Petty cash request not found')
  if (Number(request.requester_id) !== Number(userId)) throw new Error('Only the requester can submit')
  if (request.status !== 'draft') throw new Error(`Petty cash is not a draft (current: ${request.status})`)
  await query('UPDATE petty_cash_requests SET status = ?, submitted_at = ? WHERE id = ?', ['submitted', utcNow(), requestId])
  const { instance } = await startWorkflow({
    module: 'petty_cash', requestType: 'standard', title: request.reference_no,
    recordKind: RECORD_KIND, recordId: requestId, initiatorId: userId, departmentId: request.department_id,
  })
  await logAudit(userId, 'petty_cash_submitted', 'petty_cash_request', String(requestId), { after: { instance_id: instance.id } })
  return instance
}

export async function actOnPettyCashApproval(userId, requestId, decision, comment = '') {
  const instanceRow = await queryOne('SELECT * FROM workflow_instances WHERE record_kind = ? AND record_id = ?', [RECORD_KIND, String(requestId)])
  if (!instanceRow) throw new Error('Petty cash workflow not found')
  const result = await actOnWorkflow(userId, Number(instanceRow.id), decision, comment)
  const request = await queryOne('SELECT status FROM petty_cash_requests WHERE id = ?', [requestId])
  let newStatus = request.status
  if (decision === 'approve') {
    newStatus = result.instance_status === 'completed' ? 'approved' : 'pending_finance'
    if (newStatus === 'pending_finance') {
      const [inst] = await query('SELECT owner_user_id FROM workflow_instances WHERE id = ?', [instanceRow.id])
      await query('UPDATE petty_cash_requests SET hod_id = ? WHERE id = ?', [Number(inst.owner_user_id), requestId])
    }
  } else if (decision === 'reject') {
    newStatus = 'rejected'
  } else if (decision === 'return') {
    newStatus = 'returned'
  }
  if (['approved', 'disbursed', 'closed', 'rejected'].includes(newStatus)) {
    await query('UPDATE petty_cash_requests SET status = ?, updated_at = ? WHERE id = ?', [newStatus, utcNow(), requestId])
  }
  await logAudit(userId, `petty_cash_${decision}d`, 'petty_cash_request', String(requestId), { after: { status: newStatus } })
  const view = await viewPettyCashRequest(userId, requestId)
  return { ...result, request: { id: requestId, status: newStatus, total_amount: view.total_amount } }
}

export async function disbursePettyCash(userId, requestId) {
  if (!await hasPermission(userId, 'pettycash', 'manage')) throw new Error('Disbursement recording not permitted')
  const request = await queryOne('SELECT * FROM petty_cash_requests WHERE id = ?', [requestId])
  if (!request) throw new Error('Petty cash request not found')
  if (request.status !== 'approved') throw new Error(`Petty cash must be approved before disbursement (current: ${request.status})`)
  await tx(async (conn) => {
    await conn.query('UPDATE petty_cash_requests SET status = ?, disbursed_at = ?, payment_recorder_id = ?, updated_at = ? WHERE id = ?', [
      'disbursed', utcNow(), userId, utcNow(), requestId,
    ])
  })
  await logAudit(userId, 'petty_cash_disbursed', 'petty_cash_request', String(requestId), { after: { amount: formatMoney(await sumLineItems(requestId)) } })
  await notify([request.requester_id], { type: 'petty_cash_disbursed', entity: 'petty_cash_request', entityId: String(requestId), title: `Petty cash disbursed: ${request.reference_no}`, body: `${formatMoney(await sumLineItems(requestId))} — payment recorded`, link: `/petty-cash/${requestId}` })
  return await viewPettyCashRequest(userId, requestId)
}
