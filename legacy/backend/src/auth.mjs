/**
 * RCOMSDEP authentication — local session auth (Entra ID adapter disabled until configured).
 */
import { createHash, scryptSync, randomBytes, timingSafeEqual } from 'node:crypto'
import { query, queryOne } from './db.mjs'
import { CONFIG } from './config.mjs'
import { utcNow, shortToken } from './util.mjs'

export function hashPassword(password) {
  const salt = randomBytes(16)
  const hash = scryptSync(Buffer.from(String(password), 'utf8'), salt, 64, { N: 16384, r: 8, p: 1 })
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`
}

export function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$')
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false
  try {
    const hash = scryptSync(Buffer.from(String(password), 'utf8'), Buffer.from(parts[1], 'base64'), 64, {
      N: 16384,
      r: 8,
      p: 1,
    })
    const a = Buffer.from(hash.toString('base64'), 'utf8')
    const b = Buffer.from(parts[2], 'utf8')
    if (a.length !== b.length) return false
    return timingSafeEqual(a, b)
  } catch {
    return false
  }
}

export async function findUserByEmail(email) {
  return queryOne('SELECT * FROM users WHERE LOWER(work_email) = LOWER(?)', [String(email).trim()])
}

export async function createSession(userId, req) {
  const token = shortToken(32)
  const tokenHash = hashToken(token)
  const now = utcNow()
  const expires = new Date(Date.now() + CONFIG.session.days * 86400000).toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, '')
  const device = String(req?.header?.('user-agent') || '').slice(0, 120)
  const ip = String(req?.connection?.remoteAddress || req?.socket?.remoteAddress || '').slice(0, 50)
  await query(
    `INSERT INTO sessions (user_id, token_hash, device_name, ip_address, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [userId, tokenHash, device || null, ip || null, now, expires],
  )
  return token
}

function hashToken(token) {
  // Stored as hex digest of the token (indexable, compared with equality).
  return createHash('sha256').update(token).digest('hex')
}

export async function findSessionUser(token) {
  if (!token) return null
  const session = await queryOne('SELECT * FROM sessions WHERE token_hash = ? AND expires_at > ?', [hashToken(token), utcNow()])
  if (!session) return null
  const user = await queryOne('SELECT * FROM users WHERE id = ? AND employment_status = ?', [session.user_id, 'active'])
  if (!user) return null
  await query('UPDATE sessions SET last_used_at = ? WHERE id = ?', [utcNow(), session.id])
  return user
}

export async function destroySession(token) {
  if (!token) return
  await query('DELETE FROM sessions WHERE token_hash = ?', [hashToken(token)])
}

const failedLoginAttempts = new Map() // email -> { count, lockedUntil }

export async function recordFailedLogin(email) {
  const key = String(email).toLowerCase()
  const state = failedLoginAttempts.get(key) || { count: 0, lockedUntil: null }
  state.count += 1
  if (state.count >= CONFIG.session.failedLoginLockoutAfter) {
    state.lockedUntil = new Date(Date.now() + CONFIG.session.lockoutMinutes * 60000).toISOString()
  }
  failedLoginAttempts.set(key, state)
}

export async function clearFailedLogin(email) {
  const key = String(email).toLowerCase()
  failedLoginAttempts.delete(key)
}

export async function isLoginLocked(email) {
  const state = failedLoginAttempts.get(String(email).toLowerCase())
  if (!state) return false
  if (state.lockedUntil && Date.parse(state.lockedUntil) > Date.now()) return true
  return false
}

export { randomToken } from './util.mjs'
