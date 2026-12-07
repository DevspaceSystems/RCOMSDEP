/**
 * RCOMSDEP memos — Module 06 (PRD v0.2 §4.3)
 * Drafts, Inbox, Sent, Copied; create/edit draft, submit, detail, attachments,
 * generated reference number, history, approver decisions.
 */
import { query, queryOne, tx } from '../db.mjs'
import { getUserSnapshot, getDepartmentScope, hasPermission, isHodOf, hasRole } from '../authz.mjs'
import { startWorkflow, actOnWorkflow, getInstanceView, terminalHooks } from '../workflow.mjs'
import { logAudit } from '../audit.mjs'
import { notify } from '../notify.mjs'
import { nextReference, formatMoney, parseJsonArray, utcNow } from '../util.mjs'

const RECORD_KIND = 'memo'

terminalHooks.memos = async ({ conn, instance, decision }) => {
  const [rows] = await query('SELECT status FROM memos WHERE id = ?', [Number(instance.record_id)])
  if (!rows.length) return
  const status = decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : instance.status
  if (['approved', 'rejected', 'closed'].includes(status)) {
    await query('UPDATE memos SET status = ?, updated_at = ? WHERE id = ?', [status, utcNow(), Number(instance.record_id)])
  }
}

export async function assertMemoAccess(userId, memoId) {
  const memo = await queryOne('SELECT * FROM memos WHERE id = ?', [memoId])
  if (!memo) throw new Error('Memo not found')
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  const isRequester = Number(memo.requester_id) === Number(userId)
  const deptVisible = scope.has('*') || (memo.department_id && scope.has(Number(memo.department_id)))
  const assigned = await queryOne(
    `SELECT 1 FROM workflow_instances w
     WHERE w.record_kind = 'memo' AND w.record_id = ? AND w.status = 'in_progress' AND w.owner_user_id = ?
     LIMIT 1`,
    [memoId, userId],
  )
  const bccVisible = await queryOne('SELECT 1 FROM memo_recipients WHERE memo_id = ? AND user_id = ? AND role = ?', [memoId, userId, 'bcc'])
  const canManage = await hasPermission(userId, 'memos', 'manage')
  if (!(isRequester || deptVisible || assigned || bccVisible || canManage)) {
    const error = new Error('Memo not visible')
    error.status = 403
    throw error
  }
  return { memo, snap, scope }
}

export async function listMemos({ userId, status, type, search, limit = 50, offset = 0 }) {
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  const deptCond = scope.has('*') || !scope.size
    ? '(1 = 1)'
    : `(m.department_id IN (${[...scope].map(() => '?').join(',')}) OR (SELECT COUNT(*) FROM departments d WHERE d.id = m.department_id AND d.active = 1) = 0)`
  const params = []
  if (scope.has('*')) {
    // global scope
  } else {
    if ([...scope].some((id) => typeof id === 'number')) params.push(...[...scope].filter((id) => typeof id === 'number'))
  }
  const conds = [`(m.requester_id = ? OR (${deptCond}))`,
    `EXISTS (SELECT 1 FROM workflow_instances w WHERE w.record_kind = 'memo' AND w.record_id = m.id AND w.status = 'in_progress' AND w.owner_user_id = ?)`]
  params.unshift(userId, userId)
  if (status) { conds.push('m.status = ?'); params.push(status) }
  if (type) { conds.push('m.type = ?'); params.push(type) }
  if (search) { conds.push('(m.subject LIKE ? OR m.body LIKE ?)'); params.push(`%${search}%`, `%${search}%`) }
  const where = `WHERE ${conds.join(' OR ')}`
  // BCC-visible records
  const [bccRows] = await query('SELECT DISTINCT memo_id FROM memo_recipients WHERE user_id = ? AND role = ?', [userId, 'bcc'])
  if (bccRows.length) {
    const ids = bccRows.map((r) => Number(r.memo_id)).join(',')
    where += ` OR m.id IN (${ids})`
  }
  const count = await queryOne(`SELECT COUNT(*) AS c FROM memos m ${where}`, params)
  const [rows] = await query(
    `SELECT m.*, CONCAT(u.first_name, ' ', u.last_name) AS requester_name, d.name AS department_name
     FROM memos m
     LEFT JOIN users u ON u.id = m.requester_id
     LEFT JOIN departments d ON d.id = m.department_id
     ${where} ORDER BY m.created_at DESC LIMIT ? OFFSET ?`,
    [...params, Number(limit), Number(offset)],
  )
  const memoList = rows.map((m) => ({ ...m, type_name: m.type }))
  return { items: memoList, total: Number(count?.c ?? 0) }
}

export async function getMemoDetail(userId, memoId) {
  const { memo } = await assertMemoAccess(userId, memoId)
  const [recipients] = await query('SELECT * FROM memo_recipients WHERE memo_id = ? ORDER BY id', [memoId])
  const [attachments] = await query('SELECT * FROM memo_attachments WHERE memo_id = ? ORDER BY id', [memoId])
  const instanceRow = await queryOne('SELECT * FROM workflow_instances WHERE record_kind = ? AND record_id = ?', ['memo', String(memoId)])
  let instance = null
  if (instanceRow) {
    try {
      instance = await getInstanceView(Number(instanceRow.id), userId)
    } catch {
      instance = null
    }
  }
  // BCC recipients only visible to requester/authorized
  const snap = await getUserSnapshot(userId)
  const canSeeBcc = await hasPermission(userId, 'memos', 'manage')
  const visibleRecipients = recipients.map((r) => ({
    id: Number(r.user_id),
    name: r.role === 'bcc' && Number(r.user_id) !== Number(memo.requester_id) && !canSeeBcc
      ? '[BCC recipient]'
      : '',
    role: r.role,
  }))
  const memoView = { ...memo, recipients: visibleRecipients, attachments, instance, department_name: null, requester_name: '' }
  if (memo.department_id) {
    const [dept] = await query('SELECT name FROM departments WHERE id = ?', [memo.department_id])
    if (dept) memoView.department_name = dept[0].name
  }
  const [requester] = await query('SELECT first_name, last_name FROM users WHERE id = ?', [memo.requester_id])
  if (requester?.[0]) memoView.requester_name = `${requester[0].first_name} ${requester[0].last_name}`
  void snap
  return memoView
}

export async function createMemo({ userId, departmentId, type, subject, body, ccRecipients = [] }) {
  const snap = await getUserSnapshot(userId)
  if (!await hasPermission(userId, 'memos', 'create')) throw new Error('Create memos not permitted')
  if (!departmentId) throw new Error('Department is required')
  const referenceNo = await nextReference('memo', 'MEM', 4)
  const [res] = await query(
    `INSERT INTO memos (memo_reference_no, type, subject, body, status, requester_id, department_id, current_stage, version)
     VALUES (?, ?, ?, ?, 'draft', ?, ?, 0, 1)`,
    [referenceNo, String(type).trim() || 'general', String(subject || '').trim(), String(body || ''), snap.id, Number(departmentId)],
  )
  await logAudit(userId, 'memo_created', 'memo', String(res.insertId), { after: { reference_no: referenceNo } })
  // CC recipients (no rights)
  for (const ccUserId of ccRecipients) {
    await query('INSERT INTO memo_recipients (memo_id, user_id, role) VALUES (?, ?, ?)', [res.insertId, Number(ccUserId), 'cc'])
  }
  await notify([snap.id], { type: 'memo_drafted', entity: 'memo', entityId: String(res.insertId), title: `Draft: ${subject}`, body: referenceNo, link: `/memos/${res.insertId}` })
  return { id: res.insertId, memo_reference_no: referenceNo }
}

export async function editMemo({ userId, memoId, type, subject, body }) {
  const { memo } = await assertMemoAccess(userId, memoId)
  const snap = await getUserSnapshot(userId)
  const isRequester = Number(memo.requester_id) === Number(userId)
  const canEdit = isRequester && (await hasPermission(userId, 'memos', 'edit_draft'))
  const isReturned = memo.status === 'returned'
  if (!canEdit && !isReturned) throw new Error('Only the requester can edit a draft or returned memo')
  const [rows] = await query('SELECT status FROM workflow_actions WHERE instance_id = (SELECT id FROM workflow_instances WHERE record_kind = ? AND record_id = ?) AND status = ?', ['memo', String(memoId), 'pending'])
  if (rows.length) throw new Error('Memo cannot be edited while approval is pending')
  const [res] = await query(
    `UPDATE memos SET type = ?, subject = ?, body = ?, version = version + 1, updated_at = ? WHERE id = ?`,
    [type || memo.type, subject !== undefined ? subject : memo.subject, body !== undefined ? body : memo.body, utcNow(), memoId],
  )
  await logAudit(userId, 'memo_updated', 'memo', String(memoId), { after: { subject: res[0]?.subject ?? null } })
  void snap
  return { id: memoId }
}

export async function submitMemo(userId, memoId) {
  const { memo } = await assertMemoAccess(userId, memoId)
  const snap = await getUserSnapshot(userId)
  if (Number(memo.requester_id) !== Number(userId)) throw new Error('Only the requester can submit')
  if (!['draft', 'returned'].includes(memo.status)) throw new Error(`Memo is not a draft (current: ${memo.status})`)
  const [rows] = await query(
    `UPDATE memos SET status = 'submitted', current_stage = 0, submitted_at = ? WHERE id = ?`,
    [utcNow(), memoId],
  )
  void rows
  const { instance } = await startWorkflow({
    module: 'memos', requestType: memo.type, title: memo.memo_reference_no,
    recordKind: 'memo', recordId: memoId, initiatorId: snap.id, departmentId: memo.department_id,
  })
  await logAudit(userId, 'memo_submitted', 'memo', String(memoId), { after: { instance_id: instance.id } })
  return instance
}

export async function actOnMemoApproval(userId, memoId, decision, comment = '') {
  const { memo } = await assertMemoAccess(userId, memoId)
  const instanceRow = await queryOne('SELECT * FROM workflow_instances WHERE record_kind = ? AND record_id = ?', ['memo', String(memoId)])
  if (!instanceRow) throw new Error('Memo workflow not found')
  const [pending] = await query(
    "SELECT id FROM workflow_actions WHERE instance_id = ? AND status = 'pending' AND assigned_to_user_id = ? ORDER BY id LIMIT 1",
    [instanceRow.id, userId],
  )
  if (!pending.length) throw new Error('No pending approval action assigned to you')
  const result = await actOnWorkflow(userId, Number(pending[0].id), decision, comment)
  const [updated] = await query('SELECT * FROM memos WHERE id = ?', [memoId])
  return { ...result, memo: { id: memo.id, reference_no: memo.memo_reference_no, status: updated?.[0]?.status ?? memo.status } }
}

export async function getMyMemos(userId) {
  return listMemos({ userId })
}

export async function uploadMemoAttachment(memoId, userId, upload) {
  const { memo, snap } = await assertMemoAccess(userId, memoId)
  if (memo.status !== 'draft') throw new Error('Attachments can only be added to drafts')
  const originalName = String(upload.originalName || upload.filename || 'attachment')
  const [rows] = await query(
    `INSERT INTO memo_attachments (memo_id, original_name, filename, mime_type, size_bytes, storage_key, uploaded_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [memoId, originalName, upload.filename, upload.mimeType || 'application/octet-stream', upload.size, upload.storageKey, snap.id],
  )
  await logAudit(userId, 'memo_attachment_uploaded', 'memo', String(memoId), { after: { filename: upload.filename } })
  return { id: rows.insertId, original_name: originalName }
}

export async function getMemoAttachment(userId, attachmentId) {
  const [row] = await query('SELECT * FROM memo_attachments WHERE id = ?', [attachmentId])
  if (!row) throw new Error('Attachment not found')
  const { memo } = await assertMemoAccess(userId, Number(row.memo_id))
  return { ...row, memo }
}

export async function listMemoTypes() {
  const [rows] = await query('SELECT name, value FROM reference_data WHERE category = ? AND active = 1 ORDER BY name', ['memo_types'])
  return rows.map((r) => ({ name: r.name, description: r.value?.description || '' }))
}

void parseJsonArray
