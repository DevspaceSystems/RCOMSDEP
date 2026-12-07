/**
 * RCOMSDEP procurement — Module 09
 * Standalone Procurement department: sourced tasks from Stores/memos, supplier
 * and quotation records, purchase records, finance handoff, delivery tracking.
 */
import { query, queryOne, tx } from '../db.mjs'
import { utcNow, nextReference, formatMoney } from '../util.mjs'
import { getUserSnapshot, getDepartmentScope, hasPermission, isHodOf, hasRole } from '../authz.mjs'
import { notify } from '../notify.mjs'
import { logAudit } from '../audit.mjs'

const TASK_STATUSES = ['raised', 'quoted', 'approved', 'ordered', 'delivered', 'closed', 'rejected']

export async function createProcurementTask({
  userId, taskType = 'sourcing', linkedStoresRequestId = null, linkedMemoId = null,
  itemOrService, quantity = null, specification = '', supplierId = null, estimatedCost = null,
}) {
  if (!await hasPermission(userId, 'procurement', 'create_task')) throw new Error('Create procurement tasks not permitted')
  const referenceNo = await nextReference('procurement_task', 'PRM', 4)
  const [res] = await query(
    `INSERT INTO procurement_tasks
       (reference_no, task_type, linked_stores_request_id, linked_memo_id, item_or_service, quantity, specification, supplier_id, estimated_cost, procurement_status, created_by, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'raised', ?, ?)`,
    [referenceNo, taskType, linkedStoresRequestId, linkedMemoId, String(itemOrService).trim(), quantity !== null ? Number(quantity) : null, specification, supplierId, estimatedCost !== null ? formatMoney(Number(estimatedCost)) : null, userId, utcNow()],
  )
  await logAudit(userId, 'procurement_task_created', 'procurement_task', String(res.insertId), { after: { reference_no: referenceNo } })
  return { id: res.insertId, reference_no: referenceNo }
}

export async function listTasks({ userId, status, linkedStoresRequestId }) {
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  const conds = []
  const params = []
  const depts = [...scope].filter((v) => typeof v === 'number')
  if (scope.has('*')) {
    conds.push('1 = 1')
  } else if (depts.length) {
    // Task is linked to a Stores request or memo in one of the user's departments.
    conds.push(
      `(t.linked_stores_request_id IN (SELECT id FROM stores_requests WHERE department_id IN (${depts.map(() => '?').join(',')}))
        OR t.linked_memo_id IN (SELECT id FROM memos WHERE department_id IN (${depts.map(() => '?').join(',')})))`
    )
    params.push(...depts, ...depts)
  } else {
    conds.push('0 = 1')
  }
  if (status) { conds.push('t.procurement_status = ?'); params.push(status) }
  if (linkedStoresRequestId) { conds.push('t.linked_stores_request_id = ?'); params.push(Number(linkedStoresRequestId)) }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : ''
  const [rows] = await query(`SELECT t.* FROM procurement_tasks t ${where} ORDER BY t.created_at DESC`, params)
  const out = []
  for (const task of rows) {
    const [quotes] = await query('SELECT COUNT(*) AS c FROM procurement_quotations WHERE task_id = ?', [task.id])
    out.push({ ...task, quotations_count: Number(quotes[0].c), statuses_list: TASK_STATUSES })
  }
  return out
}

export async function getTask(userId, taskId) {
  const task = await queryOne('SELECT * FROM procurement_tasks WHERE id = ?', [taskId])
  if (!task) throw new Error('Procurement task not found')
  const [quotes] = await query('SELECT * FROM procurement_quotations WHERE task_id = ? ORDER BY received_at DESC', [taskId])
  const [po] = await query('SELECT * FROM procurement_purchase_orders WHERE task_id = ?', [taskId])
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  const depts = [...scope].filter((v) => typeof v === 'number')
  const linkedDept = task.linked_stores_request_id
    ? await queryOne('SELECT department_id FROM stores_requests WHERE id = ?', [task.linked_stores_request_id])
    : null
  const visible =
    scope.has('*') ||
    (task.department_id && scope.has(Number(task.department_id))) ||
    hasRole(snap, 'Stores') ||
    (linkedDept && scope.has(Number(linkedDept.department_id)))
  if (!visible) {
    const error = new Error('Procurement task not visible')
    error.status = 403
    throw error
  }
  return { ...task, quotations: quotes, purchase_order: po || null }
}

export async function addQuotation(userId, taskId, { supplierId, quotationReference, quotedAmount, notes = '' }) {
  const task = await getTask(userId, taskId)
  if (task.procurement_status !== 'raised' && task.procurement_status !== 'quoted') {
    throw new Error('Quotations can only be added to raised or quoted tasks')
  }
  if (!await hasPermission(userId, 'procurement', 'review')) throw new Error('Quotation review not permitted')
  const supplier = await queryOne('SELECT id, name FROM procurement_suppliers WHERE id = ?', [Number(supplierId)])
  if (!supplier) throw new Error('Supplier not found')
  const [row] = await query('INSERT INTO procurement_quotations (task_id, supplier_id, quotation_reference, quoted_amount, received_at, received_by, notes) VALUES (?, ?, ?, ?, ?, ?, ?)', [
    taskId, supplier.id, String(quotationReference || ''), quotedAmount !== undefined && quotedAmount !== null ? formatMoney(Number(quotedAmount)) : null, utcNow(), userId, notes,
  ])
  const [quotes] = await query('SELECT * FROM procurement_quotations WHERE task_id = ? ORDER BY received_at DESC, id DESC LIMIT 1', [taskId])
  // The first quotation moves the task to quoted; selection happens at approve/order time.
  if (task.procurement_status === 'raised') {
    await query('UPDATE procurement_tasks SET procurement_status = ? WHERE id = ?', ['quoted', taskId])
  }
  await logAudit(userId, 'procurement_quotation_added', 'procurement_task', String(taskId), { after: { quotation_id: row.insertId, supplier: supplier.name } })
  return { ...await getTask(userId, taskId), quotation_id: row.insertId, quotations: quotes }
}

export async function approveTask(userId, taskId) {
  if (!await hasPermission(userId, 'procurement', 'approve')) throw new Error('Procurement approve not permitted')
  const task = await getTask(userId, taskId)
  if (!['raised', 'quoted', 'approved'].includes(task.procurement_status)) {
    throw new Error(`Cannot approve task at status ${task.procurement_status}`)
  }
  await query('UPDATE procurement_tasks SET procurement_status = ?, approved_by = ?, updated_at = ? WHERE id = ?', ['approved', userId, utcNow(), taskId])
  await logAudit(userId, 'procurement_task_approved', 'procurement_task', String(taskId), { after: { approved_by: userId } })
  return await getTask(userId, taskId)
}

export async function orderTask(userId, taskId) {
  if (!await hasPermission(userId, 'procurement', 'order')) throw new Error('Procurement order not permitted')
  const task = await getTask(userId, taskId)
  if (task.procurement_status !== 'approved') throw new Error('Task must be approved before ordering')
  const [firstQuote] = await query('SELECT supplier_id FROM procurement_quotations WHERE task_id = ? ORDER BY received_at ASC LIMIT 1', [taskId])
  const supplierId = task.supplier_id || firstQuote?.supplier_id || 0
  const purchaseReference = `PO-${String(task.reference_no).replace(/^PRM/, 'PO')}`
  const [row] = await query('INSERT INTO procurement_purchase_orders (task_id, purchase_reference, supplier_id, amount, status, ordered_by, ordered_at) VALUES (?, ?, ?, ?, \'ordered\', ?, ?)', [
    taskId, purchaseReference, supplierId, task.quoted_amount || null, userId, utcNow(),
  ])
  await query('UPDATE procurement_tasks SET procurement_status = ?, updated_at = ? WHERE id = ?', ['ordered', utcNow(), taskId])
  await notify([task.created_by], { type: 'procurement_ordered', entity: 'procurement_task', entityId: String(taskId), title: `Purchase ordered: ${task.reference_no}`, body: `Order created for ${task.item_or_service}.`, link: `/procurement/tasks/${taskId}` })
  await logAudit(userId, 'procurement_task_ordered', 'procurement_task', String(taskId), { after: { purchase_reference: row.purchase_reference } })
  return await getTask(userId, taskId)
}

export async function markDelivered(userId, taskId) {
  if (!await hasPermission(userId, 'procurement', 'review')) throw new Error('Delivery review not permitted')
  const task = await getTask(userId, taskId)
  if (task.procurement_status !== 'ordered') throw new Error('Task must be ordered first')
  await query('UPDATE procurement_tasks SET procurement_status = ?, delivery_date = ?, updated_at = ? WHERE id = ?', ['delivered', new Date().toISOString().slice(0, 10), utcNow(), taskId])
  await notify([task.created_by], { type: 'procurement_delivered', entity: 'procurement_task', entityId: String(taskId), title: `Purchase delivered: ${task.reference_no}`, body: `Goods for ${task.item_or_service} received by Stores.`, link: `/procurement/tasks/${taskId}` })
  await logAudit(userId, 'procurement_task_delivered', 'procurement_task', String(taskId), { after: { delivery_date: task.delivery_date } })
  return await getTask(userId, taskId)
}

export async function notifyStores(userId, taskId) {
  if (!await hasPermission(userId, 'procurement', 'order')) throw new Error('Notify Stores not permitted')
  const task = await getTask(userId, taskId)
  const [storesUsers] = await query(
    `SELECT id FROM users u
     WHERE u.employment_status = 'active'
       AND (u.department_id IN (SELECT id FROM departments WHERE code = 'STO')
            OR EXISTS (SELECT 1 FROM user_role_assignments a JOIN roles r ON r.id = a.role_id
                       WHERE a.user_id = u.id AND r.name = 'Stores' AND a.effective_from <= ?))`,
    [utcToday()],
  )
  await notify(storesUsers.map((s) => Number(s.id)), { type: 'procurement_notified', entity: 'procurement_task', entityId: String(taskId), title: `Deliveries expected: ${task.item_or_service}`, body: `Procurement notifies Stores — goods expected for ${task.reference_no} soon.`, link: `/stores` })
  await logAudit(userId, 'procurement_stores_notified', 'procurement_task', String(taskId), {})
  return { ok: true, stores_notified: storesUsers.length }
}

export async function getDashboard(userId) {
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  const conds = []
  const params = []
  const depts = [...scope].filter((v) => typeof v === 'number')
  if (scope.has('*')) {
    conds.push('1 = 1')
  } else if (depts.length) {
    conds.push(`t.linked_stores_request_id IN (SELECT id FROM stores_requests WHERE department_id IN (${depts.map(() => '?').join(',')}))`)
    params.push(...depts)
  } else {
    conds.push('0 = 1')
  }
  const [raised] = await query(`SELECT COUNT(*) AS c FROM procurement_tasks t WHERE ${conds.join(' AND ')} AND t.procurement_status = 'raised'`, params)
  const [quoted] = await query(`SELECT COUNT(*) AS c FROM procurement_tasks t WHERE ${conds.join(' AND ')} AND t.procurement_status = 'quoted'`, [...params])
  const [approved] = await query(`SELECT COUNT(*) AS c FROM procurement_tasks t WHERE ${conds.join(' AND ')} AND t.procurement_status = 'approved'`, [...params])
  const [ordered] = await query(`SELECT COUNT(*) AS c FROM procurement_tasks t WHERE ${conds.join(' AND ')} AND t.procurement_status IN ('ordered','delivered')`, [...params])
  return { raised: Number(raised[0].c), quoted: Number(quoted[0].c), approved: Number(approved[0].c), ordered: Number(ordered[0].c) }
}

export async function listSuppliers(userId) {
  if (!await hasPermission(userId, 'procurement', 'view')) throw new Error('Procurement view not permitted')
  const [rows] = await query('SELECT id, name, email, phone, notes FROM procurement_suppliers ORDER BY name')
  return rows
}

function utcToday() {
  return new Date().toISOString().slice(0, 10)
}

export { getUserSnapshot, hasRole }
