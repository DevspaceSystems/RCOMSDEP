import { createPool } from 'mysql2/promise'
import { CONFIG } from './config.mjs'

export const pool = createPool({
  host: CONFIG.db.host,
  port: CONFIG.db.port,
  user: CONFIG.db.user,
  password: CONFIG.db.password,
  database: CONFIG.db.database,
  multipleStatements: false,
  connectionLimit: 20,
  queueLimit: 0,
  waitForConnections: true,
})

export async function query(sql, params) {
  const conn = await pool.getConnection()
  try {
    const [rows] = await conn.query(sql, params)
    // Normalized convention: query() returns [result] where result is the
    // rows array for SELECT statements or the ResultSetHeader for DML/DDL.
    // Callers: const [rows] = await query('SELECT ...')  -> rows is the array.
    return [rows]
  } finally {
    conn.release()
  }
}

export async function queryOne(sql, params) {
  const [rows] = await query(sql, params)
  return rows && rows[0] ? rows[0] : null
}

export async function tx(fn) {
  const conn = await pool.getConnection()
  try {
    await conn.beginTransaction()
    const result = await fn(conn)
    await conn.commit()
    return result
  } catch (err) {
    try {
      await conn.rollback()
    } catch {}
    throw err
  } finally {
    conn.release()
  }
}

export async function close() {
  await pool.end()
}
