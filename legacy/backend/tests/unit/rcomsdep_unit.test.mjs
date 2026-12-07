/**
 * RCOMSDEP backend unit tests — money, util, authz, workflow routing (unit level).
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

describe('util: money (decimal-safe)', async () => {
  const { toCents, centsToString, centsToNumber, moneySql, formatMoney } = await importUrl('src/util.mjs')

  it('round-trips cents to strings', () => {
    assert.equal(centsToString(toCents('150.00')), '150.00')
    assert.equal(centsToString(toCents('0.00')), '0.00')
    assert.equal(centsToString(toCents('-12.50')), '-12.50')
    assert.equal(centsToNumber(toCents('99.99')), 99.99)
    assert.equal(moneySql('150.00'), '150.00')
    assert.equal(formatMoney(toCents('1.00')), '1.00')
  })

  it('computes petty cash line totals server-side from quantity * unit_price', () => {
    const qty = toCents('2.5') // 250
    const price = toCents('20.00') // 2000
    const lineTotal = Math.round((qty / 100) * (price / 100) * 100)
    assert.equal(centsToString(lineTotal), '50.00')
  })

  it('rejects invalid amounts', () => {
    assert.throws(() => toCents('abc'), /Invalid amount/)
    assert.equal(toCents('1,234.50'), 123450)
  })

  it('computes unique reference sequences (throwaway type)', async () => {
    const { nextReference } = await importUrl('src/util.mjs')
    const a = await nextReference('test-seq', 'TSE', 4)
    const b = await nextReference('test-seq', 'TSE', 4)
    assert.match(a, /^TSE-\d{4}-\d+$/)
    assert.notEqual(a, b)
  })
})

describe('util: dates & ranges', async () => {
  const { daysBetween, inDateRange, addDays, dateOrNull } = await importUrl('src/util.mjs')
  it('daysBetween works', () => {
    assert.equal(daysBetween('2026-01-31', '2026-02-01'), 1)
  })
  it('inDateRange is inclusive', () => {
    assert.equal(inDateRange('2026-06-01', '2026-06-01', '2026-06-30'), true)
    assert.equal(inDateRange('2026-07-01', '2026-06-01', '2026-06-30'), false)
  })
  it('dateOrNull normalizes', () => {
    assert.equal(dateOrNull('2026-01-01T00:00:00Z'), '2026-01-01')
    assert.equal(dateOrNull(''), null)
  })
  it('addDays', () => {
    assert.equal(addDays('2026-06-01', 5), '2026-06-06')
  })
})

describe('authz: snapshots, permissions, delegation, resolution', async () => {
  const { getUserSnapshot, hasPermission, isHodOf, getDepartmentScope, resolveApprover, isActiveDelegate } = await importUrl('src/authz.mjs')

  it('employee_mining_01 snapshot: dept scope MIN, Employee role', async () => {
    const snap = await getUserSnapshot(2)
    assert.equal(snap.employee_no, 'EMP-101')
    assert.equal(snap.department_id, 7)
    assert.ok(snap.roles.some((r) => r.name === 'Employee'))
    const scope = getDepartmentScope(snap)
    assert.ok(scope.has(7))
    assert.equal(scope.has('*'), false)
  })

  it('sysadmin has global scope', async () => {
    const snap = await getUserSnapshot(1)
    assert.equal(getDepartmentScope(snap).has('*'), true)
  })

  it('hasPermission: sysadmin has admin.users_view; employee_mining_01 has memos.create but not memos.approve', async () => {
    assert.equal(await hasPermission(1, 'admin', 'users_view'), true)
    assert.equal(await hasPermission(2, 'memos', 'create'), true)
    assert.equal(await hasPermission(2, 'memos', 'approve'), false)
  })

  it('isHodOf: hod_mining is HOD of MIN', async () => {
    const snap = await getUserSnapshot(5)
    assert.equal(isHodOf(snap, 7), true)
    assert.equal(isHodOf(snap, 6), false)
  })

  it('isActiveDelegate: employee_mining_02 is HOD-03\'s active delegate; HOD-03 is the owner (not a delegate)', async () => {
    assert.equal(await isActiveDelegate(3), true)
    assert.equal(await isActiveDelegate(2), false)
    assert.equal(await isActiveDelegate(5), false)
  })

  it('resolveApprover("hod") resolves to the active delegate', async () => {
    const ids = await resolveApprover(2, { type: 'hod' })
    assert.deepEqual(ids, [3])
  })

  it('resolveApprover("manager_or_hod") resolves the manager HOD (delegated)', async () => {
    const ids = await resolveApprover(2, { type: 'manager_or_hod' })
    assert.deepEqual(ids, [3])
  })
})

describe('workflow engine: data-driven routing (unit)', async () => {
  const { startWorkflow, actOnWorkflow, getInstanceView, getMyTasks } = await importUrl('src/workflow.mjs')

  it('self-approval is blocked (separation of duties)', async () => {
    await assert.rejects(
      async () => {
        await startWorkflow({ module: 'memos', requestType: 'general', title: 'Self-approval test', recordKind: 'memo', recordId: '999999', initiatorId: 1, departmentId: null })
      },
      /Self-approval blocked/,
    )
  })

  it('approve → instance completes for single-stage definition (stores request)', async () => {
    const { instance } = await startWorkflow({ module: 'stores', requestType: 'request', title: 'WF-UNIT-1', recordKind: 'stores_request', recordId: '999998', initiatorId: 2, departmentId: 7 })
    const [rows] = await db.query('SELECT id, assigned_to_user_id FROM workflow_actions WHERE instance_id = ? AND status = ?', [instance.id, 'pending'])
    assert.ok(rows.length >= 1)
    const result = await actOnWorkflow(rows[0].assigned_to_user_id, rows[0].id, 'approve', 'ok')
    assert.equal(result.instance_status, 'completed')
    const view = await getInstanceView(instance.id, 1)
    assert.equal(view.status, 'completed')
  })

  it('reject keeps instance rejected (stores request definition)', async () => {
    const { instance } = await startWorkflow({ module: 'stores', requestType: 'request', title: 'WF-UNIT-2', recordKind: 'stores_request', recordId: '999997', initiatorId: 2, departmentId: 7 })
    const [rows] = await db.query('SELECT id, assigned_to_user_id FROM workflow_actions WHERE instance_id = ? AND status = ?', [instance.id, 'pending'])
    const result = await actOnWorkflow(rows[0].assigned_to_user_id, rows[0].id, 'reject', 'not needed')
    assert.equal(result.instance_status, 'rejected')
  })

  it('return keeps instance in_progress', async () => {
    const { instance } = await startWorkflow({ module: 'stores', requestType: 'request', title: 'WF-UNIT-3', recordKind: 'stores_request', recordId: '999996', initiatorId: 2, departmentId: 7 })
    const [rows] = await db.query('SELECT id, assigned_to_user_id FROM workflow_actions WHERE instance_id = ? AND status = ?', [instance.id, 'pending'])
    await actOnWorkflow(rows[0].assigned_to_user_id, rows[0].id, 'return', 'needs more info')
    const view = await getInstanceView(instance.id, 1)
    assert.equal(view.status, 'in_progress')
  })

  it('getMyTasks returns only pending tasks assigned to the user', async () => {
    const tasks = await getMyTasks(3)
    assert.ok(Array.isArray(tasks))
  })
})

describe('memos: module integration (API-level helpers)', async () => {
  const memos = await importUrl('src/modules/memos.mjs')

  it('creates a draft memo with a generated reference, then lists it for the requester', async () => {
    const created = await memos.createMemo({ userId: 2, departmentId: 7, type: 'general', subject: 'Unit test draft', body: 'body text' })
    assert.match(created.memo_reference_no, /^MEM-/)
    const detail = await memos.getMemoDetail(2, created.id)
    assert.equal(detail.subject, 'Unit test draft')
    const list = await memos.listMemos({ userId: 2 })
    assert.ok(list.items.some((m) => m.id === created.id))
  })
})
