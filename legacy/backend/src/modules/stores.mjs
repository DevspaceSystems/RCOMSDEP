/**
 * RCOMSDEP stores — Module 08
 * Standalone Stores department: item catalogue, stock movement ledger,
 * employee requests, availability review, reserve/issue, receipt of
 * purchased goods, shortage handoff to Procurement.
 */
import { query, queryOne, tx } from '../db.mjs'
import { getUserSnapshot, getDepartmentScope, hasPermission, isHodOf, hasRole } from '../authz.mjs'
import { startWorkflow, actOnWorkflow } from '../workflow.mjs'
import { logAudit } from '../audit.mjs'
import { notify } from '../notify.mjs'
import { utcNow, nextReference, formatMoney } from '../util.mjs'

const RECORD_KIND = 'stores_request'

async function stockBalance(itemId) {
  const [rows] = await query('SELECT COALESCE(SUM(quantity), 0) AS q FROM stock_movements WHERE item_id = ?', [itemId])
  return Number(rows[0]?.q ?? 0)
}

export async function listItems(userId) {
  // Requesters need the catalogue to raise a request even without full stores visibility.
  const canView = await hasPermission(userId, 'stores', 'view')
  const canRequest = await hasPermission(userId, 'stores', 'request')
  if (!canView && !canRequest) throw new Error('Stores view not permitted')
  const [rows] = await query('SELECT * FROM stores_items WHERE active = 1 ORDER BY item_code')
  return rows
}

export async function createItem(userId, { itemCode, description, unit, category, active = true }) {
  if (!(await hasPermission(userId, 'stores', 'manage'))) throw new Error('Create items not permitted')
  const [row] = await query('INSERT INTO stores_items (item_code, description, unit, category, active) VALUES (?, ?, ?, ?, ?)', [
    String(itemCode || '').trim(), String(description || ''), String(unit || 'Each'), String(category || ''), active ? 1 : 0,
  ])
  await logAudit(userId, 'store_item_created', 'stores_item', String(row.insertId), { after: { item_code: itemCode } })
  return row.insertId
}

export async function getStock(userId) {
  const snap = await getUserSnapshot(userId)
  if (!(await hasPermission(userId, 'stores', 'view'))) throw new Error('Stores view not permitted')
  const [items] = await query('SELECT * FROM stores_items ORDER BY item_code')
  const out = []
  for (const item of items) {
    const balance = await stockBalance(item.id)
    out.push({ ...item, balance })
  }
  return out
}

export async function adjustStock(userId, adjustments) {
  if (!(await hasPermission(userId, 'stores', 'manage'))) throw new Error('Stock adjustments not permitted')
  const normalized = (adjustments || []).map((a) => ({
    itemId: Number(a.item_id),
    movementType: String(a.movement_type || 'adjustment'),
    quantity: Number(a.quantity),
    reason: String(a.reason || ''),
    requestId: a.request_id ? Number(a.request_id) : null,
  }))
  const out = []
  for (const adj of normalized) {
    if (!Number.isFinite(adj.quantity) || adj.quantity === 0) throw new Error('Adjustment quantity must be non-zero')
    const item = await queryOne('SELECT id, item_code, reorder_level FROM stores_items WHERE id = ?', [adj.itemId])
    if (!item) throw new Error('Store item not found')
    const balance = await stockBalance(adj.itemId)
    const after = balance + adj.quantity
    if (adj.movementType === 'issue' && after < 0) throw new Error(`Insufficient stock for ${item.item_code} (balance ${balance})`)
    await query(
      `INSERT INTO stock_movements (movement_type, item_id, quantity, request_id, record_kind, actor_user_id, reason)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [adj.movementType, adj.itemId, adj.quantity, adj.requestId, adj.requestId ? 'stores_request' : null, userId, adj.reason],
    )
    await logAudit(userId, `stock_${adj.movementType}`, 'stock_movement', String(adj.itemId), {
      after: { item_code: item.item_code, quantity: adj.quantity, balance_after: after },
    })
    out.push({ item_code: item.item_code, quantity: adj.quantity, balance_after: after })
  }
  return out
}

export async function listRequests({ userId, status }) {
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  const canViewStores = await hasPermission(userId, 'stores', 'view')
  const isStoresStaff = canViewStores && (isHodOf(snap, snap.department_id) || hasRole(snap, 'Stores'))
  const conds = []
  const params = []
  if (Number.isInteger(snap.department_id) && !scope.has('*')) {
    conds.push('r.department_id = ?')
    params.push(Number(snap.department_id))
  } else if (scope.has('*')) {
    conds.push('1 = 1')
  }
  if (status) { conds.push('r.status = ?'); params.push(status) }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : ''
  const [rows] = await query(
    `SELECT r.*, i.item_code, i.description AS item_description, i.unit,
            CONCAT(u.first_name, ' ', u.last_name) AS requester_name
     FROM stores_requests r
     LEFT JOIN stores_items i ON i.id = r.item_id
     LEFT JOIN users u ON u.id = r.requester_id
     ${where} ORDER BY r.created_at DESC`,
    params,
  )
  return rows
}

export async function getRequest(userId, requestId) {
  const snap = await getUserSnapshot(userId)
  const request = await queryOne('SELECT * FROM stores_requests WHERE id = ?', [requestId])
  if (!request) throw new Error('Stores request not found')
  const deptVisible = (await getDepartmentScope(snap)).has(Number(request.department_id))
  const isRequester = Number(request.requester_id) === Number(userId)
  const isStoresStaff = isHodOf(snap, request.department_id) || await hasPermission(userId, 'stores', 'manage')
  if (!deptVisible && !isRequester && !isStoresStaff) {
    const error = new Error('Stores request not visible')
    error.status = 403
    throw error
  }
  const [item] = await query('SELECT item_code, description, unit FROM stores_items WHERE id = ?', [request.item_id])
  const [requester] = await query('SELECT first_name, last_name FROM users WHERE id = ?', [request.requester_id])
  const balance = await stockBalance(request.item_id)
  return {
    ...request,
    item_code: item?.item_code || null,
    item_description: item?.description || null,
    unit: item?.unit || null,
    requester_name: requester?.[0] ? `${requester[0].first_name} ${requester[0].last_name}` : '',
    stock_balance: balance,
  }
}

export async function createRequest({ userId, itemId, quantity, purpose, requiredBy }) {
  const snap = await getUserSnapshot(userId)
  if (!await hasPermission(userId, 'stores', 'request')) throw new Error('Stores request not permitted')
  const item = await queryOne('SELECT id, item_code FROM stores_items WHERE id = ? AND active = 1', [itemId])
  if (!item) throw new Error('Active store item required')
  if (!Number(quantity) || Number(quantity) <= 0) throw new Error('Quantity must be positive')
  const referenceNo = await nextReference('stores_request', 'STO', 4)
  const [res] = await query(
    `INSERT INTO stores_requests (reference_no, requester_id, item_id, quantity, purpose, required_by, status, department_id)
     VALUES (?, ?, ?, ?, ?, ?, 'draft', ?)`,
    [referenceNo, userId, item.id, formatMoney(Number(quantity) * 100), purpose || '', requiredBy || null, snap.department_id],
  )
  await logAudit(userId, 'stores_request_created', 'stores_request', String(res.insertId), { after: { reference_no: referenceNo } })
  return { id: res.insertId, reference_no: referenceNo }
}

export async function submitRequest(userId, requestId) {
  const request = await queryOne('SELECT * FROM stores_requests WHERE id = ?', [requestId])
  if (!request) throw new Error('Stores request not found')
  if (request.status !== 'draft') throw new Error('Stores request is not a draft')
  await query('UPDATE stores_requests SET status = ?, submitted_at = ? WHERE id = ?', ['submitted', utcNow(), requestId])
  const { instance } = await startWorkflow({
    module: 'stores', requestType: 'request', title: request.reference_no,
    recordKind: RECORD_KIND, recordId: requestId, initiatorId: userId, departmentId: request.department_id,
  })
  await logAudit(userId, 'stores_request_submitted', 'stores_request', String(requestId), { after: { instance_id: instance.id } })
  return instance
}

export async function actOnRequest(userId, requestId, decision, comment = '') {
  const snap = await getUserSnapshot(userId)
  const instanceRow = await queryOne('SELECT * FROM workflow_instances WHERE record_kind = ? AND record_id = ?', [RECORD_KIND, String(requestId)])
  const request = await queryOne('SELECT * FROM stores_requests WHERE id = ?', [requestId])
  if (!instanceRow || !request) throw new Error('Stores request not found')
  if (decision === 'approve') {
    // Stores staff or HOD approve: complete the workflow instance, then mark the request.
    if (!(await hasPermission(userId, 'stores', 'approve'))) throw new Error('Stores approve not permitted')
    if (instanceRow.status === 'in_progress') {
      const [actions] = await query('SELECT id FROM workflow_actions WHERE instance_id = ? AND status = \'pending\' ORDER BY id LIMIT 1', [instanceRow.id])
      if (actions.length) await actOnWorkflow(userId, actions[0].id, 'approve', 'Approved')
    }
    await query('UPDATE stores_requests SET status = ?, decided_at = ? WHERE id = ?', ['approved', utcNow(), requestId])
    await notify([request.requester_id], { type: 'stores_approved', entity: 'stores_request', entityId: String(requestId), title: `Stores approved: ${request.reference_no}`, body: 'Item in stock.', link: `/stores/${requestId}` })
  } else if (decision === 'reject') {
    if (!(await hasPermission(userId, 'stores', 'manage'))) throw new Error('Stores reject not permitted')
    await query('UPDATE stores_requests SET status = ?, rejected_reason = ?, decided_at = ? WHERE id = ?', ['rejected', String(comment).slice(0, 300), utcNow(), requestId])
    await notify([request.requester_id], { type: 'stores_rejected', entity: 'stores_request', entityId: String(requestId), title: `Stores rejected: ${request.reference_no}`, body: String(comment).slice(0, 300), link: `/stores/${requestId}` })
  }
  await logAudit(userId, `stores_request_${decision}`, 'stores_request', String(requestId), { after: { status: decision === 'approve' ? 'approved' : 'rejected' } })
  void snap
  return await getRequest(userId, requestId)
}

export async function reserveRequest(userId, requestId) {
  const request = await queryOne('SELECT * FROM stores_requests WHERE id = ?', [requestId])
  if (!request) throw new Error('Stores request not found')
  if (request.status !== 'approved') throw new Error('Stores request must be approved first')
  const balance = await stockBalance(request.item_id)
  if (balance < request.quantity) throw new Error(`Insufficient stock: balance ${balance} < required ${request.quantity}`)
  return await tx(async (conn) => {
    await conn.query('INSERT INTO stock_movements (movement_type, item_id, quantity, request_id, record_kind, actor_user_id, reason) VALUES (?, ?, ?, ?, ?, ?, ?)', [
      'reservation', request.item_id, -request.quantity, request.id, RECORD_KIND, userId, `Reserved for ${request.reference_no}`,
    ])
    await conn.query('UPDATE stores_requests SET status = ? WHERE id = ?', ['reserved', requestId])
    await logAudit(userId, 'stores_request_reserved', 'stores_request', String(requestId), { after: { quantity: request.quantity } })
    return await getRequest(userId, requestId)
  })
}

export async function issueRequest(userId, requestId) {
  const request = await queryOne('SELECT * FROM stores_requests WHERE id = ?', [requestId])
  if (!request) throw new Error('Stores request not found')
  if (request.status !== 'reserved') throw new Error(`Stores request is not reserved (current: ${request.status})`)
  const balance = await stockBalance(request.item_id)
  if (balance < request.quantity) throw new Error(`Insufficient stock: balance ${balance} < required ${request.quantity}`)
  await query(
    `INSERT INTO stock_movements (movement_type, item_id, quantity, request_id, record_kind, actor_user_id, reason)
     VALUES ('issue', ?, ?, ?, ?, ?, ?)`,
    [request.item_id, -request.quantity, request.id, RECORD_KIND, userId, `Issued for ${request.reference_no}`],
  )
  await query('UPDATE stores_requests SET status = ?, fulfilled_quantity = ?, issued_by = ? WHERE id = ?', ['fulfilled', request.quantity, userId, requestId])
  await notify([request.requester_id], { type: 'stores_fulfilled', entity: 'stores_request', entityId: String(requestId), title: `Item issued: ${request.reference_no}`, body: `${formatMoney(Math.round(request.quantity * 100))} of stock issued.`, link: `/stores/${requestId}` })
  await logAudit(userId, 'stores_request_issued', 'stores_request', String(requestId), { after: { quantity: request.quantity } })
  return await getRequest(userId, requestId)
}

export async function receiveRequest(userId, requestId, { quantity, reason }) {
  const request = await queryOne('SELECT * FROM stores_requests WHERE id = ?', [requestId])
  if (!request) throw new Error('Stores request not found')
  if (['fulfilled', 'rejected', 'shortage'].includes(request.status)) throw new Error(`Stores request already ${request.status}`)
  const qty = quantity !== undefined ? Number(quantity) : Number(request.quantity)
  if (!Number.isFinite(qty) || qty < 0) throw new Error('Receipt quantity must be non-negative')
  await query(
    `INSERT INTO stock_movements (movement_type, item_id, quantity, request_id, record_kind, actor_user_id, reason)
     VALUES ('receipt', ?, ?, ?, ?, ?, ?)`,
    [request.item_id, qty, request.id, RECORD_KIND, userId, reason || `Purchased goods received for ${request.reference_no}`],
  )
  await query('UPDATE stores_requests SET status = ? WHERE id = ?', ['fulfilled', requestId])
  await logAudit(userId, 'stores_request_received', 'stores_request', String(requestId), { after: { quantity: qty, reason: reason || null } })
  return await getRequest(userId, requestId)
}

export async function markShortage(userId, requestId) {
  const request = await queryOne('SELECT * FROM stores_requests WHERE id = ?', [requestId])
  if (!request) throw new Error('Stores request not found')
  await query('UPDATE stores_requests SET status = ? WHERE id = ?', ['shortage', requestId])
  // Hand off to Procurement: create a linked sourcing task.
  const { createProcurementTask } = await import('./procurement.mjs')
  const taskId = await createProcurementTask({
    userId, taskType: 'stock_shortage', linkedStoresRequestId: request.id,
    itemOrService: `${request.item_id ? 'Item' : 'Stock item'} shortage`, quantity: request.quantity,
    specification: `Items requested via ${request.reference_no}; stock unavailable at Stores.`,
    linkedMemoId: null,
  })
  await notify([userId], { type: 'stores_shortage_sourced', entity: 'stores_request', entityId: String(requestId), title: `Shortage sourced: ${request.reference_no}`, body: `Procurement task created for the shortfall.`, link: `/procurement/tasks/${taskId.id}` })
  return { request: { id: requestId, status: 'shortage' }, procurementTaskId: taskId.id }
}

export async function getDashboard(userId) {
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  const stockList = await getStock(userId)
  const lowStock = stockList.filter((i) => i.reorder_level && i.balance <= i.reorder_level).length
  const [stockItems] = await query('SELECT COUNT(*) AS c FROM stores_items WHERE active = 1')
  const conds = []
  const params = []
  if (scope.has('*')) {
    conds.push('1 = 1')
  } else {
    const depts = [...scope].filter((v) => typeof v === 'number')
    if (depts.length) {
      conds.push(`department_id IN (${depts.map(() => '?').join(',')})`)
      params.push(...depts)
    } else {
      conds.push('department_id IS NULL')
    }
  }
  conds.push(`status IN ('draft','submitted','approved','reserved')`)
  const [queue] = await query(`SELECT COUNT(*) AS c FROM stores_requests WHERE ${conds.join(' AND ')}`, params)
  return { total_items: Number(stockItems[0].c), low_stock_items: lowStock, low_stock_reorder_alerts: lowStock, active_requests: Number(queue[0].c) }
}

export { getUserSnapshot, hasRole }
