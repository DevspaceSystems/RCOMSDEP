/**
 * RCOMSDEP correspondence — Module 10
 * Incoming registration (Front Desk), outgoing creation (Administration),
 * routing, CC/BCC, search. Confidential classification is restricted by default;
 * BCC is hidden from ordinary recipient payloads.
 */
import { query, queryOne, tx } from '../db.mjs'
import { nextReference, utcNow } from '../util.mjs'
import { getUserSnapshot, getDepartmentScope, hasPermission, hasRole } from '../authz.mjs'
import { logAudit } from '../audit.mjs'
import { notify } from '../notify.mjs'

export const INTEGRATIONS = {} // mail/Outlook integration adapter config — not configured in development.

async function intakeDestination() {
  const row = await queryOne('SELECT value FROM reference_data WHERE category = ? AND name = ?', ['correspondence_intake', 'default_assignment_department'])
  if (row) {
    try {
      return await queryOne('SELECT id FROM departments WHERE code = ?', [row.value?.department_code ?? row.value])
    } catch {
      return null
    }
  }
  return queryOne('SELECT id FROM departments WHERE code = ?', ['ADM'])
}

export async function canSeeBcc(userId) {
  const snap = await getUserSnapshot(userId)
  return hasRole(snap, 'HR') || hasRole(snap, 'Admin') || hasRole(snap, 'Management') || hasPermission(userId, 'correspondence', 'read_confidential')
}

export async function listIncoming({ userId, search, status, limit = 50, offset = 0 }) {
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  const depts = [...scope].filter((v) => typeof v === 'number')
  const canManage = await hasPermission(userId, 'correspondence', 'manage')
  const canSeeBcc = await canSeeBcc(userId)
  const conds = ["c.direction = 'incoming'"]
  const params = []
  if (depts.length) {
    conds.push(`(c.destination_department_id IN (${depts.map(() => '?').join(',')}) OR c.assigned_to_user_id = ?)`)
    params.push(...depts, userId)
  }
  if (status) { conds.push('c.status = ?'); params.push(status) }
  if (search) { conds.push('(c.reference_no LIKE ? OR c.subject LIKE ?)'); params.push(`%${search}%`, `%${search}%`) }
  const [count] = await query(`SELECT COUNT(*) AS c FROM correspondence_records c WHERE ${conds.join(' AND ')}`, params)
  const [rows] = await query(`SELECT c.* FROM correspondence_records c WHERE ${conds.join(' AND ')} ORDER BY c.created_at DESC LIMIT ? OFFSET ?`, [...params, Number(limit), Number(offset)])
  return { items: rows.map((r) => ({ ...r, bcc_emails: canSeeBcc ? r.bcc_emails : [] })), total: Number(count[0].c) }
}

export async function listOutgoing({ userId, search, status }) {
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  const depts = [...scope].filter((v) => typeof v === 'number')
  const canManage = await hasPermission(userId, 'correspondence', 'manage')
  const conds = ["r.direction = 'outgoing'"]
  const params = []
  if (depts.length) {
    conds.push(`r.destination_department_id IN (${depts.map(() => '?').join(',')})`)
    params.push(...depts)
  } else if (!scope.has('*')) {
    conds.push('0 = 1')
  }
  if (status) { conds.push('r.status = ?'); params.push(status) }
  if (search) { conds.push('(r.reference_no LIKE ? OR r.subject LIKE ? OR r.recipient_organization LIKE ?)'); params.push(`%${search}%`, `%${search}%`, `%${search}%`) }
  const where = `WHERE ${conds.join(' AND ')}`
  const [rows] = await query(`SELECT r.* FROM correspondence_records r ${where} ORDER BY r.created_at DESC`, params)
  return rows
}

export async function getRecord(userId, recordId) {
  const snap = await getUserSnapshot(userId)
  const record = await queryOne('SELECT * FROM correspondence_records WHERE id = ?', [recordId])
  if (!record) throw new Error('Correspondence record not found')
  const deptVisible = (await getDepartmentScope(snap)).has(Number(record.destination_department_id))
  const assigned = Number(record.assigned_to_user_id) === Number(userId)
  const confidential = record.classification === 'confidential'
  const canManage = await hasPermission(userId, 'correspondence', 'manage')
  const canSeeConf = await hasPermission(userId, 'correspondence', 'read_confidential')
  const canSeeBcc = await canSeeBcc(userId)
  const visible = (deptVisible || assigned || canManage) && (!confidential || canManage || canSeeConf)
  if (!visible) {
    const error = new Error(confidential ? 'Confidential correspondence not accessible' : 'Correspondence record not visible')
    error.status = 403
    throw error
  }
  return { ...record, bcc_emails: canSeeBcc ? record.bcc_emails : [] }
}

export async function registerIncoming({ userId, senderOrganization, senderContact, subject, description, priority, classification, scanned }) {
  const snap = await getUserSnapshot(userId)
  if (!await hasPermission(userId, 'correspondence', 'register')) throw new Error('Incoming registration not permitted')
  const destination = await intakeDestination()
  const referenceNo = await nextReference('correspondence', 'COR', 4)
  const [res] = await query(
    `INSERT INTO correspondence_records
       (reference_no, direction, status, priority, classification, sender_organization, sender_contact, subject, description,
        recipient_organization, recipient_email, destination_department_id, scanned_filename, scanned_storage_key, received_at)
     VALUES (?, 'incoming', 'assigned', ?, ?, ?, ?, ?, ?, '', '', ?, ?, ?, ?)`,
    [referenceNo, priority || 'normal', classification || 'public', String(senderOrganization || ''), String(senderContact || ''),
      String(subject || ''), String(description || ''), destination ? destination.id : null,
      scanned?.filename || '', scanned?.storageKey || '', utcNow()],
  )
  await logAudit(userId, 'correspondence_registered', 'correspondence_records', String(res.insertId), { after: { reference_no: referenceNo } })
  await notify([], { type: 'correspondence_registered', entity: 'correspondence_records', entityId: String(res.insertId), title: `Registered: ${referenceNo}`, body: String(subject || '').slice(0, 120), link: `/correspondence/${res.insertId}` })
  return { id: res.insertId, reference_no: referenceNo, destination_department_id: destination?.id ?? null }
}

export async function assignIncoming({ userId, recordId, destinationDepartmentId, assignedToUserId }) {
  const snap = await getUserSnapshot(userId)
  const record = await queryOne('SELECT * FROM correspondence_records WHERE id = ? AND direction = ?', [recordId, 'incoming'])
  if (!record) throw new Error('Incoming correspondence not found')
  if (!await hasPermission(userId, 'correspondence', 'manage') && Number(record.destination_department_id) !== Number(snap.department_id)) {
    throw new Error('Only the routed department can assign')
  }
  const [rows] = await query('UPDATE correspondence_records SET destination_department_id = ?, assigned_to_user_id = ?, status = \'assigned\', assigned_at = ? WHERE id = ?', [
    destinationDepartmentId || null, assignedToUserId || null, utcNow(), recordId,
  ])
  void rows
  await logAudit(userId, 'correspondence_assigned', 'correspondence_records', String(recordId), { after: { destination_department_id: destinationDepartmentId ?? null, assigned_to_user_id: assignedToUserId ?? null } })
  await notify(assignedToUserId ? [assignedToUserId] : [], { type: 'correspondence_assigned', entity: 'correspondence_records', entityId: String(recordId), title: `Assigned: ${record.reference_no}`, body: String(record.subject || '').slice(0, 120), link: `/correspondence/${recordId}` })
  return await getRecord(userId, recordId)
}

export async function acknowledge({ userId, recordId, type }) {
  const record = await queryOne('SELECT id, direction, reference_no FROM correspondence_records WHERE id = ?', [recordId])
  if (!record) throw new Error('Correspondence not found')
  if (type === 'received' || type === 'assigned') {
    const col = type === 'received' ? 'received_at' : 'assigned_at'
    await query(`UPDATE correspondence_records SET ${col} = ? WHERE id = ?`, [utcNow(), recordId])
    await logAudit(userId, `correspondence_${type}`, 'correspondence_records', String(recordId), {})
  }
  return await getRecord(userId, recordId)
}

export async function createOutgoing({ userId, recipientOrganization, recipientEmail, subject, description, priority, classification, ccEmails = [], bccEmails = [], scanned }) {
  const snap = await getUserSnapshot(userId)
  if (!await hasPermission(userId, 'correspondence', 'create')) throw new Error('Outgoing creation not permitted')
  const referenceNo = await nextReference('correspondence', 'COR', 4)
  const [res] = await query(
    `INSERT INTO correspondence_records
       (reference_no, direction, status, priority, classification, sender_organization, sender_contact, subject, description,
        recipient_organization, recipient_email, cc_emails, bcc_emails, destination_department_id, scanned_filename, scanned_storage_key)
     VALUES (?, 'outgoing', 'registered', ?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [referenceNo, priority || 'normal', classification || 'public', String(snap.name || ''), String(subject || ''), String(description || ''),
      String(recipientOrganization || ''), String(recipientEmail || ''),
      JSON.stringify(ccEmails.map((e) => String(e || '').trim()).filter(Boolean)), JSON.stringify(bccEmails.map((e) => String(e || '').trim()).filter(Boolean)),
      snap.department_id, scanned?.filename || '', scanned?.storageKey || ''],
  )
  await logAudit(userId, 'correspondence_created', 'correspondence_records', String(res.insertId), { after: { reference_no: referenceNo } })
  return await getRecord(userId, res.insertId)
}

export async function dispatch({ userId, recordId }) {
  const record = await queryOne('SELECT id, direction, reference_no FROM correspondence_records WHERE id = ?', [recordId])
  if (!record) throw new Error('Correspondence not found')
  if (record.direction !== 'outgoing') throw new Error('Only outgoing correspondence can be dispatched')
  await query('UPDATE correspondence_records SET status = ?, dispatched_at = ? WHERE id = ?', ['dispatched', utcNow(), recordId])
  await logAudit(userId, 'correspondence_dispatched', 'correspondence_records', String(recordId), { after: { reference_no: record.reference_no } })
  return await getRecord(userId, recordId)
}

export async function searchCorrespondence(userId, q) {
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  const depts = [...scope].filter((v) => typeof v === 'number')
  const canManage = await hasPermission(userId, 'correspondence', 'manage')
  const canSeeBcc = await canSeeBcc(userId)
  const [rows] = await query(
    `SELECT c.* FROM correspondence_records c
     WHERE c.reference_no LIKE ? OR c.subject LIKE ? OR c.sender_organization LIKE ? OR c.recipient_organization LIKE ?
     ORDER BY c.created_at DESC LIMIT 50`,
    [`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`],
  )
  const out = []
  for (const row of rows) {
    const confidential = row.classification === 'confidential'
    const canSeeConf = await hasPermission(userId, 'correspondence', 'read_confidential')
    if (confidential && !canManage && !canSeeConf) continue
    const ok = row.direction === 'outgoing'
      ? (scope.has('*') || depts.includes(Number(row.destination_department_id)) || canManage)
      : (scope.has('*') || depts.includes(Number(row.destination_department_id)) || Number(row.assigned_to_user_id) === userId || canManage)
    if (ok) out.push({ ...row, bcc_emails: canSeeBcc ? row.bcc_emails : [] })
  }
  return out
}
