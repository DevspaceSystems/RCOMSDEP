/**
 * RCOMSDEP IT helpdesk — Module 11
 * All employees can submit issues; IT staff can assign/update/resolve.
 * Internal IT notes never reach the requester.
 */
import { query, queryOne, tx } from '../db.mjs'
import { utcNow, nextReference } from '../util.mjs'
import { getUserSnapshot, getDepartmentScope, hasPermission } from '../authz.mjs'
import { logAudit } from '../audit.mjs'
import { notify } from '../notify.mjs'

export async function listTickets({ userId, role }) {
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  const depts = [...scope].filter((v) => typeof v === 'number')
  const conds = []
  const params = []
  if (role === 'employee') {
    conds.push('(requester_id = ? OR assignee_user_id = ?)')
    params.push(userId, userId)
  } else if (role === 'it') {
    if (depts.length) {
      conds.push(`assignee_user_id IN (SELECT id FROM users WHERE employment_status = 'active' AND department_id IN (${depts.map(() => '?').join(',')}))`)
      params.push(...depts)
    } else if (!scope.has('*')) {
      conds.push('0 = 1')
    }
  }
  conds.push('(status != \'closed\' OR 1 = 1)')
  const [rows] = await query(`SELECT * FROM helpdesk_tickets WHERE ${conds.join(' AND ')} ORDER BY created_at DESC, id DESC LIMIT 100`, params)
  return rows
}

export async function getTicket(userId, ticketId) {
  const snap = await getUserSnapshot(userId)
  const ticket = await queryOne('SELECT * FROM helpdesk_tickets WHERE id = ?', [ticketId])
  if (!ticket) throw new Error('Helpdesk ticket not found')
  const isRequester = Number(ticket.requester_id) === Number(userId)
  const isAssignee = ticket.assignee_user_id && Number(ticket.assignee_user_id) === Number(userId)
  const visible = isRequester || isAssignee || await hasPermission(userId, 'helpdesk', 'view_queue')
  if (!visible) {
    const error = new Error('Helpdesk ticket not visible')
    error.status = 403
    throw error
  }
  // Internal IT notes are hidden from the requester.
  const canSeeNotes = isAssignee || (await hasPermission(userId, 'helpdesk', 'view_queue'))
  const visibleTicket = { ...ticket, internal_notes: canSeeNotes ? ticket.internal_notes : '' }
  void snap
  return visibleTicket
}

export async function createTicket({ userId, category, subject, description, impact, urgency }) {
  const snap = await getUserSnapshot(userId)
  if (!await hasPermission(userId, 'helpdesk', 'create')) throw new Error('Ticket creation not permitted')
  const ticketNo = await nextReference('helpdesk_ticket', 'ITK', 4)
  const [res] = await query(
    `INSERT INTO helpdesk_tickets
       (ticket_no, requester_id, category, subject, description, impact, urgency, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'new')`,
    [ticketNo, userId, String(category || ''), String(subject || ''), String(description || ''), String(impact || ''), String(urgency || '')],
  )
  await logAudit(userId, 'helpdesk_ticket_created', 'helpdesk_ticket', String(res.insertId), { after: { ticket_no: ticketNo } })
  return { id: res.insertId, ticket_no: ticketNo }
}

export async function assignTicket(userUserId, ticketId, assigneeId) {
  const snap = await getUserSnapshot(userUserId)
  const ticket = await queryOne('SELECT * FROM helpdesk_tickets WHERE id = ?', [ticketId])
  if (!ticket) throw new Error('Helpdesk ticket not found')
  if (!await hasPermission(userUserId, 'helpdesk', 'assign')) throw new Error('Assign not permitted')
  if (!assigneeId) throw new Error('Assignee is required')
  await tx(async (conn) => {
    await conn.query('UPDATE helpdesk_tickets SET assignee_user_id = ?, status = ?, assigned_at = ? WHERE id = ?', [Number(assigneeId), 'assigned', utcNow(), ticketId])
  })
  await logAudit(userUserId, 'helpdesk_ticket_assigned', 'helpdesk_ticket', String(ticketId), { after: { assignee_user_id: assigneeId } })
  await notify([Number(assigneeId)], { type: 'helpdesk_assigned', entity: 'helpdesk_ticket', entityId: String(ticketId), title: `Assigned: ${ticket.ticket_no}`, body: String(ticket.subject || '').slice(0, 120), link: `/helpdesk/tickets/${ticketId}` })
  void snap
  return await getTicket(userUserId, ticketId)
}

export async function updateTicket(userId, ticketId, { status, notes, resolution, reopen }) {
  const ticket = await queryOne('SELECT * FROM helpdesk_tickets WHERE id = ?', [ticketId])
  if (!ticket) throw new Error('Helpdesk ticket not found')
  const snap = await getUserSnapshot(userId)
  const isRequester = Number(ticket.requester_id) === Number(userId)
  const hasUpdatePerm = await hasPermission(userId, 'helpdesk', 'update')
  if (!isRequester && !hasUpdatePerm) throw new Error('Update not permitted')

  const validStatuses = ['assigned', 'in_progress', 'waiting_for_user', 'resolved', 'closed', 'reopened']
  const newStatus = status || (reopen && ticket.status === 'closed' ? 'reopened' : ticket.status)
  if (newStatus !== ticket.status && !validStatuses.includes(newStatus)) {
    throw new Error(`Invalid status: ${newStatus}`)
  }
  const updates = []
  const params = []
  if (newStatus !== ticket.status) { updates.push('status = ?'); params.push(newStatus) }
  if (notes !== undefined) { updates.push('internal_notes = ?'); params.push(notes ?? '') }
  if (resolution !== undefined) { updates.push('resolution = ?'); params.push(resolution ?? '') }
  if (updates.length) {
    params.push(ticketId)
    await query(`UPDATE helpdesk_tickets SET ${updates.join(', ')} WHERE id = ?`, params)
  }
  await logAudit(userId, 'helpdesk_ticket_updated', 'helpdesk_ticket', String(ticketId), { after: { status: newStatus } })
  if (newStatus !== ticket.status) {
    await notify([ticket.requester_id], { type: 'helpdesk_status_change', entity: 'helpdesk_ticket', entityId: String(ticketId), title: `Ticket updated: ${ticket.ticket_no}`, body: `Status → ${newStatus}`, link: `/helpdesk/tickets/${ticketId}` })
  }
  void snap
  return await getTicket(userId, ticketId)
}
