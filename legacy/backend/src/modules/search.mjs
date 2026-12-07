/**
 * RCOMSDEP global search — Module 17 (PRD v0.2 §9, §17)
 * Permission-filtered search across memos, petty cash, stores, correspondence,
 * helpdesk, leave, documents, Staff Hub posts, appraisals, and users.
 * Returns only records the user is authorized to discover.
 */
import { query } from '../db.mjs'
import { utcToday } from '../util.mjs'
import { getUserSnapshot, getDepartmentScope, hasPermission } from '../authz.mjs'
import * as documents from './documents.mjs'
import * as correspondence from './correspondence.mjs'

export async function search(userId, term, { limit = 20 } = {}) {
  if (!term || !String(term).trim()) return { results: [], counts: {} }
  const q = `%${String(term).trim()}%`
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  const depts = [...scope].filter((v) => typeof v === 'number')
  const canManage = await hasPermission(userId, 'correspondence', 'manage')
  const scopeCond = scope.has('*') ? '1 = 1' : depts.length ? `d.department_id IN (${depts.map(() => '?').join(',')})` : '0 = 1'
  const params = depts
  const results = []
  const counts = {}

  const [memos] = await query(`SELECT id, 'memo' AS type, memo_reference_no AS ref, subject, requester_id, department_id, created_at FROM memos WHERE subject LIKE ? OR body LIKE ?`, [q, q])
  for (const m of memos) {
    if (await visible(userId, scope, m.requester_id, m.department_id)) { results.push({ ...m, title: m.ref }); counts.memos = (counts.memos || 0) + 1 }
  }

  const [petc] = await query(`SELECT id, 'petty_cash' AS type, reference_no AS ref, title, requester_id, department_id, created_at FROM petty_cash_requests WHERE title LIKE ? OR purpose LIKE ? OR details LIKE ?`, [q, q, q])
  for (const p of petc) {
    if (await visible(userId, scope, p.requester_id, p.department_id)) { results.push({ ...p, title: p.ref }); counts.petty_cash = (counts.petty_cash || 0) + 1 }
  }

  const [stores] = await query(`SELECT r.id, 'stores' AS type, r.reference_no AS ref, r.purpose AS title, r.requester_id, r.department_id, r.created_at FROM stores_requests r WHERE r.reference_no LIKE ? OR r.purpose LIKE ?`, [q, q])
  for (const s of stores) {
    if (await visible(userId, scope, s.requester_id, s.department_id)) { results.push({ ...s, title: `${s.ref} — ${s.title}` }); counts.stores = (counts.stores || 0) + 1 }
  }

  const [tickets] = await query(`SELECT id, 'helpdesk' AS type, ticket_no AS ref, subject AS title, requester_id, assignee_user_id, created_at FROM helpdesk_tickets WHERE subject LIKE ? OR description LIKE ?`, [q, q])
  for (const t of tickets) {
    if (Number(t.requester_id) === Number(userId) || Number(t.assignee_user_id) === Number(userId) || canManage) {
      results.push({ ...t, title: t.ref }); counts.helpdesk = (counts.helpdesk || 0) + 1
    }
  }

  const [leaveReqs] = await query(`SELECT id, 'leave' AS type, reference_no AS ref, leave_type, reason, requester_id, department_id, created_at FROM leave_requests WHERE reference_no LIKE ? OR leave_type LIKE ? OR reason LIKE ?`, [q, q, q])
  for (const l of leaveReqs) {
    if (await visible(userId, scope, l.requester_id, l.department_id)) {
      const label = String(l.leave_type || '').replace(/([a-z])([A-Z])/g, '$1 $2')
      results.push({ ...l, title: `${l.ref} — ${label}` }); counts.leave = (counts.leave || 0) + 1
    }
  }

  const [corr] = await query(`SELECT c.id, 'correspondence' AS type, c.reference_no AS ref, c.subject AS title, c.destination_department_id AS department_id, c.created_at FROM correspondence_records c WHERE c.reference_no LIKE ? OR c.subject LIKE ? OR c.description LIKE ?`, [q, q, q])
  for (const c of corr) {
    const rec = await correspondence.getRecord(userId, c.id).catch(() => null)
    if (rec) { results.push({ ...c, title: `${c.ref} — ${c.title || ''}`.trim() }); counts.correspondence = (counts.correspondence || 0) + 1 }
  }

  const docSearch = await documents.listDocuments({ userId, search: String(term).trim(), limit })
  for (const d of docSearch.items) {
    results.push({ id: d.id, type: 'document', ref: d.title, title: d.title, created_at: d.created_at })
    counts.documents = (counts.documents || 0) + 1
  }

  const [posts] = await query(`SELECT id, 'staffhub' AS type, title, author_user_id, organization_wide, department_scope_id, created_at FROM posts WHERE title LIKE ? OR body LIKE ?`, [q, q])
  for (const p of posts) {
    const canSee = Number(p.author_user_id) === Number(userId)
      || Number(p.organization_wide) === 1
      || (p.department_scope_id && scope.has(Number(p.department_scope_id)))
      || scope.has('*')
    if (canSee) { results.push({ ...p }); counts.staffhub = (counts.staffhub || 0) + 1 }
  }

  // Users (directory) — only if permitted and in scope.
  if (await hasPermission(userId, 'admin', 'users_view')) {
    const [urows] = await query(`SELECT id, first_name, last_name, work_email, department_id FROM users WHERE first_name LIKE ? OR last_name LIKE ? OR work_email LIKE ?`, [q, q, q])
    for (const u of urows) {
      if (scope.has('*') || scope.has(Number(u.department_id))) { results.push({ id: u.id, type: 'user', title: `${u.first_name} ${u.last_name}`, subtitle: u.work_email }); counts.users = (counts.users || 0) + 1 }
    }
  }

  void scopeCond
  void params
  results.sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
  return { results: results.slice(0, limit), counts, term }
}

async function visible(userId, scope, requesterId, departmentId) {
  if (Number(requesterId) === Number(userId)) return true
  return scope.has('*') || (departmentId && scope.has(Number(departmentId)))
}
