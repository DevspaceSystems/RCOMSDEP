/**
 * RCOMSDEP file storage for attachments & documents (private by default).
 * Files live under backend/storage (outside the public doc root); metadata and
 * access control live in the database.
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { CONFIG } from '../config.mjs'

export function attachmentsDir() {
  return path.join(CONFIG.files.dir, 'uploads')
}

export function documentsDir() {
  return path.join(CONFIG.files.dir, 'documents')
}

/** Save an uploaded file to private object storage; returns a storage record. */
export function storeFile({ originalName, buffer, mimeType, dir }) {
  const target = dir || attachmentsDir()
  fs.mkdirSync(target, { recursive: true })
  const safeName = String(originalName || 'upload')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .slice(-80)
  const key = `${crypto.randomBytes(8).toString('hex')}-${safeName}`
  fs.writeFileSync(path.join(target, key), buffer)
  return {
    storageKey: key,
    filename: key,
    originalName,
    mimeType: mimeType || 'application/octet-stream',
    size: buffer.length,
  }
}

/** Read a file back from private storage; returns null when missing. */
export function readFile(storageKey) {
  const key = String(storageKey || '')
  if (!/^[a-f0-9]{16}-[a-zA-Z0-9._-]{1,120}$/.test(key)) return null
  const target = path.join(attachmentsDir(), key)
  const resolved = path.resolve(target)
  if (path.dirname(resolved) !== attachmentsDir()) return null
  try {
    return fs.readFileSync(resolved)
  } catch {
    return null
  }
}

export function readDocumentFile(storageKey) {
  const key = String(storageKey || '')
  if (!/^[a-f0-9]{16}-[a-zA-Z0-9._-]{1,120}$/.test(key)) return null
  const target = path.join(documentsDir(), key)
  const resolved = path.resolve(target)
  if (path.dirname(resolved) !== documentsDir()) return null
  try {
    return fs.readFileSync(resolved)
  } catch {
    return null
  }
}
