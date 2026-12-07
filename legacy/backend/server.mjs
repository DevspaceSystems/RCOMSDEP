/**
 * RCOMSDEP API server (express + MySQL).
 * Usage: node server.mjs  (or: npm run dev:api)
 */
import express from 'express'
import fs from 'node:fs'
import { CONFIG } from './src/config.mjs'
import { close } from './src/db.mjs'
import { registerRoutes } from './src/routes.mjs'

const app = express()
app.set('trust proxy', true)
app.use(express.json({ limit: '5mb' }))
app.use(express.urlencoded({ extended: false }))

// CORS (same-origin via vite proxy; allowlist via CORS_ORIGIN if needed).
const corsOrigin = process.env.CORS_ORIGIN || '*'
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', corsOrigin)
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  if (req.method === 'OPTIONS') return res.sendStatus(204)
  next()
})

app.use((req, res, next) => {
  const token = parseCookie(req.headers.cookie, CONFIG.session.cookieName)
  if (token) findSessionUser(token).then((user) => { req.user = user; next() }).catch(next)
  else next()
})

registerRoutes(app)

function parseCookie(header, name) {
  if (!header) return null
  for (const part of header.split(';')) {
    const idx = part.indexOf('=')
    if (idx < 0) continue
    const key = part.slice(0, idx).trim()
    if (key === name) return part.slice(idx + 1).trim().replace(/^"|"$/g, '')
  }
  return null
}

app.use((err, req, res, next) => {
  const status = Number(err?.status) || 500
  const message = err?.message || 'Internal server error'
  res.status(status).json({ error: message })
})

const server = app.listen(CONFIG.app.port, CONFIG.app.host, () => {
  fs.mkdirSync(CONFIG.files.dir, { recursive: true })
  console.log(`RCOMSDEP API (MySQL) listening on http://${CONFIG.app.host}:${CONFIG.app.port}`)
})

process.on('unhandledRejection', (err) => {
  console.error('[RCOMSDEP] Unhandled rejection:', err?.message || err)
})

process.on('SIGINT', () => {
  server.close(() => close().then(() => process.exit(0)))
})
process.on('SIGTERM', () => {
  server.close(() => close().then(() => process.exit(0)))
})

// Lazily import session helpers to avoid cycles in this file.
import { findSessionUser } from './src/auth.mjs'
