#!/usr/bin/env node
/**
 * RCOMSDEP — applies pending migrations (MariaDB/MySQL).
 * Usage: node db/migrate.mjs
 * Rollback guidance: run `node db/reset.mjs` to drop and re-apply (dev), or
 * back up the schema with MariaDB tools and restore from a dump.
 */
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { createConnection } from 'mysql2/promise'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const migrationsDir = path.join(here, 'migrations')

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
  multipleStatements: true,
})

await conn.query(
  `CREATE TABLE IF NOT EXISTS migration_history (
    id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
    migration_name VARCHAR(255) NOT NULL,
    applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_migration_name (migration_name)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`,
)

const [appliedRows] = await conn.query('SELECT migration_name FROM migration_history')
const applied = new Set(appliedRows.map((row) => row.migration_name))

const files = readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()
const fresh = files.filter((f) => !applied.has(f))

for (const file of fresh) {
  const sql = readFileSync(path.join(migrationsDir, file), 'utf8')
  await conn.query(sql)
  await conn.query('INSERT INTO migration_history (migration_name) VALUES (?)', [file])
  console.log(`applied ${file}`)
}
console.log(`migrate done: ${files.length} migration file(s); ${fresh.length} applied, ${files.length - fresh.length} already applied`)
await conn.end()
