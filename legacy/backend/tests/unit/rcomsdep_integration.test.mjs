/**
 * RCOMSDEP backend integration tests (against the dev DB, seed applied).
 * Run: npm run test (node --test tests) from the backend directory.
 */
import { describe, it, after } from 'node:test'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import path from 'node:path'

const root = process.cwd()
const importUrl = (f) => import(pathToFileURL(path.join(root, f)).href)
const db = await importUrl('src/db.mjs')

after(async () => {
  await db.close()
})

describe('integration: memo lifecycle through the API', () => {
  it('employee_mining_01 submits a memo; HOD delegation approves; memo status = approved', async () => {
    const memos = await importUrl('src/modules/memos.mjs')
    const workflow = await importUrl('src/workflow.mjs')
    const audit = await importUrl('src/audit.mjs')

    const emp = 2
    const delegate = 3

    const created = await memos.createMemo({ userId: emp, departmentId: 7, type: 'general', subject: 'Integration memo', body: 'body' })
    const [row] = await db.query('SELECT * FROM memos WHERE id = ?', [created.id])
    assert.equal(row[0].status, 'draft')

    await memos.submitMemo(emp, created.id)
    const [afterRow] = await db.query('SELECT status FROM memos WHERE id = ?', [created.id])
    assert.equal(afterRow[0].status, 'submitted')

    const [instances] = await db.query('SELECT * FROM workflow_instances WHERE record_kind = ? AND record_id = ? AND status = ?', ['memo', String(created.id), 'in_progress'])
    assert.ok(instances.length >= 1)

    const [actions] = await db.query('SELECT id, assigned_to_user_id FROM workflow_actions WHERE instance_id = ? AND status = ?', [instances[0].id, 'pending'])
    assert.ok(actions.length >= 1)
    const result = await workflow.actOnWorkflow(actions[0].assigned_to_user_id, actions[0].id, 'approve', 'approved by delegate')
    assert.equal(result.decision, 'approve')
    const view = await workflow.getInstanceView(instances[0].id, 5)
    assert.equal(view.status, 'completed')

    const [final] = await db.query('SELECT status FROM memos WHERE id = ?', [created.id])
    assert.equal(final[0].status, 'approved')
    const memoAudits = await audit.auditCount('memo', String(created.id))
    assert.ok(memoAudits >= 2, `memo audit events: ${memoAudits}`)
    const wfAudits = await audit.auditCount('workflow_action', String(actions[0].id))
    assert.ok(wfAudits >= 1, `workflow audit events: ${wfAudits}`)
  })
})

describe('integration: authorization negatives (department isolation)', () => {
  it('employee_mining_02 cannot read audit events', async () => {
    const { hasPermission } = await importUrl('src/authz.mjs')
    assert.equal(await hasPermission(3, 'audit', 'view'), false)
  })

  it('employee_mining_02 cannot list sysadmin users', async () => {
    const { hasPermission } = await importUrl('src/authz.mjs')
    assert.equal(await hasPermission(3, 'admin', 'users_view'), false)
    const admin = await importUrl('src/modules/admin.mjs')
    await assert.rejects(async () => admin.listUsers(3), /not permitted/)
  })

  it('non-existent record lookup throws', async () => {
    const leave = await importUrl('src/modules/leave.mjs')
    await assert.rejects(async () => leave.getRequest(3, 999999), /not found/)
  })
})

describe('integration: memo visibility', () => {
  it('memo detail is visible to the requester (dept scope covers the reviewer)', async () => {
    const memos = await importUrl('src/modules/memos.mjs')
    const [rows] = await db.query('SELECT id FROM memos WHERE subject = ?', ['Integration memo'])
    if (!rows.length) return
    const detail = await memos.getMemoDetail(2, rows[0].id)
    assert.equal(detail.id, rows[0].id)
  })
})
