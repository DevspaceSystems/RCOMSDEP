/**
 * RCOMSDEP workflow engine — data-driven approvals (PRD v0.2 §3, §14; playbook Module 03).
 *
 * A workflow definition (workflow_definitions.stages) is a JSON array of stages:
 *   [{ label, resolvers: [{type, value}], required_comment?, allowedDecisions? }]
 * Stage resolver types: user, role, department_role (dept|Role), manager,
 * hod, manager_or_hod, delegate_of, department.
 *
 * Running instances pin definition_id at start: configuration changes affect
 * new instances only.
 */
import { query, queryOne, tx } from './db.mjs'
import { utcNow } from './util.mjs'
import { resolveApprover, getUserSnapshot, isSelfApproval, userPermissions } from './authz.mjs'
import { logAudit } from './audit.mjs'
import { notify } from './notify.mjs'
import { parseJsonArray } from './util.mjs'

/**
 * Terminal hooks: modules register `terminalHooks.memo = async ({ conn, instance, decision }) => {}`.
 * Called when an instance completes (approved/rejected) or is cancelled.
 */
export const terminalHooks = {}

async function runTerminalHooks(conn, instanceId, decision) {
  const instance = await getInstance(conn, instanceId)
  const hook = terminalHooks[instance.module]
  if (!hook) return
  if (decision === 'approve' && instance.status !== 'completed') return
  if (decision === 'reject' && instance.status !== 'rejected') return
  if (decision === 'cancel' && instance.status !== 'cancelled') return
  await hook({ conn, instance, decision })
}

async function doQuery(conn, sql, params) {
  if (conn) {
    const [res] = await conn.query(sql, params)
    return [res]
  }
  const [res] = await query(sql, params)
  return [res]
}

async function getDefinition(id) {
  return queryOne('SELECT * FROM workflow_definitions WHERE id = ?', [Number(id)])
}

function stagesOf(definition) {
  return parseJsonArray(definition.stages)
}

export async function getDefinitionFor(module, requestType, status = 'published') {
  return queryOne(
    `SELECT * FROM workflow_definitions
     WHERE module = ? AND request_type = ? AND status = ?
     ORDER BY version DESC, id DESC LIMIT 1`,
    [module, requestType, status],
  )
}

/**
 * Start a workflow: create the instance, pin the definition version and assign
 * stage 0. Returns { instance, definition }.
 */
export async function startWorkflow({ module, requestType, title, recordKind, recordId, initiatorId, departmentId, meta, conn }) {
  const definition = await getDefinitionFor(module, requestType)
  if (!definition) throw new Error(`No published workflow for ${module}:${requestType}`)
  const stages = stagesOf(definition)
  if (!stages || stages.length === 0) throw new Error('Workflow definition has no stages')

  const [ins] = await doQuery(
    conn,
    `INSERT INTO workflow_instances
       (definition_id, module, request_type, title, status, record_kind, record_id, initiator_id, owner_user_id, department_id, meta, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'in_progress', ?, ?, ?, 0, ?, ?, ?, ?)`,
    [definition.id, module, requestType, String(title || ''), recordKind, String(recordId), initiatorId, departmentId ?? null, JSON.stringify(meta ?? {}), utcNow(), utcNow()],
  )
  const instance = { id: Number(ins.insertId), definition_id: definition.id, module, request_type: requestType, title, status: 'in_progress', record_kind: recordKind, record_id: String(recordId), initiator_id: initiatorId, owner_user_id: initiatorId, department_id: departmentId, meta: meta ?? {} }
  await assignStage(conn, instance.id, 0)
  const [actions] = await doQuery(conn, 'SELECT * FROM workflow_actions WHERE instance_id = ?', [instance.id])
  return { instance, definition, actions: actions.map((a) => ({ ...a, instance_id: Number(a.instance_id), assigned_to_user_id: Number(a.assigned_to_user_id), stage: Number(a.stage) })) }
}

async function assignStage(conn, instanceId, stageIndex) {
  const [rows] = await doQuery(conn, 'SELECT * FROM workflow_instances WHERE id = ?', [instanceId])
  const instance = rows[0]
  if (!instance) throw new Error('Workflow instance not found')
  const definition = await getDefinition(instance.definition_id)
  const stages = stagesOf(definition)
  const stage = stages[stageIndex]
  if (!stage) {
    await doQuery(conn, "UPDATE workflow_instances SET status = 'completed', updated_at = ? WHERE id = ?", [utcNow(), instanceId])
    return
  }
  const resolvers = parseJsonArray(stage.resolvers || [])
  const approvers = new Set()
  for (const resolver of resolvers) {
    for (const id of await resolveApprover(instance.initiator_id, resolver)) {
      if (id) approvers.add(Number(id))
    }
  }
  const initiator = await getUserSnapshot(instance.initiator_id)
  const eligible = [...approvers].filter((id) => !isSelfApproval(initiator, id))
  if (eligible.length === 0) {
    throw new Error(`Self-approval blocked or no approver resolvable at stage "${stage.label}"`)
  }
  for (const id of eligible) {
    await doQuery(
      conn,
      `INSERT INTO workflow_actions
         (instance_id, stage, status, assigned_to_user_id, created_at)
       VALUES (?, ?, 'pending', ?, ?)`,
      [instanceId, stageIndex, id, utcNow()],
    )
    await notify([id], {
      type: 'workflow_assigned',
      entity: 'workflow_instance',
      entityId: instanceId,
      title: `Needs action — ${stage.label}`,
      body: `${instance.title}: your action is needed at stage "${stage.label}"`,
      link: linkFor(instance.record_kind, instance.record_id),
    })
  }
  await doQuery(
    conn,
    `UPDATE workflow_instances SET current_stage = ?, owner_user_id = ?, updated_at = ? WHERE id = ?`,
    [stageIndex, eligible[0], utcNow(), instanceId],
  )
}

function linkFor(recordKind, recordId) {
  const routes = {
    memo: `/memos/${recordId}`,
    memo_instance: `/approvals/${recordId}`,
    petty_cash_request: `/petty-cash/${recordId}`,
    stores_request: `/stores/${recordId}`,
    stores_shortage: `/stores/${recordId}`,
    leave_request: `/leave/${recordId}`,
    helpdesk_ticket: `/helpdesk/tickets/${recordId}`,
  }
  return routes[recordKind] || `/approvals/${recordId}`
}

/** List tasks assigned to a user (workflow inbox). */
export async function getMyTasks(userId) {
  const [rows] = await query(
    `SELECT DISTINCT w.id AS workflow_instance_id
     FROM workflow_actions a
     JOIN workflow_instances w ON w.id = a.instance_id
     WHERE a.status = 'pending' AND a.assigned_to_user_id = ?
       AND w.status = 'in_progress'
     ORDER BY a.created_at ASC, a.id ASC`,
    [userId],
  )
  const instanceIds = rows.map((r) => Number(r.workflow_instance_id))
  if (!instanceIds.length) return []
  const placeholders = instanceIds.map(() => '?').join(',')
  const [instances] = await query(`SELECT * FROM workflow_instances WHERE id IN (${placeholders})`, instanceIds)
  const instanceMap = new Map(instances.map((i) => [Number(i.id), i]))
  const [actions] = await query(
    `SELECT * FROM workflow_actions WHERE status = 'pending' AND assigned_to_user_id = ?`,
    [userId],
  )
  return actions
    .map((a) => ({ ...a, workflow_instance_id: Number(a.instance_id), instance: instanceMap.get(Number(a.instance_id)) }))
    .filter((a) => a.instance)
    .sort((a, b) => a.created_at < b.created_at ? -1 : 1)
}

export async function getInstanceView(instanceId, viewerId) {
  const instance = await queryOne('SELECT * FROM workflow_instances WHERE id = ?', [instanceId])
  if (!instance) throw new Error('Workflow instance not found')
  const definition = await getDefinition(instance.definition_id)
  const stages = stagesOf(definition)
  const [actions] = await query('SELECT * FROM workflow_actions WHERE instance_id = ? ORDER BY id', [instanceId])
  const userSnaps = new Map()
  for (const action of actions) {
    const snap = await getUserSnapshot(action.assigned_to_user_id)
    if (snap) userSnaps.set(action.assigned_to_user_id, snap)
    const actorSnap = action.acted_by_user_id ? await getUserSnapshot(action.acted_by_user_id) : null
    if (actorSnap) userSnaps.set(action.acted_by_user_id, actorSnap)
  }
  return {
    ...instance,
    definition: { ...definition, stages },
    actions: actions.map((a) => ({ ...a, actor: userSnaps.get(a.acted_by_user_id) })),
  }
}

/**
 * Act on a workflow action: approve | reject | return | reassign | forward.
 * Decisions are validated: pending status, assigned to actor, comments where
 * the definition requires them, no duplicate decisions.
 */
export async function actOnWorkflow(userId, actionId, decision, comment = '') {
  return tx(async (conn) => {
    const [rows] = await doQuery(conn, 'SELECT * FROM workflow_actions WHERE id = ? AND status = ?', [actionId, 'pending'])
    const action = rows[0]
    if (!action) throw new Error('Action not pending or not found')
    const snap = await getUserSnapshot(userId)
    if (!snap) throw new Error('User not found')
    if (Number(action.assigned_to_user_id) !== Number(userId)) {
      const error = new Error('Not assigned to this action')
      error.status = 403
      throw error
    }
    const instance = await getInstance(conn, action.instance_id)
    const definition = await getDefinition(instance.definition_id)
    const stages = stagesOf(definition)
    const stage = stages[action.stage]
    if (!stage) throw new Error('Stage missing')
    if (decision === 'approve' || decision === 'reject' || decision === 'return') {
      const required = (stage.required_comment === true && !comment.trim()) ||
        (decision === 'reject' && !comment.trim()) ||
        (decision === 'return' && !comment.trim())
      if (required) throw new Error('Comment is required for this decision')
      if (stage.allowedDecisions && !stage.allowedDecisions.includes(decision)) {
        throw new Error('Decision not allowed at this stage')
      }
    }
    // Record the decision (immutable action history).
    const statusMap = { approve: 'approved', reject: 'rejected', return: 'returned', forward: 'forwarded', cancel: 'cancelled' }
    const status = statusMap[decision]
    if (decision !== 'reassign') {
      await doQuery(
        conn,
        `UPDATE workflow_actions
         SET status = ?, acted_by_user_id = ?, decision = ?, comment = ?, acted_at = ?
         WHERE id = ?`,
        [status, userId, decision, String(comment || '').slice(0, 400), utcNow(), actionId],
      )
    }
    const before = { instance: { status: instance.status, current_stage: instance.current_stage } }
    if (decision === 'approve') {
      await advanceAfterDecision(conn, instance.id)
    } else if (decision === 'reject') {
      await doQuery(conn, "UPDATE workflow_instances SET status = 'rejected', updated_at = ? WHERE id = ?", [utcNow(), instance.id])
      await notify([instance.initiator_id], {
        type: 'workflow_rejected',
        entity: 'workflow_instance',
        entityId: instance.id,
        title: 'Request rejected',
        body: stage.label + (comment ? `: ${comment.slice(0, 100)}` : ''),
        link: linkFor(instance.record_kind, instance.record_id),
      })
    } else if (decision === 'return') {
      await doQuery(
        conn,
        `UPDATE workflow_instances
         SET status = 'in_progress', current_stage = ?, owner_user_id = ?, updated_at = ?
         WHERE id = ?`,
        [action.stage, action.assigned_to_user_id, utcNow(), instance.id],
      )
      await notify([instance.initiator_id], {
        type: 'workflow_returned',
        entity: 'workflow_instance',
        entityId: instance.id,
        title: 'Request returned for changes',
        body: stage.label + (comment ? `: ${comment.slice(0, 100)}` : ''),
        link: linkFor(instance.record_kind, instance.record_id),
      })
    } else if (decision === 'reassign') {
      await notify([action.assigned_to_user_id], {
        type: 'workflow_reassigned',
        entity: 'workflow_instance',
        entityId: instance.id,
        title: `Assigned to you — ${instance.title}`,
        body: stage.label,
        link: linkFor(instance.record_kind, instance.record_id),
      })
    } else if (decision === 'cancel') {
      await doQuery(conn, "UPDATE workflow_instances SET status = 'cancelled', updated_at = ? WHERE id = ?", [utcNow(), instance.id])
    }
    await runTerminalHooks(conn, instance.id, decision)
    await logAudit(userId, 'workflow_action', 'workflow_action', String(actionId), {
      ...before,
      after: { decision, comment: (comment || '').slice(0, 400) },
    })
    const [after] = await doQuery(conn, 'SELECT status, current_stage FROM workflow_instances WHERE id = ?', [instance.id])
    return { ok: true, instance_status: after ? after[0].status : instance.status, action_id: actionId, decision }
  })
}

async function getInstance(conn, id) {
  const [rows] = await doQuery(conn, 'SELECT * FROM workflow_instances WHERE id = ?', [id])
  if (!rows[0]) throw new Error('Workflow instance not found')
  return rows[0]
}

/** After an approve decision: advance to the next stage or complete. */
async function advanceAfterDecision(conn, instanceId) {
  const instance = await getInstance(conn, instanceId)
  const definition = await getDefinition(instance.definition_id)
  const stages = stagesOf(definition)
  const nextStage = instance.current_stage + 1
  const [actionRows] = await doQuery(
    conn,
    'SELECT * FROM workflow_actions WHERE instance_id = ? ORDER BY stage, id',
    [instanceId],
  )
  const current = actionRows.filter((a) => a.stage === instance.current_stage)
  const allDecided =
    current.length > 0 && current.every((a) => ['approved', 'rejected', 'returned'].includes(a.status))
  if (!allDecided) return
  if (nextStage >= stages.length) {
    await doQuery(conn, "UPDATE workflow_instances SET status = 'completed', updated_at = ? WHERE id = ?", [utcNow(), instanceId])
    return
  }
  await assignStage(conn, instanceId, nextStage)
}

/** Reassign a pending action to another user. */
export async function reassignAction(userId, actionId, newAssigneeId) {
  return tx(async (conn) => {
    const [rows] = await doQuery(conn, 'SELECT * FROM workflow_actions WHERE id = ?', [actionId])
    const action = rows[0]
    if (!action) throw new Error('Action not found')
    if (action.status !== 'pending') throw new Error('Action is not pending')
    const instance = await getInstance(conn, action.instance_id)
    if (instance.status !== 'in_progress') throw new Error('Workflow is not active')
    const snap = await getUserSnapshot(userId)
    // Only authorized approvers / assigned users can reassign (configurable).
    const canReassign = snap && (hasRoleAssignments(snap, 'HOD') || hasRoleAssignments(snap, 'Finance') || snap.id === instance.owner_user_id || await hasApprovePermission(snap))
    if (!canReassign) {
      const error = new Error('Not authorized to reassign')
      error.status = 403
      throw error
    }
    await doQuery(conn, 'UPDATE workflow_actions SET assigned_to_user_id = ? WHERE id = ?', [newAssigneeId, actionId])
    await doQuery(conn, 'UPDATE workflow_instances SET owner_user_id = ? WHERE id = ?', [newAssigneeId, instance.id])
    await notify([newAssigneeId], {
      type: 'workflow_reassigned',
      entity: 'workflow_instance',
      entityId: instance.id,
      title: `Reassigned — ${instance.title}`,
      body: 'You were reassigned to this approval.',
      link: linkFor(instance.record_kind, instance.record_id),
    })
    await logAudit(userId, 'workflow_reassign', 'workflow_action', String(actionId), { after: { assigned_to: newAssigneeId } })
    return { ok: true }
  })
}

async function hasRoleAssignments(snap, name) {
  return snap.roles.some((r) => r.name === name)
}

async function hasApprovePermission(snap) {
  return userPermissions(snap.id).then((perms) => perms.some((p) => p.action === 'approve'))
}

export { getMyTasks as getApprovalInbox }

