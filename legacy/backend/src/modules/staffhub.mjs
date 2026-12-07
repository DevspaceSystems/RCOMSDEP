/**
 * RCOMSDEP Staff Hub — Module 14 (PRD v0.2 §4.9)
 * Internal posts (announcements, discussions, training), pinned posts,
 * comments, moderation. Official vs department scope; org-wide posts require
 * permission; moderation is audited.
 */
import { query, queryOne } from '../db.mjs'
import { utcNow } from '../util.mjs'
import { getUserSnapshot, getDepartmentScope, hasPermission } from '../authz.mjs'
import { logAudit } from '../audit.mjs'
import { notify } from '../notify.mjs'

function scopeDepts(scope) {
  return [...scope].filter((v) => typeof v === 'number')
}

export async function listPosts({ userId, category, pinnedOnly }) {
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  const conds = ['1 = 1']
  const params = []
  if (!scope.has('*')) {
    const depts = scopeDepts(scope)
    if (depts.length) {
      conds.push(`(p.organization_wide = 1 OR p.department_scope_id IN (SELECT id FROM departments WHERE active = 1 AND id IN (${depts.map(() => '?').join(',')})) OR p.author_user_id = ?)`)
      params.push(...depts, userId)
    } else {
      conds.push('(p.organization_wide = 1 OR p.author_user_id = ?)')
      params.push(userId)
    }
  }
  if (category) { conds.push('p.category = ?'); params.push(category) }
  if (pinnedOnly) { conds.push('p.is_pinned = 1') }
  const [rows] = await query(
    `SELECT p.*, u.first_name AS author_first, u.last_name AS author_last, d.name AS department_name
     FROM posts p
     LEFT JOIN users u ON u.id = p.author_user_id
     LEFT JOIN departments d ON d.id = p.department_scope_id
     WHERE ${conds.join(' AND ')} ORDER BY p.is_pinned DESC, p.created_at DESC LIMIT 100`,
    params,
  )
  return rows.map((p) => ({ ...p, author_name: p.author_first ? `${p.author_first} ${p.author_last}` : '' }))
}

export async function getPost(userId, postId) {
  const snap = await getUserSnapshot(userId)
  const scope = getDepartmentScope(snap)
  const post = await queryOne(`SELECT p.*, u.first_name AS author_first, u.last_name AS author_last, d.name AS department_name
    FROM posts p
    LEFT JOIN users u ON u.id = p.author_user_id
    LEFT JOIN departments d ON d.id = p.department_scope_id
    WHERE p.id = ?`, [postId])
  if (!post) throw new Error('Post not found')
  const scopeOk =
    post.organization_wide ||
    scope.has(Number(post.department_scope_id)) ||
    Number(post.author_user_id) === Number(userId)
  if (!scopeOk) {
    const error = new Error('Post not visible')
    error.status = 403
    throw error
  }
  return { ...post, author_name: post.author_first ? `${post.author_first} ${post.author_last}` : '' }
}

export async function listComments(userId, postId) {
  const post = await getPost(userId, postId)
  const [rows] = await query(
    `SELECT c.*, u.first_name AS author_first, u.last_name AS author_last
     FROM post_comments c LEFT JOIN users u ON u.id = c.author_user_id
     WHERE c.post_id = ? ORDER BY c.created_at ASC, c.id ASC`,
    [post.id],
  )
  return rows.map((c) => ({ ...c, author_name: c.author_first ? `${c.author_first} ${c.author_last}` : '' }))
}

export async function addComment(userId, postId, body) {
  const snap = await getUserSnapshot(userId)
  const post = await getPost(userId, postId)
  if (!await hasPermission(userId, 'staffhub', 'comment')) throw new Error('Comment not permitted')
  if (!String(body || '').trim()) throw new Error('Comment body is required')
  const [res] = await query('INSERT INTO post_comments (post_id, author_user_id, body) VALUES (?, ?, ?)', [post.id, userId, String(body).slice(0, 2000)])
  await logAudit(userId, 'post_comment_added', 'post_comment', String(res.insertId), { after: { post_id: post.id } })
  // Notify the post author (and prior commenters) about the new comment.
  const [others] = await query('SELECT DISTINCT author_user_id AS uid FROM post_comments WHERE post_id = ? AND author_user_id != ?', [post.id, userId])
  await notify(others.map((o) => Number(o.uid)), { type: 'staffhub_comment', entity: 'post', entityId: String(post.id), title: `New comment: ${post.title}`, body: String(body).slice(0, 120), link: `/staff-hub/${post.id}` })
  void snap
  return { id: res.insertId, post_id: post.id }
}

export async function createPost({ userId, title, body, category, organizationWide }) {
  const snap = await getUserSnapshot(userId)
  if (organizationWide) {
    if (!await hasPermission(userId, 'staffhub', 'post')) throw new Error('Org-wide posting not permitted')
  } else if (!await hasPermission(userId, 'staffhub', 'post') && !await hasPermission(userId, 'staffhub', 'post_department')) {
    throw new Error('Department posting not permitted')
  }
  const [res] = await query(
    `INSERT INTO posts
       (author_user_id, title, body, category, is_pinned, organization_wide, department_scope_id)
     VALUES (?, ?, ?, ?, 0, ?, ?)`,
    [userId, String(title || '').trim(), String(body || ''), String(category || 'discussion'), organizationWide ? 1 : 0, organizationWide ? null : snap.department_id],
  )
  await logAudit(userId, 'post_created', 'post', String(res.insertId), { after: { title, organization_wide: Boolean(organizationWide), category: String(category || 'discussion') } })
  return res.insertId
}

export async function pinPost(userId, postId) {
  if (!await hasPermission(userId, 'staffhub', 'pin')) throw new Error('Pin not permitted')
  const post = await getPost(userId, postId)
  await query('UPDATE posts SET is_pinned = 1 WHERE id = ?', [post.id])
  await logAudit(userId, 'post_pinned', 'post', String(post.id), {})
  return await getPost(userId, postId)
}

export async function moderatePost(userId, postId, { action = 'hide' }) {
  if (!await hasPermission(userId, 'staffhub', 'moderate')) throw new Error('Moderation not permitted')
  const post = await getPost(userId, postId)
  if (action === 'hide' || action === 'remove') {
    await query('UPDATE posts SET is_pinned = 0, updated_at = ? WHERE id = ?', [new Date().toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ''), post.id])
  }
  if (action === 'unpin') {
    await query('UPDATE posts SET is_pinned = 0 WHERE id = ?', [post.id])
  }
  if (action === 'restore') {
    await query('UPDATE posts SET is_pinned = 0 WHERE id = ?', [post.id])
  }
  await logAudit(userId, `post_moderated_${action}`, 'post', String(post.id), { after: { action } })
  return await getPost(userId, postId)
}
