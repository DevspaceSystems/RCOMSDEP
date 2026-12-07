/**
 * RCOMSDEP notifications — in-app notification centre (PRD v0.2 §9.1).
 * Optional email adapter — disabled by default (MAIL_ENABLED must be 'true').
 */
import { query, queryOne } from './db.mjs'
import { utcNow } from './util.mjs'
import { sendMail } from './mail.mjs'

export async function notify(recipients, { type, entity, entityId, title, body, link } = {}) {
  const unique = [...new Set(recipients.filter((id) => id && id !== 0))]
  if (!unique.length) return 0
  const rows = unique.map((recipient_user_id) => [
    recipient_user_id,
    type,
    entity,
    String(entityId),
    String(title).slice(0, 200),
    body ? String(body).slice(0, 400) : null,
    link ? String(link).slice(0, 300) : null,
  ])
  for (const row of rows) {
    await query('INSERT INTO notifications (recipient_user_id, type, entity, entity_id, title, body, link) VALUES (?, ?, ?, ?, ?, ?, ?)', row)
  }
  // Best-effort email delivery; the in-app notification is the source of truth.
  for (const row of rows) {
    try {
      await sendMail(row[0], type, row[4], body || '')
    } catch {}
  }
  return rows.length
}

export async function unreadCount(userId) {
  const row = await queryOne('SELECT COUNT(*) AS c FROM notifications WHERE recipient_user_id = ? AND read_at IS NULL', [userId])
  return Number(row?.c ?? 0)
}

export async function listNotifications(userId, { limit = 50, offset = 0 } = {}) {
  return query(
    `SELECT * FROM notifications WHERE recipient_user_id = ? ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
    [userId, Number(limit), Number(offset)],
  )
}

export async function markRead(userId, notificationIds) {
  if (!notificationIds || notificationIds.length === 0) return 0
  const placeholders = notificationIds.map(() => '?').join(',')
  const [rows] = await queryOne(
    `SELECT COUNT(*) AS c FROM notifications WHERE recipient_user_id = ? AND id IN (${placeholders}) AND read_at IS NULL`,
    [userId, ...notificationIds.map((id) => Number(id))],
  )
  await query(
    `UPDATE notifications SET read_at = ? WHERE recipient_user_id = ? AND id IN (${placeholders}) AND read_at IS NULL`,
    [utcNow(), userId, ...notificationIds.map((id) => Number(id))],
  )
  return Number(rows?.c ?? 0)
}

export async function markAllRead(userId) {
  const row = await queryOne('SELECT COUNT(*) AS c FROM notifications WHERE recipient_user_id = ? AND read_at IS NULL', [userId])
  await query('UPDATE notifications SET read_at = ? WHERE recipient_user_id = ? AND read_at IS NULL', [utcNow(), userId])
  return Number(row?.c ?? 0)
}
