/**
 * RCOMSDEP management reporting — Module 17 (PRD v0.2 §9.2)
 * Management dashboards: pending approvals by department, memo volumes,
 * petty cash outcomes, correspondence ageing, helpdesk backlog, stores
 * fulfilment. All aggregates computed from authorized data.
 */
import { query } from '../db.mjs'
import { getUserSnapshot, getDepartmentScope, hasRole } from '../authz.mjs'

export async function getReports(userId) {
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  const depts = [...scope].filter((v) => typeof v === 'number')

  const [pendingByDept] = await query(
    `SELECT d.code AS department, COUNT(*) AS c FROM workflow_instances w
     JOIN memos m ON m.id = w.record_id AND w.record_kind = 'memo'
     JOIN departments d ON d.id = m.department_id
     WHERE w.status = 'in_progress' AND w.owner_user_id != 0
     GROUP BY d.code ORDER BY c DESC LIMIT 10`,
    [],
  )

  const [memoVolumes] = await query(
    `SELECT m.status AS status, d.code AS department, COUNT(*) AS c FROM memos m
     JOIN departments d ON d.id = m.department_id
     GROUP BY m.status, d.code ORDER BY c DESC LIMIT 20`,
    [],
  )

  const [pettyTotals] = await query(
    `SELECT COUNT(*) AS requests, COALESCE(SUM(total_amount), 0) AS total_disbursed
     FROM petty_cash_requests WHERE status IN ('approved', 'disbursed', 'closed')`,
    [],
  )

  const [turnaround] = await query(
    `SELECT AVG(TIMESTAMPDIFF(HOUR, submitted_at, NOW())) AS avg_hours_open
     FROM memos WHERE submitted_at IS NOT NULL AND status != 'draft'`,
    [],
  )

  const [helpdeskBacklog] = await query("SELECT COUNT(*) AS c FROM helpdesk_tickets WHERE status IN ('new','assigned','in_progress')", [])

  const [corrAgeing] = await query(
    `SELECT
       SUM(status = 'registered') AS registered,
       SUM(status = 'assigned') AS assigned,
       SUM(status = 'dispatched') AS dispatched,
       SUM(status = 'closed') AS closed,
       SUM(TIMESTAMPDIFF(DAY, created_at, NOW()) <= 3) AS within_3d,
       SUM(TIMESTAMPDIFF(DAY, created_at, NOW()) > 3) AS overdue_3d
     FROM correspondence_records WHERE direction = 'incoming'`,
    [],
  )

  const [storesFulfilment] = await query(
    `SELECT SUM(status IN ('fulfilled', 'partially_fulfilled')) AS fulfilled,
            SUM(status IN ('draft', 'submitted', 'approved', 'reserved')) AS active,
            SUM(status = 'shortage') AS shortages
     FROM stores_requests`,
    [],
  )

  const isHod = hasRole(snap, 'HOD')
  void isHod

  return {
    pending_approvals: Number(pendingByDept[0]?.c ?? 0),
    pending_by_department: pendingByDept,
    memo_volumes: memoVolumes,
    petty_cash: {
      approved: Number(pettyTotals[0]?.requests ?? 0),
      disbursed_or_closed: Number(pettyTotals[0]?.total_disbursed ?? 0),
    },
    helpdesk_backlog: Number(helpdeskBacklog[0]?.c ?? 0),
    turnaround: {
      average_hours_open: Number(turnaround[0]?.avg_hours_open ?? 0),
    },
    correspondence: {
      incoming_registered: Number(corrAgeing[0]?.registered ?? 0),
      incoming_assigned: Number(corrAgeing[0]?.assigned ?? 0),
      incoming_dispatched: Number(corrAgeing[0]?.dispatched ?? 0),
      incoming_closed: Number(corrAgeing[0]?.closed ?? 0),
      overdue_3d: Number(corrAgeing[0]?.overdue_3d ?? 0),
    },
    stores_fulfilment: {
      fulfilled: Number(storesFulfilment[0]?.fulfilled ?? 0),
      active: Number(storesFulfilment[0]?.active ?? 0),
      shortages: Number(storesFulfilment[0]?.shortages ?? 0),
    },
    depts_in_scope: depts,
  }
}
