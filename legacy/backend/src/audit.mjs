/**
 * RCOMSDEP audit log — append-only events (PRD v0.2 §4, NFR §8).
 * Ordinary users and business admins cannot edit or delete audit events
 * (there is no update/delete code path here at all).
 */
import { query, queryOne } from './db.mjs'
import { utcNow } from './util.mjs'

const context = { ip: null, userAgent: '' }

export function setAuditContext(ip, userAgent) {
  context.ip = ip ? String(ip).slice(0, 50) : null
  context.userAgent = String(userAgent || '').slice(0, 255)
}

export async function logAudit(actorUserId, action, entity, entityId, options = {}) {
  const actor = actorUserId
    ? await queryOne('SELECT first_name, last_name FROM users WHERE id = ?', [actorUserId])
    : null
  return query(
    `INSERT INTO audit_events
      (actor_user_id, actor_name, action, entity, entity_id, before_json, after_json, correlation_id, ip_address, user_agent, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      actorUserId ? Number(actorUserId) : null,
      actor ? `${actor.first_name} ${actor.last_name}` : '',
      action,
      entity,
      String(entityId),
      options.before === undefined ? null : JSON.stringify(options.before),
      options.after === undefined ? null : JSON.stringify(options.after),
      options.correlationId || null,
      context.ip,
      context.userAgent,
      utcNow(),
    ],
  )
}

export async function auditCount(entity, entityId) {
  const row = await queryOne('SELECT COUNT(*) AS c FROM audit_events WHERE entity = ? AND entity_id = ?', [entity, String(entityId)])
  return Number(row?.c ?? 0)
}

export async function listAuditEvents({ actorUserId, entity, action, limit = 100, offset = 0 } = {}) {
  let sql = 'SELECT * FROM audit_events'
  const conds = []
  const params = []
  if (actorUserId) {
    conds.push('actor_user_id = ?')
    params.push(actorUserId)
  }
  if (entity) {
    conds.push('entity = ?')
    params.push(entity)
  }
  if (action) {
    conds.push('action = ?')
    params.push(action)
  }
  if (conds.length) sql += ' WHERE ' + conds.join(' AND ')
  sql += ' ORDER BY id DESC LIMIT ? OFFSET ?'
  return query(sql, [...params, Number(limit), Number(offset)])
}
