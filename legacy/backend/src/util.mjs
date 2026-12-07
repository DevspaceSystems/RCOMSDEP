/**
 * RCOMSDEP backend utilities: ids, money (decimal-safe), dates, reference sequences.
 */
import { randomBytes } from 'node:crypto'
import { pool, query, queryOne, tx } from './db.mjs'

// ---------------------------------------------------------------------------
// Identifiers
// ---------------------------------------------------------------------------

export function randomToken(bytes = 24) {
  return randomBytes(bytes).toString('base64url')
}

export function shortToken(bytes = 8) {
  return randomBytes(bytes).toString('hex')
}

// ---------------------------------------------------------------------------
// Money — fixed-precision decimals, never floating point
// ---------------------------------------------------------------------------

/** Parse a client-supplied amount into a number of cents (integer). */
export function toCents(value) {
  if (value === null || value === undefined || value === '') return 0
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Invalid amount')
    return Math.round(value * 100)
  }
  const s = String(value).trim().replace(/,/g, '')
  if (!/^-?\d+(\.\d{1,2})?$/.test(s)) throw new Error(`Invalid amount: ${value}`)
  const neg = s.startsWith('-')
  const [whole, frac = ''] = s.replace(/^-/, '').split('.')
  const fracPadded = (frac + '00').slice(0, 2)
  const cents = Number(whole || '0') * 100 + Number(fracPadded || '0')
  return neg ? -cents : cents
}

export function centsToString(cents) {
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(Math.round(cents))
  const whole = Math.floor(abs / 100)
  const frac = abs % 100
  return `${sign}${whole}.${String(frac).padStart(2, '0')}`
}

export function centsToNumber(cents) {
  return Number(centsToString(cents))
}

/** Parse client money to SQL string for DECIMAL(12,2) columns. */
export function moneySql(value) {
  return centsToString(toCents(value))
}

export function formatMoney(cents) {
  return centsToString(cents)
}

export async function sumLineItems(requestId) {
  const row = await queryOne('SELECT COALESCE(SUM(line_total), 0) AS total FROM petty_cash_line_items WHERE request_id = ?', [requestId])
  const total = row ? Number(row.total ?? 0) : 0
  return Math.round(total * 100)
}

// ---------------------------------------------------------------------------
// Dates & times (UTC, 'YYYY-MM-DD HH:MM:SS' for DATETIME columns)
// ---------------------------------------------------------------------------

export function utcNow() {
  return new Date().toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, '')
}

export function utcToday() {
  return new Date().toISOString().slice(0, 10)
}

export function addDays(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export function daysBetween(from, to) {
  const a = Date.parse(`${from}T00:00:00Z`)
  const b = Date.parse(`${to}T00:00:00Z`)
  return Math.round((b - a) / 86400000)
}

export function inDateRange(today, from, to) {
  if (from && today < from) return false
  if (to && today > to) return false
  return true
}

export function dateOrNull(value) {
  if (!value || value === '') return null
  const s = String(value).slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null
}

// ---------------------------------------------------------------------------
// Reference sequences (unique reference numbers)
// ---------------------------------------------------------------------------

export async function nextReference(type, prefix, zeroPad = 4) {
  return tx(async (conn) => {
    const [rows] = await conn.query('SELECT last_value FROM reference_sequences WHERE type = ? FOR UPDATE', [type])
    let current = 0
    if (rows.length === 0) {
      await conn.query(
        'INSERT INTO reference_sequences (type, prefix, last_value, zero_pad) VALUES (?, ?, 0, ?)',
        [type, prefix, zeroPad],
      )
    } else {
      current = Number(rows[0].last_value)
    }
    const next = current + 1
    await conn.query('UPDATE reference_sequences SET last_value = ?, updated_at = ? WHERE type = ?', [next, utcNow(), type])
    const year = new Date().getUTCFullYear()
    return `${prefix}-${year}-${String(next).padStart(zeroPad, '0')}`
  })
}

// ---------------------------------------------------------------------------
// Errors & parsing
// ---------------------------------------------------------------------------

export class ApiError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

export function parseJsonArray(value) {
  if (Array.isArray(value)) return value
  if (typeof value === 'string' && value) {
    try {
      const parsed = JSON.parse(value)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }
  return []
}

export function parseJsonObject(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value
  if (typeof value === 'string' && value) {
    try {
      const parsed = JSON.parse(value)
      return parsed && typeof parsed === 'object' ? parsed : {}
    } catch {
      return {}
    }
  }
  return {}
}

export { pool, query, queryOne, tx }
