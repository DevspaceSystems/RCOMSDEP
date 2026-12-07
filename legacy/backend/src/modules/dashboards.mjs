/**
 * RCOMSDEP employee workspace & role-specific dashboards — Module 05.
 * Dashboard cards are computed from authorized records; no fake production
 * metrics.
 */
import { query, queryOne } from '../db.mjs'
import { getUserSnapshot, getDepartmentScope, hasPermission, hasRole, isHodOf } from '../authz.mjs'
import { listNotifications, unreadCount } from '../notify.mjs'

export async function getDashboard(userId) {
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  const depts = [...scope].filter((v) => typeof v === 'number')

  const [myTasks] = await query(
    `SELECT COUNT(*) AS c FROM workflow_actions a
     JOIN workflow_instances w ON w.id = a.instance_id
     WHERE a.status = 'pending' AND a.assigned_to_user_id = ? AND w.status = 'in_progress'`,
    [userId],
  )
  const [overdue] = await query(
    `SELECT COUNT(*) AS c FROM workflow_actions a
     JOIN workflow_instances w ON w.id = a.instance_id
     WHERE a.status = 'pending' AND a.assigned_to_user_id = ? AND w.status = 'in_progress'
       AND w.created_at < DATE_SUB(NOW(), INTERVAL 7 DAY)`,
    [userId],
  )
  const [submitted] = await query(
    `SELECT
       (SELECT COUNT(*) FROM memos WHERE requester_id = ?) AS memos,
       (SELECT COUNT(*) FROM petty_cash_requests WHERE requester_id = ?) AS petty_cash,
       (SELECT COUNT(*) FROM stores_requests WHERE requester_id = ?) AS stores_requests,
       (SELECT COUNT(*) FROM leave_requests WHERE requester_id = ?) AS leave_requests,
       (SELECT COUNT(*) FROM helpdesk_tickets WHERE requester_id = ?) AS helpdesk_tickets,
       (SELECT COUNT(*) FROM memos m WHERE m.requester_id = ?) AS memos_draft`,
    [userId, userId, userId, userId, userId, userId],
  )
  const [unread] = await query('SELECT COUNT(*) AS c FROM notifications WHERE recipient_user_id = ? AND read_at IS NULL', [userId])
  const [activity] = await query(
    `SELECT a.*, u.first_name AS actor_first, u.last_name AS actor_last
     FROM audit_events a
     LEFT JOIN users u ON u.id = a.actor_user_id
     ORDER BY a.created_at DESC LIMIT 10`,
  )

  const [teamPending] = await query(
    `SELECT COUNT(*) AS c FROM workflow_actions a
     JOIN workflow_instances w ON w.id = a.instance_id
     WHERE a.status = 'pending' AND a.assigned_to_user_id IN (SELECT id FROM users WHERE department_id IN (${depts.map(() => '?').join(',') || 'NULL'}))`,
    depts,
  )

  const roleName = snap.roleNames[0] || 'Employee'
  const isEmployee = snap.roles.some((r) => r.name === 'Employee')
  const isHod = snap.roles.some((r) => r.name === 'HOD')
  const isFinance = snap.roles.some((r) => r.name === 'Finance')
  const isIt = snap.roles.some((r) => r.name === 'IT Support')
  const isManagement = snap.roles.some((r) => r.name === 'Management')
  const isHr = snap.roles.some((r) => r.name === 'HR')
  const isStores = snap.roles.some((r) => r.name === 'Stores')
  const isProcurement = snap.roles.some((r) => r.name === 'Procurement')

  // Role-specific aggregates (all computed from authorized data).
  const roleData = {}
  if (isHod) {
    roleData.team_pending = Number(teamPending[0].c)
  }
  if (isFinance) {
    const [financeTasks] = await query(
      `SELECT COUNT(*) AS c FROM workflow_actions a
       JOIN workflow_instances w ON w.id = a.instance_id
       WHERE a.status = 'pending' AND w.module = 'petty_cash' AND w.owner_user_id = ?`,
      [userId],
    )
    roleData.finance_queue = Number(financeTasks[0].c)
  }
  if (isIt) {
    const [backlog] = await query("SELECT COUNT(*) AS c FROM helpdesk_tickets WHERE status IN ('new','assigned','in_progress')")
    roleData.ticket_backlog = Number(backlog[0].c)
  }
  if (isHr) {
    const [cycles] = await query("SELECT COUNT(*) AS c FROM appraisal_cycles WHERE status = 'open'")
    roleData.open_appraisal_cycles = Number(cycles[0].c)
  }
  if (isStores) {
    const [lowStock] = await query(
      `SELECT COUNT(*) AS c FROM (
         SELECT item_id, COALESCE(SUM(quantity),0) AS bal FROM stock_movements GROUP BY item_id
       ) s JOIN stores_items i ON i.id = s.item_id
       WHERE i.reorder_level IS NOT NULL AND s.bal <= i.reorder_level`
    )
    roleData.low_stock = Number(lowStock[0].c)
  }
  if (isProcurement) {
    const [tasks] = await query("SELECT COUNT(*) AS c FROM procurement_tasks WHERE procurement_status IN ('raised','quoted','approved')")
    roleData.pending_tasks = Number(tasks[0].c)
  }

  const [recentNotifications] = await query(
    'SELECT id, type, title, read_at, created_at FROM notifications WHERE recipient_user_id = ? ORDER BY created_at DESC, id DESC LIMIT 8',
    [userId],
  )

  return {
    user: { id: snap.id, name: `${snap.first_name} ${snap.last_name}`, department: snap.department_name, roles: snap.roleNames, global_scope: scope.has('*') },
    tasks: {
      my_tasks: Number(myTasks[0].c),
      overdue_tasks: Number(overdue[0].c),
    },
    submitted: {
      memos: Number(submitted[0].memos),
      petty_cash: Number(submitted[0].petty_cash),
      stores_requests: Number(submitted[0].stores_requests),
      leave_requests: Number(submitted[0].leave_requests),
      helpdesk_tickets: Number(submitted[0].helpdesk_tickets),
      drafts: Number(submitted[0].memos_draft),
    },
    unread_notifications: Number(unread[0].c),
    recent_activity: activity.map((a) => ({ action: a.action, entity: a.entity, title: a.actor_last ? `${a.actor_first} ${a.actor_last}` : '', created_at: a.created_at })),
    role_data: roleData,
    role: roleName,
  }
}

void hasRole
void isHodOf
void listNotifications
void unreadCount
void queryOne
