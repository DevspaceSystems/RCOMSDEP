/**
 * RCOMSDEP API routes — all HTTP endpoints (PRD v0.2 + playbook Module list).
 * Authorization enforced server-side on every endpoint (never only in UI).
 */
import multer from 'multer'
import { CONFIG } from './config.mjs'
import { query, queryOne } from './db.mjs'
import {
  createSession, findSessionUser, destroySession, verifyPassword, findUserByEmail,
  isLoginLocked, recordFailedLogin, clearFailedLogin,
} from './auth.mjs'
import { setAuditContext } from './audit.mjs'
import { getUserSnapshot, hasPermission, userPermissions, getDepartmentScope, userSummary, hasRole, isHodOf, isActiveDelegate } from './authz.mjs'
import { getApprovalInbox, getInstanceView, startWorkflow, actOnWorkflow } from './workflow.mjs'
import { listNotifications, markRead, markAllRead, unreadCount } from './notify.mjs'
import { parseJsonArray, parseJsonObject } from './util.mjs'
import * as memos from './modules/memos.mjs'
import * as pettycash from './modules/pettycash.mjs'
import * as stores from './modules/stores.mjs'
import * as procurement from './modules/procurement.mjs'
import * as correspondence from './modules/correspondence.mjs'
import * as helpdesk from './modules/helpdesk.mjs'
import * as leave from './modules/leave.mjs'
import * as documents from './modules/documents.mjs'
import * as staffhub from './modules/staffhub.mjs'
import * as appraisal from './modules/appraisal.mjs'
import * as admin from './modules/admin.mjs'
import * as dashboards from './modules/dashboards.mjs'
import * as search from './modules/search.mjs'
import * as management from './modules/management.mjs'
import * as projects from './modules/projects.mjs'

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } })

function sendError(res, err) {
  const status = Number(err?.status) || inferStatus(err?.message) || 500
  res.status(status).json({ error: err?.message || 'Internal server error' })
}

function inferStatus(message) {
  const m = String(message || '').toLowerCase()
  if (m.includes('not permitted') || m.includes('not authorized') || m.includes('not visible')) return 403
  if (m.includes('not found')) return 404
  if (m.includes('authentication required')) return 401
  return null
}

async function ok(res, data, status = 200) {
  return res.status(status).json(data ?? {})
}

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

export function registerRoutes(app) {
  const api = wrapRouter(app)

  // Health
  api.get('/api/health', (_req, res) => res.json({ ok: true, env: CONFIG.app.environment }))

  // ---------------------------------------------------------------------------
  // Auth (Module 02 — identity/auth; local session auth, Entra ID adapter disabled)
  // ---------------------------------------------------------------------------
  api.post('/api/auth/login', expressJsonBody(), async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase()
    if (!email) return sendError(res, new Error('Email is required', 401))
    const user = await findUserByEmail(email)
    if (!user) return sendError(res, new Error('Invalid email or password', 401))
    if (user.employment_status !== 'active') return sendError(res, new Error('Account is not active', 403))
    if (await isLoginLocked(email)) return sendError(res, new Error('Account temporarily locked due to failed attempts. Please try again later.', 423))
    const passwordOk = user.password_hash?.startsWith('scrypt$') && verifyPassword(req.body?.password || '', user.password_hash)
    if (!passwordOk) {
      await recordFailedLogin(email)
      return sendError(res, new Error('Invalid email or password', 401))
    }
    await clearFailedLogin(email)
    const token = await createSession(user.id, req)
    const summary = await userSummary(user.id)
    const unread = await unreadCount(user.id)
    res.cookie(CONFIG.session.cookieName, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: req.secure || process.env.NODE_ENV === 'production',
      maxAge: CONFIG.session.days * 86400000,
      path: '/',
    })
    return ok(res, { user: summary, unread_notifications: unread })
  })

  api.post('/api/auth/logout', requireAuth(), async (req, res) => {
    const token = parseCookie(req.headers.cookie, CONFIG.session.cookieName)
    await destroySession(token)
    res.clearCookie(CONFIG.session.cookieName, { path: '/' })
    return ok(res, { logged_out: true })
  })

  api.get('/api/auth/me', requireAuth(), async (req, res) => {
    const userId = req.user.id
    const snap = await getUserSnapshot(userId)
    const summary = await userSummary(userId)
    const scope = getDepartmentScope(snap)
    const [perms] = await Promise.all([userPermissions(userId)])
    return ok(res, {
      user: summary,
      scope: { global: scope.has('*'), departments: [...scope].filter((v) => typeof v === 'number') },
      permissions: perms.map((p) => `${p.resource}:${p.action}`),
      unread_notifications: await unreadCount(userId),
    })
  })

  // ---------------------------------------------------------------------------
  // Approval inbox (Module 03 — workflow engine + inbox)
  // ---------------------------------------------------------------------------
  api.get('/api/approvals', requireAuth(), async (req, res) => {
    const userId = req.user.id
    if (!await hasPermission(userId, 'workflows', 'inbox')) return sendError(res, new Error('Approval inbox not permitted'))
    const tasks = await getApprovalInbox(userId)
    const out = []
    for (const task of tasks) {
      const instance = task.instance
      const view = await getInstanceView(task.workflow_instance_id, userId).catch(() => null)
      out.push({
        action_id: task.id,
        workflow_instance_id: task.workflow_instance_id,
        stage: Number(task.stage),
        stage_label: view?.definition?.stages?.[Number(task.stage)]?.label || '',
        title: instance?.title || '',
        module: instance?.module,
        record_kind: instance?.record_kind,
        record_id: instance?.record_id,
        link: linkFor(instance?.record_kind, instance?.record_id),
        created_at: task.created_at,
      })
    }
    return ok(res, { tasks: out, count: out.length })
  })

  api.get('/api/approvals/:id', requireAuth(), async (req, res) => {
    const userId = req.user.id
    const instance = await queryOne('SELECT * FROM workflow_instances WHERE id = ?', [req.params.id])
    if (!instance) return sendError(res, new Error('Workflow instance not found'))
    const view = await getInstanceView(Number(req.params.id), userId)
    return ok(res, view)
  })

  api.post('/api/approvals/:id/actions', requireAuth(), async (req, res) => {
    const userId = req.user.id
    const decision = String(req.body?.decision || '').trim()
    if (!['approve', 'reject', 'return', 'reassign', 'cancel'].includes(decision)) {
      return sendError(res, new Error('Invalid decision'), 400)
    }
    const actionRow = await queryOne(
      'SELECT id, instance_id FROM workflow_actions WHERE id = ? AND status = \'pending\' AND assigned_to_user_id = ?',
      [Number(req.params.id), userId],
    )
    if (!actionRow) return sendError(res, new Error('No pending action assigned to you'))
    const instance = await queryOne('SELECT id, module, owner_user_id FROM workflow_instances WHERE id = ?', [actionRow.instance_id])
    const resource = (instance?.module || '').replace(/_/g, '')
    const hasPerm = await hasPermission(userId, resource, decision)
    const isDelegate = await isActiveDelegate(userId)
    if (!hasPerm && !isDelegate) return sendError(res, new Error(`Decision ${decision} not permitted`))
    const result = await actOnWorkflow(userId, actionRow.id, decision, String(req.body?.comment || ''))
    return ok(res, result)
  })

  api.post('/api/approvals/:id/reassign', requireAuth(api), async (req, res) => {
    const userId = req.user.id
    const { reassignAction } = await import('./workflow.mjs')
    const result = await reassignAction(userId, Number(req.params.id), Number(req.body?.user_id))
    return ok(res, result)
  })

  // ---------------------------------------------------------------------------
  // Admin Console (Module 16)
  // ---------------------------------------------------------------------------
  api.get('/api/users', requireAuth(api), async (req, res) => ok(res, await admin.listUsers(req.user.id)))
  api.post('/api/users', requireAuth(api), async (req, res) => ok(res, await admin.createUser(req.user.id, req.body), 201))
  api.get('/api/users/:id', requireAuth(api), async (req, res) => ok(res, await admin.getUserById(req.user.id, Number(req.params.id))))
  api.put('/api/users/:id', requireAuth(api), async (req, res) => ok(res, await admin.updateUser(req.user.id, Number(req.params.id), req.body)))
  api.post('/api/users/:id/status', requireAuth(api), async (req, res) => ok(res, await admin.setEmploymentStatus(req.user.id, Number(req.params.id), req.body.status)))

  api.get('/api/departments', requireAuth(api), async (req, res) => ok(res, await admin.listDepartments(req.user.id)))
  api.get('/api/departments/:id/team', requireAuth(api), async (req, res) => ok(res, await admin.listDepartmentTeam(req.user.id, Number(req.params.id))))
  api.post('/api/departments', requireAuth(api), async (req, res) => ok(res, await admin.createDepartment(req.user.id, req.body), 201))
  api.put('/api/departments/:id', requireAuth(api), async (req, res) => ok(res, await admin.updateDepartment(req.user.id, Number(req.params.id), req.body)))

  api.get('/api/roles', requireAuth(api), async (req, res) => ok(res, await admin.listRoles(req.user.id)))
  api.get('/api/roles/:id', requireAuth(api), async (req, res) => ok(res, await admin.getRoleById(req.user.id, Number(req.params.id))))
  api.put('/api/roles/:id/permissions', requireAuth(api), async (req, res) => ok(res, await admin.setRolePermissions(req.user.id, Number(req.params.id), req.body.permission_ids)))

  api.get('/api/role-grants/:user_id', requireAuth(api), async (req, res) => ok(res, await admin.listRoleGrants(req.user.id, Number(req.params.user_id))))
  api.post('/api/role-grants', requireAuth(api), async (req, res) => ok(res, await admin.createRoleGrant(req.user.id, req.body), 201))
  api.post('/api/role-grants/revoke', requireAuth(api), async (req, res) => ok(res, await admin.revokeRoleGrant(req.user.id, Number(req.body.grant_id))))

  api.get('/api/delegations/:owner_id', requireAuth(api), async (req, res) => ok(res, await admin.listDelegations(req.user.id, Number(req.params.owner_id))))
  api.post('/api/delegations', requireAuth(api), async (req, res) => ok(res, await admin.createDelegation(req.user.id, req.body), 201))
  api.post('/api/delegations/revoke', requireAuth(api), async (req, res) => ok(res, await admin.revokeDelegation(req.user.id, Number(req.body.delegation_id))))

  api.get('/api/reference/categories', requireAuth(api), async (req, res) => ok(res, await admin.referenceCategories(req.user.id)))
  api.get('/api/reference/:category', requireAuth(api), async (req, res) => ok(res, await admin.listReferenceData(req.user.id, req.params.category)))
  api.post('/api/reference', requireAuth(api), async (req, res) => ok(res, await admin.createReferenceData(req.user.id, req.body), 201))
  api.delete('/api/reference/:id', requireAuth(api), async (req, res) => ok(res, await admin.deleteReferenceData(req.user.id, Number(req.params.id))))

  api.get('/api/workflows/:module', requireAuth(api), async (req, res) => ok(res, await admin.listWorkflowDefinitions(req.user.id, req.params.module)))
  api.get('/api/workflows/definitions/published/:module', requireAuth(api), async (req, res) => ok(res, await admin.getPublishedWorkflowDefinitions(req.params.module)))
  api.get('/api/workflows/:id', requireAuth(api), async (req, res) => ok(res, await admin.getWorkflowDefinition(req.user.id, Number(req.params.id))))
  api.post('/api/workflows', requireAuth(api), async (req, res) => ok(res, await admin.createWorkflowDefinition(req.user.id, req.body), 201))
  api.put('/api/workflows/:id', requireAuth(api), async (req, res) => ok(res, await admin.updateWorkflowDefinition(req.user.id, Number(req.params.id), req.body)))
  api.post('/api/workflows/:id/publish', requireAuth(api), async (req, res) => ok(res, await admin.publishWorkflowDefinition(req.user.id, Number(req.params.id))))
  api.post('/api/workflows/:id/disable', requireAuth(api), async (req, res) => ok(res, await admin.disableWorkflowDefinition(req.user.id, Number(req.params.id))))

  // ---------------------------------------------------------------------------
  // Audit (Module 04)
  // ---------------------------------------------------------------------------
  api.get('/api/audit', requireAuth(), async (req, res) => {
    if (!await hasPermission(req.user.id, 'audit', 'view')) return sendError(res, new Error('Audit view not permitted'))
    const [rows] = await query('SELECT id, actor_user_id, actor_name, action, entity, entity_id, before_json, after_json, correlation_id, created_at FROM audit_events ORDER BY id DESC LIMIT ? OFFSET ?', [Number(req.query.limit || 100), Number(req.query.offset || 0)])
    return ok(res, { items: rows })
  })

  api.get('/api/audit/export', requireAuth(api), async (req, res) => {
    if (!await hasPermission(req.user.id, 'audit', 'view')) return sendError(res, new Error('Audit export not permitted'))
    const [rows] = await query('SELECT id, actor_user_id, actor_name, action, entity, entity_id, created_at FROM audit_events ORDER BY id ASC')
    const csv = ['id,actor_user_id,actor_name,action,entity,entity_id,created_at']
    for (const row of rows) csv.push([row.id, row.actor_user_id, row.actor_name, row.action, row.entity, row.entity_id, row.created_at].map((v) => String(v ?? '').replace(/,/g, ';')).join(','))
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', `attachment; filename="rcomsdep_audit_${new Date().toISOString().slice(0, 10)}.csv"`)
    return res.send(csv.join('\n'))
  })

  // ---------------------------------------------------------------------------
  // Notifications (Module 04)
  // ---------------------------------------------------------------------------
  api.get('/api/notifications', requireAuth(api), async (req, res) => {
    const [rows] = await listNotifications(req.user.id, { limit: Number(req.query.limit || 50), offset: Number(req.query.offset || 0) })
    return ok(res, rows)
  })
  api.get('/api/notifications/unread-count', requireAuth(api), async (req, res) => ok(res, { unread: await unreadCount(req.user.id) }))
  api.post('/api/notifications/read', requireAuth(api), async (req, res) => ok(res, { marked: await markRead(req.user.id, req.body.ids) }))
  api.post('/api/notifications/read-all', requireAuth(api), async (req, res) => ok(res, { marked: await markAllRead(req.user.id) }))

  // ---------------------------------------------------------------------------
  // Memos (Module 06)
  // ---------------------------------------------------------------------------
  api.get('/api/memos', requireAuth(api), async (req, res) => {
    const { status, type, search, limit, offset } = req.query
    const list = await memos.listMemos({ userId: req.user.id, status: status || undefined, type: type || undefined, search: search || undefined, limit: Number(limit || 50), offset: Number(offset || 0) })
    return ok(res, list)
  })
  api.post('/api/memos', requireAuth(api), async (req, res) => {
    const snap = await getUserSnapshot(req.user.id)
    const created = await memos.createMemo({ userId: req.user.id, departmentId: Number(req.body.department_id), type: req.body.type, subject: req.body.subject, body: req.body.body, ccRecipients: req.body.cc_recipients || [] })
    return ok(res, { ...created, requester: snap.id }, 201)
  })
  api.get('/api/memos/:id', requireAuth(api), async (req, res) => ok(res, await memos.getMemoDetail(req.user.id, Number(req.params.id))))
  api.put('/api/memos/:id', requireAuth(api), async (req, res) => ok(res, await memos.editMemo({ userId: req.user.id, memoId: Number(req.params.id), type: req.body.type, subject: req.body.subject, body: req.body.body })))
  api.post('/api/memos/:id/submit', requireAuth(api), async (req, res) => ok(res, await memos.submitMemo(req.user.id, Number(req.params.id))))
  api.post('/api/memos/:id/actions', requireAuth(api), async (req, res) => ok(res, await memos.actOnMemoApproval(req.user.id, Number(req.params.id), String(req.body.decision || ''), String(req.body.comment || ''))))
  api.get('/api/memos/:id/attachments', requireAuth(api), async (req, res) => {
    const memo = await memos.getMemoDetail(req.user.id, Number(req.params.id))
    return ok(res, { attachments: memo.attachments })
  })
  api.post('/api/memos/:id/attachments', upload.any(), requireAuth(api), async (req, res) => {
    const file = (req.files || []).find((f) => f.fieldname === 'file')
    if (!file) return sendError(res, new Error('File is required'), 400)
    const created = await memos.uploadMemoAttachment(Number(req.params.id), req.user.id, { filename: file.filename, originalName: file.originalname, mimeType: file.mimetype, size: file.size, storageKey: await storeUpload(file) })
    return ok(res, created, 201)
  })
  api.get('/api/memos/types', requireAuth(api), async (req, res) => ok(res, await memos.listMemoTypes()))

  // ---------------------------------------------------------------------------
  // Petty cash (Module 07)
  // ---------------------------------------------------------------------------
  api.get('/api/petty-cash', requireAuth(api), async (req, res) => ok(res, await pettycash.listPettyCash({ userId: req.user.id, role: req.query.role || 'employee' })))
  api.post('/api/petty-cash', requireAuth(api), async (req, res) => {
    const created = await pettycash.createPettyCashRequest({ userId: req.user.id, departmentId: Number(req.body.department_id), title: req.body.title, purpose: req.body.purpose, details: req.body.details, requiredBy: req.body.required_by, lineItems: req.body.line_items })
    return ok(res, created, 201)
  })
  api.get('/api/petty-cash/:id', requireAuth(api), async (req, res) => ok(res, await pettycash.viewPettyCashRequest(req.user.id, Number(req.params.id))))
  api.post('/api/petty-cash/:id/submit', requireAuth(api), async (req, res) => ok(res, await pettycash.submitPettyCashRequest(req.user.id, Number(req.params.id))))
  api.post('/api/petty-cash/:id/actions', requireAuth(api), async (req, res) => ok(res, await pettycash.actOnPettyCashApproval(req.user.id, Number(req.params.id), String(req.body.decision || ''), String(req.body.comment || ''))))
  api.post('/api/petty-cash/:id/disburse', requireAuth(api), async (req, res) => ok(res, await pettycash.disbursePettyCash(req.user.id, Number(req.params.id))))

  // ---------------------------------------------------------------------------
  // Stores (Module 08)
  // ---------------------------------------------------------------------------
  api.get('/api/stores/items', requireAuth(api), async (req, res) => ok(res, await stores.listItems(req.user.id)))
  api.post('/api/stores/items', requireAuth(api), async (req, res) => ok(res, await stores.createItem(req.user.id, req.body), 201))
  api.get('/api/stores/stock', requireAuth(api), async (req, res) => ok(res, await stores.getStock(req.user.id)))
  api.post('/api/stores/stock/adjustments', requireAuth(api), async (req, res) => ok(res, await stores.adjustStock(req.user.id, req.body.adjustments), 201))
  api.get('/api/stores/requests', requireAuth(api), async (req, res) => ok(res, await stores.listRequests({ userId: req.user.id, status: req.query.status })))
  api.post('/api/stores/requests', requireAuth(api), async (req, res) => ok(res, await stores.createRequest({ userId: req.user.id, itemId: Number(req.body.item_id), quantity: Number(req.body.quantity), purpose: req.body.purpose, requiredBy: req.body.required_by }), 201))
  api.get('/api/stores/requests/:id', requireAuth(api), async (req, res) => ok(res, await stores.getRequest(req.user.id, Number(req.params.id))))
  api.post('/api/stores/requests/:id/submit', requireAuth(api), async (req, res) => ok(res, await stores.submitRequest(req.user.id, Number(req.params.id))))
  api.post('/api/stores/requests/:id/actions', requireAuth(api), async (req, res) => ok(res, await stores.actOnRequest(req.user.id, Number(req.params.id), String(req.body.decision || ''), String(req.body.comment || ''))))
  api.post('/api/stores/requests/:id/reserve', requireAuth(api), async (req, res) => ok(res, await stores.reserveRequest(req.user.id, Number(req.params.id))))
  api.post('/api/stores/requests/:id/issue', requireAuth(api), async (req, res) => ok(res, await stores.issueRequest(req.user.id, Number(req.params.id))))
  api.post('/api/stores/requests/:id/receive', requireAuth(api), async (req, res) => ok(res, await stores.receiveRequest(req.user.id, Number(req.params.id), { quantity: req.body.quantity, reason: req.body.reason })))
  api.post('/api/stores/requests/:id/reject', requireAuth(api), async (req, res) => ok(res, await stores.actOnRequest(req.user.id, Number(req.params.id), 'reject', req.body.reason || '')))
  api.post('/api/stores/requests/:id/shortage', requireAuth(api), async (req, res) => ok(res, await stores.markShortage(req.user.id, Number(req.params.id))))
  api.get('/api/stores/dashboard', requireAuth(api), async (req, res) => ok(res, await stores.getDashboard(req.user.id)))

  // ---------------------------------------------------------------------------
  // Procurement (Module 09)
  // ---------------------------------------------------------------------------
  api.get('/api/procurement/suppliers', requireAuth(api), async (req, res) => ok(res, await procurement.listSuppliers(req.user.id)))
  api.get('/api/procurement/tasks', requireAuth(api), async (req, res) => ok(res, await procurement.listTasks({ userId: req.user.id, status: req.query.status })))
  api.post('/api/procurement/tasks', requireAuth(api), async (req, res) => {
    const created = await procurement.createProcurementTask({ userId: req.user.id, taskType: req.body.task_type, linkedStoresRequestId: req.body.linked_stores_request_id, linkedMemoId: req.body.linked_memo_id, itemOrService: req.body.item_or_service, quantity: req.body.quantity, specification: req.body.specification, supplierId: req.body.supplier_id, estimatedCost: req.body.estimated_cost })
    return ok(res, created, 201)
  })
  api.get('/api/procurement/tasks/:id', requireAuth(api), async (req, res) => ok(res, await procurement.getTask(req.user.id, Number(req.params.id))))
  api.post('/api/procurement/tasks/:id/approve', requireAuth(api), async (req, res) => ok(res, await procurement.approveTask(req.user.id, Number(req.params.id))))
  api.post('/api/procurement/tasks/:id/order', requireAuth(api), async (req, res) => ok(res, await procurement.orderTask(req.user.id, Number(req.params.id))))
  api.post('/api/procurement/tasks/:id/delivered', requireAuth(api), async (req, res) => ok(res, await procurement.markDelivered(req.user.id, Number(req.params.id))))
  api.post('/api/procurement/tasks/:id/quotations', requireAuth(api), async (req, res) => ok(res, await procurement.addQuotation(req.user.id, Number(req.params.id), req.body)))
  api.post('/api/procurement/tasks/:id/notify-stores', requireAuth(api), async (req, res) => ok(res, await procurement.notifyStores(req.user.id, Number(req.params.id))))
  api.get('/api/procurement/purchases', requireAuth(api), async (req, res) => {
    const [rows] = await query('SELECT * FROM procurement_purchase_orders ORDER BY ordered_at DESC, id DESC LIMIT 200')
    return ok(res, { items: rows })
  })
  api.get('/api/procurement/dashboard', requireAuth(api), async (req, res) => ok(res, await procurement.getDashboard(req.user.id)))

  // ---------------------------------------------------------------------------
  // Correspondence (Module 10)
  // ---------------------------------------------------------------------------
  api.get('/api/correspondence/incoming', requireAuth(api), async (req, res) => ok(res, await correspondence.listIncoming({ userId: req.user.id, status: req.query.status })))
  api.get('/api/correspondence/outgoing', requireAuth(api), async (req, res) => ok(res, await correspondence.listOutgoing({ userId: req.user.id, status: req.query.status })))
  api.post('/api/correspondence/incoming', upload.any(), requireAuth(api), async (req, res) => {
    const file = (req.files || []).find((f) => f.fieldname === 'file')
    const created = await correspondence.registerIncoming({ userId: req.user.id, senderOrganization: req.body.sender_organization, senderContact: req.body.sender_contact, subject: req.body.subject, description: req.body.description, priority: req.body.priority, classification: req.body.classification, scanned: file ? { filename: file.filename, originalName: file.originalname, storageKey: await storeUpload(file) } : null })
    return ok(res, created, 201)
  })
  api.post('/api/correspondence/outgoing', upload.any(), requireAuth(api), async (req, res) => {
    const file = (req.files || []).find((f) => f.fieldname === 'file')
    const created = await correspondence.createOutgoing({ userId: req.user.id, recipientOrganization: req.body.recipient_organization, recipientEmail: req.body.recipient_email, subject: req.body.subject, description: req.body.description, priority: req.body.priority, classification: req.body.classification, ccEmails: req.body.cc_emails || [], bccEmails: req.body.bcc_emails || [], scanned: file ? { filename: file.filename, originalName: file.originalname, storageKey: await storeUpload(file) } : null })
    return ok(res, created, 201)
  })
  api.get('/api/correspondence/:id', requireAuth(api), async (req, res) => ok(res, await correspondence.getRecord(req.user.id, Number(req.params.id))))
  api.post('/api/correspondence/:id/assign', requireAuth(api), async (req, res) => ok(res, await correspondence.assignIncoming({ userId: req.user.id, recordId: Number(req.params.id), destinationDepartmentId: req.body.destination_department_id, assignedToUserId: req.body.assigned_to_user_id })))
  api.post('/api/correspondence/:id/acknowledge', requireAuth(api), async (req, res) => ok(res, await correspondence.acknowledge({ userId: req.user.id, recordId: Number(req.params.id), type: req.body.type })))
  api.post('/api/correspondence/:id/dispatch', requireAuth(api), async (req, res) => ok(res, await correspondence.dispatch({ userId: req.user.id, recordId: Number(req.params.id) })))
  api.get('/api/correspondence/search', requireAuth(api), async (req, res) => ok(res, await correspondence.searchCorrespondence(req.user.id, String(req.query.q || ''))))

  // ---------------------------------------------------------------------------
  // Helpdesk (Module 11)
  // ---------------------------------------------------------------------------
  api.get('/api/helpdesk/tickets', requireAuth(api), async (req, res) => ok(res, await helpdesk.listTickets({ userId: req.user.id, role: req.query.role || 'employee' })))
  api.post('/api/helpdesk/tickets', requireAuth(api), async (req, res) => ok(res, await helpdesk.createTicket({ userId: req.user.id, category: req.body.category, subject: req.body.subject, description: req.body.description, impact: req.body.impact, urgency: req.body.urgency }), 201))
  api.get('/api/helpdesk/tickets/:id', requireAuth(api), async (req, res) => ok(res, await helpdesk.getTicket(req.user.id, Number(req.params.id))))
  api.post('/api/helpdesk/tickets/:id/assign', requireAuth(api), async (req, res) => ok(res, await helpdesk.assignTicket(req.user.id, Number(req.params.id), Number(req.body.assignee_user_id))))
  api.post('/api/helpdesk/tickets/:id/update', requireAuth(api), async (req, res) => ok(res, await helpdesk.updateTicket(req.user.id, Number(req.params.id), { status: req.body.status, notes: req.body.notes, resolution: req.body.resolution, reopen: req.body.reopen })))

  // ---------------------------------------------------------------------------
  // E-leave (Module 12)
  // ---------------------------------------------------------------------------
  api.get('/api/leave/requests', requireAuth(api), async (req, res) => ok(res, await leave.listRequests({ userId: req.user.id, role: req.query.role })))
  api.post('/api/leave/requests', requireAuth(api), async (req, res) => {
    const created = await leave.applyLeave({ userId: req.user.id, leaveType: req.body.leave_type, startDate: req.body.start_date, endDate: req.body.end_date, reason: req.body.reason })
    return ok(res, created, 201)
  })
  api.get('/api/leave/requests/:id', requireAuth(api), async (req, res) => ok(res, await leave.getRequest(req.user.id, Number(req.params.id))))
  api.post('/api/leave/requests/:id/actions', requireAuth(api), async (req, res) => ok(res, await leave.actOnLeave(req.user.id, Number(req.params.id), String(req.body.decision || ''), String(req.body.comment || ''))))
  api.get('/api/leave/balances', requireAuth(api), async (req, res) => ok(res, await leave.balances(req.user.id)))

  // ---------------------------------------------------------------------------
  // Documents (Module 13)
  // ---------------------------------------------------------------------------
  api.get('/api/documents/folders', requireAuth(api), async (req, res) => ok(res, await documents.listFolders(req.user.id)))
  api.post('/api/documents/folders', requireAuth(api), async (req, res) => ok(res, await documents.createFolder(req.user.id, { parentFolderId: req.body.parent_folder_id ? Number(req.body.parent_folder_id) : null, name: req.body.name }), 201))
  api.get('/api/documents', requireAuth(api), async (req, res) => {
    const { items, total } = await documents.listDocuments({ userId: req.user.id, folderId: req.query.folder_id ? Number(req.query.folder_id) : null, search: req.query.q })
    return ok(res, { items, total })
  })
  api.post('/api/documents', upload.any(), requireAuth(api), async (req, res) => {
    const file = (req.files || []).find((f) => f.fieldname === 'file')
    if (!file) return sendError(res, new Error('File is required'), 400)
    const created = await documents.uploadDocument({ userId: req.user.id, folderId: req.body.folder_id ? Number(req.body.folder_id) : null, title: req.body.title, classification: req.body.classification || 'internal', file: { buffer: file.buffer, originalName: file.originalname, mimeType: file.mimetype } })
    return ok(res, created, 201)
  })
  api.get('/api/documents/:id', requireAuth(api), async (req, res) => ok(res, await documents.getDocument(req.user.id, Number(req.params.id))))
  api.patch('/api/documents/:id', requireAuth(api), async (req, res) => ok(res, await documents.updateDocument(req.user.id, Number(req.params.id), { title: req.body.title, classification: req.body.classification })))
  api.post('/api/documents/:id/versions', upload.any(), requireAuth(api), async (req, res) => {
    const file = (req.files || []).find((f) => f.fieldname === 'file')
    if (!file) return sendError(res, new Error('File is required'), 400)
    const created = await documents.newVersion(req.user.id, Number(req.params.id), { buffer: file.buffer, originalName: file.originalname, mimeType: file.mimetype })
    return ok(res, created, 201)
  })
  api.get('/api/documents/:id/versions', requireAuth(api), async (req, res) => ok(res, await documents.listVersions(req.user.id, Number(req.params.id))))
  api.post('/api/documents/:id/share', requireAuth(api), async (req, res) => ok(res, await documents.shareDocument(req.user.id, Number(req.params.id), { userId: req.body.user_id, roleId: req.body.role_id, level: req.body.level }), 201))
  api.get('/api/documents/:id/download', requireAuth(api), async (req, res) => {
    const { file, filename, mimeType } = await documents.downloadDocument(req.user.id, Number(req.params.id))
    res.setHeader('Content-Type', mimeType)
    res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(filename)}"`)
    return res.send(file)
  })
  api.get('/api/documents/:id/preview', requireAuth(api), async (req, res) => {
    const { file, filename, mimeType, version_number } = await documents.previewDocument(req.user.id, Number(req.params.id))
    res.setHeader('Content-Type', mimeType)
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(filename)}"`)
    res.setHeader('X-Version-Number', String(version_number))
    return res.send(file)
  })

  // ---------------------------------------------------------------------------
  // Staff Hub (Module 14)
  // ---------------------------------------------------------------------------
  api.get('/api/staffhub/posts', requireAuth(api), async (req, res) => ok(res, await staffhub.listPosts({ userId: req.user.id, category: req.query.category, pinnedOnly: req.query.pinned === 'true' })))
  api.post('/api/staffhub/posts', requireAuth(api), async (req, res) => ok(res, await staffhub.createPost({ userId: req.user.id, title: req.body.title, body: req.body.body, category: req.body.category, organizationWide: req.body.organization_wide }), 201))
  api.get('/api/staffhub/posts/:id', requireAuth(api), async (req, res) => ok(res, await staffhub.getPost(req.user.id, Number(req.params.id))))
  api.get('/api/staffhub/posts/:id/comments', requireAuth(api), async (req, res) => ok(res, await staffhub.listComments(req.user.id, Number(req.params.id))))
  api.post('/api/staffhub/posts/:id/comments', requireAuth(api), async (req, res) => ok(res, await staffhub.addComment(req.user.id, Number(req.params.id), req.body.body), 201))
  api.post('/api/staffhub/posts/:id/pin', requireAuth(api), async (req, res) => ok(res, await staffhub.pinPost(req.user.id, Number(req.params.id))))
  api.post('/api/staffhub/posts/:id/moderate', requireAuth(api), async (req, res) => ok(res, await staffhub.moderatePost(req.user.id, Number(req.params.id), { action: req.body.action })))

  // ---------------------------------------------------------------------------
  // HRIS appraisals (Module 15)
  // ---------------------------------------------------------------------------
  api.get('/api/appraisals/cycles', requireAuth(api), async (req, res) => ok(res, await appraisal.listCycles(req.user.id)))
  api.post('/api/appraisals/cycles', requireAuth(api), async (req, res) => ok(res, await appraisal.openCycle(req.user.id, req.body), 201))
  api.get('/api/appraisals/cycles/:id', requireAuth(api), async (req, res) => ok(res, await appraisal.getCycle(req.user.id, Number(req.params.id))))
  api.get('/api/appraisals/cycles/:id/employees', requireAuth(api), async (req, res) => ok(res, await appraisal.cycleEligibleEmployees(req.user.id, Number(req.params.id))))
  api.post('/api/appraisals/cycles/:id/close', requireAuth(api), async (req, res) => ok(res, await appraisal.closeCycle(req.user.id, Number(req.params.id))))
  api.get('/api/appraisals/cycles/:id/assessments/:employee_id/:type', requireAuth(api), async (req, res) => ok(res, await appraisal.getAssessment(req.user.id, Number(req.params.id), Number(req.params.employee_id), req.params.type)))
  api.post('/api/appraisals/cycles/:id/assessments', requireAuth(api), async (req, res) => ok(res, await appraisal.submitAssessment(req.user.id, Number(req.params.id), Number(req.body.employee_id), req.body.assessment_type, { assessments: req.body.assessments, comments: req.body.comments }), 201))
  api.post('/api/appraisals/cycles/:id/calibrate', requireAuth(api), async (req, res) => ok(res, await appraisal.calibrateCycle(req.user.id, Number(req.params.id), Number(req.body.employee_id), { outcome: req.body.outcome, notes: req.body.notes })))
  api.get('/api/appraisals/reports', requireAuth(api), async (req, res) => ok(res, await appraisal.listReports(req.user.id)))

  // ---------------------------------------------------------------------------
  // Dashboard (Module 05) & search (Module 17) & management reports
  // ---------------------------------------------------------------------------
  api.get('/api/dashboard', requireAuth(api), async (req, res) => ok(res, await dashboards.getDashboard(req.user.id)))
  api.get('/api/search', requireAuth(api), async (req, res) => ok(res, await search.search(req.user.id, String(req.query.q || ''), { limit: Number(req.query.limit || 20) })))
  api.get('/api/management/reports', requireAuth(api), async (req, res) => ok(res, await management.getReports(req.user.id)))

  // ---------------------------------------------------------------------------
  // Projects (Module 18 — Kanban board)
  // ---------------------------------------------------------------------------
  api.get('/api/projects', requireAuth(api), async (req, res) => ok(res, await projects.listProjects(req.user.id)))
  api.post('/api/projects', requireAuth(api), async (req, res) => ok(res, await projects.createProject(req.user.id, req.body), 201))
  api.get('/api/projects/:id', requireAuth(api), async (req, res) => ok(res, await projects.getProject(req.user.id, Number(req.params.id))))
  api.patch('/api/projects/:id', requireAuth(api), async (req, res) => ok(res, await projects.updateProject(req.user.id, Number(req.params.id), req.body)))
  api.post('/api/projects/:id/tasks', requireAuth(api), async (req, res) => ok(res, await projects.createTask(req.user.id, Number(req.params.id), req.body), 201))
  api.get('/api/projects/:id/tasks/:taskId', requireAuth(api), async (req, res) => ok(res, await projects.getTask(req.user.id, Number(req.params.taskId))))
  api.patch('/api/projects/:id/tasks/:taskId', requireAuth(api), async (req, res) => ok(res, await projects.updateTask(req.user.id, Number(req.params.id), Number(req.params.taskId), req.body)))
  api.post('/api/projects/tasks/move', requireAuth(api), async (req, res) => ok(res, await projects.moveTask(req.user.id, Number(req.body.task_id), String(req.body.status), req.body.index)))
  api.post('/api/projects/tasks/:taskId/delete', requireAuth(api), async (req, res) => ok(res, await projects.deleteTask(req.user.id, Number(req.params.taskId))))
  api.post('/api/projects/tasks/:taskId/duplicate', requireAuth(api), async (req, res) => ok(res, await projects.duplicateTask(req.user.id, Number(req.params.taskId)), 201))

  // ---------------------------------------------------------------------------
  // Attachments helper
  // ---------------------------------------------------------------------------
  api.post('/api/attachments/upload', upload.any(), requireAuth(api), async (req, res) => {
    const file = (req.files || []).find((f) => f.fieldname === 'file')
    if (!file) return sendError(res, new Error('File is required'), 400)
    const stored = await storeUpload(file)
    return ok(res, stored, 201)
  })

  app.use('/api', (req, res) => sendError(res, new Error(`Not found: ${req.method} ${req.path}`), 404))
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Wraps every route handler so async rejections produce HTTP responses. */
function wrapRouter(app) {
  const wrap = (handler) => (req, res, next) => {
    let result
    try {
      result = handler(req, res, next)
    } catch (err) {
      sendError(res, err)
      return
    }
    Promise.resolve(result).catch((err) => {
      if (!res.headersSent) sendError(res, err)
      else res.end()
    })
  }
  return {
    get: (path, ...handlers) => app.get(path, ...handlers.map(wrap)),
    post: (path, ...handlers) => app.post(path, ...handlers.map(wrap)),
    put: (path, ...handlers) => app.put(path, ...handlers.map(wrap)),
    patch: (path, ...handlers) => app.patch(path, ...handlers.map(wrap)),
    delete: (path, ...handlers) => app.delete(path, ...handlers.map(wrap)),
  }
}

function expressJsonBody() {
  return (req, res, next) => {
    if (!req.is('application/json')) return sendError(res, new Error('Content-Type must be application/json', 400))
    return next()
  }
}

function requireAuth(router) {
  return (req, res, next) => {
    if (!req.user) return sendError(res, new Error('Authentication required', 401))
    return next()
  }
}

async function storeUpload(file) {
  const { storeFile } = await import('./modules/attachments.mjs')
  return storeFile({ originalName: file.originalname, buffer: file.buffer, mimeType: file.mimetype })
}

async function auditList(userId, query) {
  const [rows] = await query(
    `SELECT id, actor_user_id, actor_name, action, entity, entity_id, created_at
     FROM audit_events
     ORDER BY id DESC
     LIMIT ? OFFSET ?`,
    [Number(query.limit || 100), Number(query.offset || 0)],
  )
  return rows
}

function linkFor(recordKind, recordId) {
  const routes = {
    memo: `/memos/${recordId}`,
    memo_instance: `/approvals/${recordId}`,
    petty_cash_request: `/petty-cash/${recordId}`,
    stores_request: `/stores/${recordId}`,
    helpdesk_ticket: `/helpdesk/tickets/${recordId}`,
    leave_request: `/leave/${recordId}`,
  }
  return routes[recordKind] || `/approvals/${recordId}`
}

void expressJsonBody
void parseCookie
void auditList
