/**
 * RCOMSDEP documents — Module 13 (PRD v0.2 §4.8)
 * Personal and department document spaces; upload/preview/download; metadata;
 * version history; permission management (user/role grants).
 *
 * Files are private by default. Every list/search/preview/download path checks
 * authorization; users cannot discover restricted documents through search,
 * guessed URLs or thumbnails.
 */
import { query, queryOne } from '../db.mjs'
import { utcToday } from '../util.mjs'
import { getUserSnapshot, getDepartmentScope, hasPermission } from '../authz.mjs'
import { logAudit } from '../audit.mjs'
import { notify } from '../notify.mjs'
import { storeFile, readDocumentFile, documentsDir } from './attachments.mjs'

const MAX_FILE_BYTES = 25 * 1024 * 1024

export async function documentVisible(userId, doc) {
  if (!doc) return false
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  if (Number(doc.owner_user_id) === Number(userId)) return true
  if (scope.has('*') || scope.has(Number(doc.department_id))) {
    if (doc.classification === 'confidential' && !await hasPermission(userId, 'documents', 'view_confidential')) return false
    return true
  }
  const [grant] = await query(
    `SELECT 1 FROM document_permissions
     WHERE document_id = ? AND (user_id = ? OR role_id IN (
       SELECT a.role_id FROM user_role_assignments a
       WHERE a.user_id = ? AND a.effective_from <= ?
     )) LIMIT 1`,
    [doc.id, userId, userId, utcToday()],
  )
  return Boolean(grant)
}

export async function listFolders(userId) {
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  const conds = []
  const params = []
  if (scope.has('*')) {
    conds.push('1 = 1')
  } else {
    const depts = [...scope].filter((v) => typeof v === 'number')
    if (depts.length) {
      conds.push(`department_id IN (${depts.map(() => '?').join(',')})`)
      params.push(...depts)
    } else {
      conds.push('0 = 1')
    }
  }
  const [rows] = await query(`SELECT * FROM document_folders WHERE ${conds.join(' AND ')} ORDER BY name`, params)
  return rows.map((f) => ({ ...f, name: f.name.trim() }))
}

export async function createFolder(userId, { parentFolderId, name }) {
  const snap = await getUserSnapshot(userId)
  if (!await hasPermission(userId, 'documents', 'upload')) throw new Error('Folder creation not permitted')
  if (parentFolderId) {
    const parent = await queryOne('SELECT * FROM document_folders WHERE id = ?', [parentFolderId])
    if (!parent) throw new Error('Parent folder not found')
  }
  const [res] = await query(
    'INSERT INTO document_folders (parent_folder_id, name, owner_user_id, department_id) VALUES (?, ?, ?, ?)',
    [parentFolderId || null, String(name || '').trim(), snap.id, snap.department_id],
  )
  await logAudit(userId, 'document_folder_created', 'document_folder', String(res.insertId), { after: { name: name } })
  return res.insertId
}

export async function listDocuments({ userId, folderId, search, limit = 100, offset = 0 }) {
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  const conds = []
  const params = []
  if (scope.has('*')) {
    conds.push('1 = 1')
  } else {
    const depts = [...scope].filter((v) => typeof v === 'number')
    if (depts.length) {
      conds.push(`department_id IN (${depts.map(() => '?').join(',')})`)
      params.push(...depts)
    } else {
      conds.push('0 = 1')
    }
  }
  if (folderId) { conds.push('folder_id = ?'); params.push(Number(folderId)) }
  if (search) { conds.push('(title LIKE ? OR filename LIKE ?)'); params.push(`%${search}%`, `%${search}%`) }
  const [count] = await query(`SELECT COUNT(*) AS c FROM documents WHERE ${conds.join(' AND ')}`, params)
  const [rows] = await query(`SELECT * FROM documents WHERE ${conds.join(' AND ')} ORDER BY created_at DESC LIMIT ? OFFSET ?`, [...params, Number(limit), Number(offset)])
  const visible = []
  for (const doc of rows) {
    if (await documentVisible(userId, doc)) visible.push(doc)
  }
  return { items: visible, total: Number(count[0].c) }
}

export async function getDocument(userId, documentId) {
  const doc = await queryOne('SELECT * FROM documents WHERE id = ?', [documentId])
  if (!doc) throw new Error('Document not found')
  if (!(await documentVisible(userId, doc))) {
    const error = new Error('Document not visible')
    error.status = 403
    throw error
  }
  return doc
}

export async function uploadDocument({ userId, folderId, title, classification, file }) {
  const snap = await getUserSnapshot(userId)
  if (!await hasPermission(userId, 'documents', 'upload')) throw new Error('Upload not permitted')
  const [clsRows] = await query("SELECT 'public' AS c UNION SELECT 'internal' UNION SELECT 'confidential'")
  const allowedClassifications = clsRows.map((r) => r.c)
  const cls = classification || 'internal'
  if (!allowedClassifications.includes(cls)) throw new Error('Invalid classification')
  const folder = folderId ? await queryOne('SELECT * FROM document_folders WHERE id = ?', [folderId]) : null
  if (folderId && !folder) throw new Error('Folder not found')
  const departmentId = folder ? Number(folder.department_id) : snap.department_id
  if (cls === 'confidential') {
    // Confidential docs belong to a department workspace the user already sees.
    if (!(await hasPermission(userId, 'documents', 'view_confidential')) && !(await documentScopeContains(userId, departmentId))) {
      throw new Error('Confidential document not permitted')
    }
  }
  const stored = storeFile({ originalName: file.originalName, buffer: file.buffer, mimeType: file.mimeType, dir: documentsDir() })
  const [res] = await query(
    `INSERT INTO documents
       (title, filename, storage_key, mime_type, size_bytes, owner_user_id, department_id, classification, folder_id, version_number)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    [String(title || stored.originalName).slice(0, 300), stored.filename, stored.storageKey, stored.mimeType, stored.size, snap.id, departmentId, cls, folder?.id ?? null],
  )
  await logAudit(userId, 'document_uploaded', 'document', String(res.insertId), { after: { title: stored.originalName, classification } })
  return { id: res.insertId, filename: stored.filename, version_number: 1, size_bytes: stored.size }
}

async function documentScopeContains(userId, departmentId) {
  const snap = await getUserSnapshot(userId)
  return getDepartmentScope(snap).has(Number(departmentId))
}

export async function newVersion(userId, documentId, file) {
  const doc = await getDocument(userId, documentId)
  const snap = await getUserSnapshot(userId)
  const owner = Number(doc.owner_user_id) === Number(userId)
  const canEdit = (owner && await hasPermission(userId, 'documents', 'edit')) || await hasPermission(userId, 'documents', 'manage')
  if (!canEdit) throw new Error('Edit not permitted')
  const stored = storeFile({ originalName: file.originalName, buffer: file.buffer, mimeType: file.mimeType, dir: documentsDir() })
  const version = (doc.version_number || 1) + 1
  await query(
    `INSERT INTO document_versions (document_id, version_number, storage_key, filename, size_bytes, created_by)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [doc.id, version, stored.storageKey, stored.filename, stored.size, snap.id],
  )
  await query('UPDATE documents SET version_number = ?, updated_at = ? WHERE id = ?', [version, new Date().toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ''), doc.id])
  await logAudit(userId, 'document_version_uploaded', 'document', String(doc.id), { after: { version_number: version, filename: file.originalName } })
  return { id: doc.id, version_number: version, filename: stored.filename, size_bytes: stored.size }
}

export async function listVersions(userId, documentId) {
  const doc = await getDocument(userId, documentId)
  const [rows] = await query('SELECT id, version_number, filename, size_bytes, created_by, created_at FROM document_versions WHERE document_id = ? ORDER BY version_number DESC', [doc.id])
  return rows
}

export async function shareDocument(userId, documentId, { userId: targetUserId, roleId, level }) {
  const doc = await getDocument(userId, documentId)
  if (!await hasPermission(userId, 'documents', 'manage')) throw new Error('Share not permitted')
  const [res] = await query(
    `INSERT INTO document_permissions (document_id, user_id, role_id, level, granted_by, granted_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [doc.id, targetUserId ? Number(targetUserId) : null, roleId ? Number(roleId) : null, level || 'view', userId, utcToday()],
  )
  await logAudit(userId, 'document_permission_added', 'document', String(doc.id), { after: { user_id: targetUserId ?? null, role_id: roleId ?? null, level: level || 'view' } })
  if (targetUserId) await notify([Number(targetUserId)], { type: 'document_shared', entity: 'document', entityId: String(doc.id), title: `Document shared: ${doc.title}`, body: `Access level: ${level || 'view'}`, link: `/documents/${doc.id}` })
  return { id: res.insertId, document_id: doc.id }
}

export async function downloadDocument(userId, documentId) {
  const doc = await getDocument(userId, documentId)
  const file = readDocumentFile(doc.storage_key)
  if (!file) throw new Error('Document file missing')
  return { file, filename: doc.filename, mimeType: doc.mime_type, version_number: Number(doc.version_number) }
}

export async function previewDocument(userId, documentId) {
  const doc = await getDocument(userId, documentId)
  const file = readDocumentFile(doc.storage_key)
  if (!file) throw new Error('Document file missing')
  return { id: doc.id, title: doc.title, filename: doc.filename, mimeType: doc.mime_type, version_number: Number(doc.version_number), file }
}

export async function updateDocument(userId, documentId, { title, classification }) {
  const doc = await getDocument(userId, documentId)
  if (doc.owner_user_id !== userId && !await hasPermission(userId, 'documents', 'manage')) throw new Error('Update not permitted')
  if (title !== undefined) {
    await query('UPDATE documents SET title = ?, updated_at = ? WHERE id = ?', [String(title).slice(0, 300), new Date().toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ''), doc.id])
  }
  if (classification && ['public', 'internal', 'confidential'].includes(classification)) {
    await query('UPDATE documents SET classification = ?, updated_at = ? WHERE id = ?', [classification, new Date().toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ''), doc.id])
  }
  await logAudit(userId, 'document_updated', 'document', String(doc.id), { after: { title, classification } })
  return await getDocument(userId, documentId)
}
