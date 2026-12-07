#!/usr/bin/env node
/**
 * RCOMSDEP dev helper — drops all application tables and re-applies migrations.
 * WARNING: destructive. Usage: node db/reset.mjs
 */
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { createConnection } from 'mysql2/promise'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))

function env(name, fallback) {
  const value = process.env[name]
  return value === undefined || value === '' ? fallback : value
}

const conn = await createConnection({
  host: env('DB_HOST', '127.0.0.1'),
  port: Number(env('DB_PORT', 3306)),
  user: env('DB_USER', 'root'),
  password: env('DB_PASS', ''),
  database: env('DB_NAME', 'rcomsdep'),
})

const [tables] = await conn.query(
  `SELECT table_name AS name FROM information_schema.tables
   WHERE table_schema = DATABASE()`,
)
const names = tables.map((t) => t.name)
if (names.length > 0) {
  await conn.query(`DROP TABLE ${names.map((n) => conn.escapeId(n)).join(', ')}`)
}
console.log(`dropped ${names.length} tables`)
await conn.end()

const { execFileSync } = await import('node:child_process')
execFileSync(process.execPath, [path.join(here, 'migrate.mjs')], { stdio: 'inherit' })
console.log('reset complete (schema re-applied; run db/seed.mjs for sample data)')
