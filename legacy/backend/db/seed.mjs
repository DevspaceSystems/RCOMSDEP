/**
 * RCOMSDEP seed — synthetic data only (PRD v0.2 §14, playbook §6).
 * Seeds: eight operational departments + Management oversight, roles/permissions,
 * users, delegations, reference data, reference sequences, and a handful of
 * sample records so dashboards are populated.
 *
 * Usage: node db/seed.mjs  (expects migrations applied)
 */
import { hashPassword } from '../src/auth.mjs'
import { query, queryOne, tx } from '../src/db.mjs'
import { startWorkflow, actOnWorkflow } from '../src/workflow.mjs'
import { nextReference, utcNow, formatMoney, moneySql, sumLineItems } from '../src/util.mjs'

const password = 'Password123!'
const now = utcNow()

function pw() {
  return hashPassword(password)
}

async function insertDepartments() {
  const depts = [
    ['MAN', 'Management', null, 'oversight', 1, null],
    ['ADM', 'Administration', 0, 'operational', 1, 'MAN'],
    ['FIN', 'Finance', 0, 'operational', 1, 'MAN'],
    ['IT', 'IT', 0, 'operational', 1, 'MAN'],
    ['HRS', 'Human Resources', 0, 'operational', 1, 'MAN'],
    ['REC', 'Reclamation', 0, 'operational', 1, 'MAN'],
    ['MIN', 'Mining', 0, 'operational', 1, 'MAN'],
    ['PRO', 'Procurement', 0, 'operational', 1, 'MAN'],
    ['STO', 'Stores', 0, 'operational', 1, 'MAN'],
  ]
  for (const [code, name, headId, type, active, parentCode] of depts) {
    await query(
      'INSERT INTO departments (name, code, head_user_id, parent_department_id, department_type, active) VALUES (?, ?, ?, NULL, ?, ?)',
      [name, code, headId, type, active],
    )
    if (parentCode) {
      await query(
        'UPDATE departments SET parent_department_id = (SELECT id FROM departments WHERE code = ?) WHERE code = ?',
        [parentCode, code],
      )
    }
  }
}

const jobTitles = {
  SystemAdministrator: 'System Administrator',
  Employee: 'Employee',
  HOD: 'Head of Department',
  Finance: 'Finance Officer',
  'IT Support': 'IT Officer',
  'Front Desk': 'Front Desk Officer',
  Admin: 'Administration Officer',
  Procurement: 'Procurement Officer',
  Stores: 'Stores Officer',
  HR: 'HR Officer',
  Management: 'Management Viewer',
}

async function insertRolesAndPermissions() {
  const roles = [
    ['SystemAdministrator', 'Platform configuration (users, departments, roles, workflows, audit).', 'platform'],
    ['Admin', 'Administration Department administration (admin console, audit viewer).', 'functional'],
    ['Employee', 'Employee base role — memos, petty cash, helpdesk, leave, documents, staff hub, appraisals.', 'operational'],
    ['Front Desk', 'Incoming correspondence intake (functional role under Administration).', 'functional'],
    ['HOD', 'Head of Department — approves team work; scoped to the department grant.', 'operational'],
    ['IT Support', 'IT Department — manages the IT helpdesk queue.', 'operational'],
    ['Finance', 'Finance Department — petty cash, procurement review, disbursement recording.', 'operational'],
    ['Procurement', 'Procurement Department — sourcing, purchases, supplier records.', 'operational'],
    ['Stores', 'Stores Department — stock check, receipt, issue, fulfilment.', 'operational'],
    ['HR', 'HR Department — appraisal cycles, leave management, confidential HR records.', 'operational'],
    ['Management', 'Management oversight role — reports and assigned approvals.', 'oversight'],
  ]
  for (const [name, description, category] of roles) {
    await query('INSERT INTO roles (name, description, category) VALUES (?, ?, ?)', [name, description, category])
  }

  const perms = [
    ['dashboard', 'view', 'module'],
    ['memos', 'read', 'module'], ['memos', 'create', 'module'], ['memos', 'edit_draft', 'module'],
    ['memos', 'submit', 'module'], ['memos', 'approve', 'module'], ['memos', 'reject', 'module'],
    ['memos', 'return', 'module'], ['memos', 'reassign', 'module'], ['memos', 'manage', 'module'],
    ['workflows', 'inbox', 'module'], ['workflows', 'approve', 'module'], ['workflows', 'reject', 'module'],
    ['workflows', 'return', 'module'], ['workflows', 'reassign', 'module'], ['workflows', 'cancel', 'module'],
    ['pettycash', 'read', 'module'], ['pettycash', 'create', 'module'], ['pettycash', 'approve', 'module'],
    ['pettycash', 'return', 'module'], ['pettycash', 'reject', 'module'], ['pettycash', 'manage', 'module'],
    ['stores', 'view', 'module'], ['stores', 'request', 'module'], ['stores', 'approve', 'module'],
    ['stores', 'reserve', 'module'], ['stores', 'issue', 'module'], ['stores', 'receive', 'module'],
    ['stores', 'manage', 'module'],
    ['procurement', 'view', 'module'], ['procurement', 'create_task', 'module'], ['procurement', 'review', 'module'],
    ['procurement', 'order', 'module'], ['procurement', 'approve', 'module'], ['procurement', 'manage', 'module'],
    ['correspondence', 'view', 'module'], ['correspondence', 'register', 'module'], ['correspondence', 'create', 'module'],
    ['correspondence', 'manage', 'module'], ['correspondence', 'send', 'module'], ['correspondence', 'read_confidential', 'module'],
    ['helpdesk', 'create', 'module'], ['helpdesk', 'read_own', 'module'], ['helpdesk', 'view_queue', 'module'],
    ['helpdesk', 'assign', 'module'], ['helpdesk', 'update', 'module'], ['helpdesk', 'manage', 'module'],
    ['leave', 'apply', 'module'], ['leave', 'read_own', 'module'], ['leave', 'view_queue', 'module'],
    ['leave', 'approve', 'module'], ['leave', 'manage', 'module'],
    ['documents', 'list', 'module'], ['documents', 'upload', 'module'], ['documents', 'preview', 'module'],
    ['documents', 'download', 'module'], ['documents', 'edit', 'module'], ['documents', 'share', 'module'],
    ['documents', 'manage', 'module'], ['documents', 'view_confidential', 'module'],
    ['staffhub', 'read', 'module'], ['staffhub', 'post', 'module'], ['staffhub', 'post_department', 'module'],
    ['staffhub', 'pin', 'module'], ['staffhub', 'comment', 'module'], ['staffhub', 'moderate', 'module'],
    ['appraisal', 'self_assess', 'module'], ['appraisal', 'manager_assess', 'module'],
    ['appraisal', 'read_own', 'module'], ['appraisal', 'view_others', 'module'],
    ['appraisal', 'open_cycle', 'module'], ['appraisal', 'close_cycle', 'module'],
    ['search', 'use', 'module'],
    ['notifications', 'read', 'module'], ['notifications', 'manage', 'module'],
    ['audit', 'view', 'module'],
    ['admin', 'users_view', 'module'], ['admin', 'users_manage', 'module'], ['admin', 'departments_manage', 'module'],
    ['admin', 'roles_manage', 'module'], ['admin', 'workflows_manage', 'module'], ['admin', 'reference_manage', 'module'],
    ['management', 'view_reports', 'module'],
    ['projects', 'view', 'module'], ['projects', 'create', 'module'], ['projects', 'edit', 'module'],
  ]
  for (const [resource, action, scope] of perms) {
    await query('INSERT INTO permissions (resource, action, scope, name, description) VALUES (?, ?, ?, ?, ?)', [
      resource, action, scope, `${resource}.${action}`, `${resource}: ${action} (${scope})`,
    ])
  }

  const rolePermissions = {
    SystemAdministrator: [
      ['admin', 'users_view'], ['admin', 'users_manage'], ['admin', 'departments_manage'],
      ['admin', 'roles_manage'], ['admin', 'workflows_manage'], ['admin', 'reference_manage'],
      ['audit', 'view'], ['notifications', 'manage'], ['dashboard', 'view'], ['search', 'use'],
      ['projects', 'view'],
    ],
    Admin: [
      ['admin', 'users_view'], ['admin', 'users_manage'], ['admin', 'departments_manage'],
      ['admin', 'roles_manage'], ['admin', 'workflows_manage'], ['admin', 'reference_manage'],
      ['audit', 'view'], ['notifications', 'manage'], ['dashboard', 'view'], ['search', 'use'],
      ['memos', 'read'], ['memos', 'view'],
      ['projects', 'view'],
    ],
    Employee: [
      ['memos', 'read'], ['memos', 'create'], ['memos', 'edit_draft'], ['memos', 'submit'],
      ['workflows', 'inbox'],
      ['pettycash', 'read'], ['pettycash', 'create'],
      ['helpdesk', 'create'], ['helpdesk', 'read_own'],
      ['leave', 'apply'], ['leave', 'read_own'],
      ['stores', 'view'], ['stores', 'request'],
      ['projects', 'view'], ['projects', 'create'], ['projects', 'edit'],
      ['documents', 'list'], ['documents', 'upload'], ['documents', 'preview'], ['documents', 'download'],
      ['staffhub', 'read'], ['staffhub', 'post'], ['staffhub', 'comment'],
      ['appraisal', 'self_assess'], ['appraisal', 'read_own'],
      ['dashboard', 'view'], ['notifications', 'read'], ['notifications', 'manage'], ['search', 'use'],
    ],
    'Front Desk': [
      ['memos', 'read'], ['memos', 'create'], ['memos', 'edit_draft'], ['memos', 'submit'],
      ['documents', 'upload'], ['documents', 'list'], ['staffhub', 'read'],
      ['projects', 'view'],
    ],
    HOD: [
      ['memos', 'approve'], ['memos', 'reject'], ['memos', 'return'], ['memos', 'reassign'],
      ['pettycash', 'approve'], ['pettycash', 'return'], ['pettycash', 'reject'],
      ['leave', 'view_queue'], ['leave', 'approve'], ['leave', 'manage'],
      ['helpdesk', 'view_queue'], ['helpdesk', 'assign'], ['helpdesk', 'update'],
      ['stores', 'view'], ['stores', 'approve'], ['stores', 'reserve'],
      ['procurement', 'review'], ['procurement', 'view'],
      ['appraisal', 'view_others'],
      ['correspondence', 'view'], ['correspondence', 'manage'],
      ['staffhub', 'post_department'], ['staffhub', 'moderate'],
      ['dashboard', 'view'], ['workflows', 'inbox'],
      ['projects', 'view'], ['projects', 'create'], ['projects', 'edit'],
    ],
    'IT Support': [
      ['helpdesk', 'create'], ['helpdesk', 'read_own'], ['helpdesk', 'view_queue'],
      ['helpdesk', 'assign'], ['helpdesk', 'update'],
      ['memos', 'read'], ['memos', 'create'], ['memos', 'submit'],
      ['dashboard', 'view'],
      ['projects', 'view'],
    ],
    Finance: [
      ['pettycash', 'approve'], ['pettycash', 'return'], ['pettycash', 'reject'],
      ['pettycash', 'manage'], ['pettycash', 'read'],
      ['procurement', 'review'], ['procurement', 'view'],
      ['correspondence', 'read_confidential'],
      ['memos', 'read'], ['memos', 'approve'],
      ['dashboard', 'view'],
      ['projects', 'view'],
    ],
    Procurement: [
      ['procurement', 'view'], ['procurement', 'create_task'], ['procurement', 'order'],
      ['procurement', 'approve'], ['procurement', 'review'], ['procurement', 'manage'],
      ['stores', 'view'],
      ['dashboard', 'view'],
      ['projects', 'view'],
    ],
    Stores: [
      ['stores', 'view'], ['stores', 'request'], ['stores', 'approve'], ['stores', 'reserve'],
      ['stores', 'issue'], ['stores', 'receive'], ['stores', 'manage'],
      ['procurement', 'view'],
      ['dashboard', 'view'],
      ['projects', 'view'],
    ],
    HR: [
      ['leave', 'view_queue'], ['leave', 'manage'],
      ['appraisal', 'open_cycle'], ['appraisal', 'close_cycle'], ['appraisal', 'view_others'],
      ['correspondence', 'view'], ['correspondence', 'read_confidential'],
      ['staffhub', 'moderate'],
      ['documents', 'view_confidential'],
      ['dashboard', 'view'],
      ['projects', 'view'],
    ],
    Management: [
      ['management', 'view_reports'],
      ['memos', 'read'], ['memos', 'approve'],
      ['workflows', 'inbox'], ['procurement', 'review'], ['correspondence', 'view'],
      ['projects', 'view'], ['projects', 'create'], ['projects', 'edit'],
      ['dashboard', 'view'],
    ],
  }

  for (const [roleName, perms] of Object.entries(rolePermissions)) {
    const role = await queryOne('SELECT id FROM roles WHERE name = ?', [roleName])
    for (const [resource, action] of perms) {
      const [perm] = await query('SELECT id FROM permissions WHERE resource = ? AND action = ? AND scope = ? LIMIT 1', [resource, action, 'module'])
      if (!perm) continue
      await query('INSERT IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)', [role.id, perm.id])
    }
  }
}

async function insertUsers() {
  const users = [
    ['SYS-001', 'Obi', 'Ejike', 'sysadmin@rcs.example', null, null, 'SystemAdministrator'],
    ['EMP-101', 'Uche', 'Ogbonna', 'employee_mining_01@rcs.example', 'MIN', 'HOD-03', 'Employee'],
    ['EMP-102', 'Chijioke', 'Okafor', 'employee_mining_02@rcs.example', 'MIN', 'HOD-03', 'Employee'],
    ['EMP-201', 'Amina', 'Babatunde', 'employee_reclaim_01@rcs.example', 'REC', 'HOD-05', 'Employee'],
    ['HOD-03', 'Ese', 'Udoh', 'hod_mining@rcs.example', 'MIN', null, 'HOD'],
    ['HOD-05', 'Olatunde', 'Adebayo', 'hod_reclaim@rcs.example', 'REC', null, 'HOD'],
    ['FIN-01', 'Nneka', 'Eze', 'finance_officer@rcs.example', 'FIN', null, 'Finance'],
    ['ITO-01', 'Chidera', 'Nwachukwu', 'it_officer@rcs.example', 'IT', null, 'IT Support'],
    ['FD-01', 'Marvelous', 'Nwankwo', 'front_desk@rcs.example', 'ADM', null, 'Front Desk'],
    ['ADM-01', 'Bamidele', 'Okafor', 'admin_officer@rcs.example', 'ADM', null, 'Admin'],
    ['PRO-01', 'Ngozi', 'Adepo', 'procurement_officer@rcs.example', 'PRO', null, 'Procurement'],
    ['STO-01', 'Ifeanyi', 'Nnamdi', 'stores_officer@rcs.example', 'STO', null, 'Stores'],
    ['HR-01', 'Adaeze', 'Iheme', 'hr_officer@rcs.example', 'HRS', null, 'HR'],
    ['MGT-01', 'Chiamaka', 'Obi', 'management_viewer@rcs.example', null, null, 'Management'],
  ]
  const byEmployeeNo = {}
  for (const [employeeNo, first, last, email, deptCode, managerEmployeeNo, roleName] of users) {
    const dept = deptCode ? await queryOne('SELECT id FROM departments WHERE code = ?', [deptCode]) : null
    const res = await query(
      `INSERT INTO users (employee_no, password_hash, first_name, last_name, work_email, job_title, department_id, employment_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'active')`,
      [employeeNo, pw(), first, last, email, jobTitles[roleName] || '', dept ? dept.id : null],
    )
    byEmployeeNo[employeeNo] = Number(res.insertId)
  }

  // Managers resolve to the HOD employee ids (seed runs after users exist).
  const managerIds = {
    'EMP-101': byEmployeeNo['HOD-03'],
    'EMP-102': byEmployeeNo['HOD-03'],
    'EMP-201': byEmployeeNo['HOD-05'],
  }
  for (const [employeeNo, managerId] of Object.entries(managerIds)) {
    await query('UPDATE users SET manager_id = ? WHERE employee_no = ?', [managerId, employeeNo])
  }

  const roleIds = {}
  for (const name of ['SystemAdministrator', 'Admin', 'Employee', 'Front Desk', 'HOD', 'IT Support', 'Finance', 'Procurement', 'Stores', 'HR', 'Management']) {
    const row = await queryOne('SELECT id FROM roles WHERE name = ?', [name])
    roleIds[name] = Number(row.id)
  }

  const grants = [
    ['SYS-001', ['SystemAdministrator'], null, 1],
    ['EMP-101', ['Employee'], 'MIN', 1],
    ['EMP-102', ['Employee'], 'MIN', 1],
    ['EMP-201', ['Employee'], 'REC', 1],
    ['HOD-03', ['Employee', 'HOD'], 'MIN', 1],
    ['HOD-05', ['Employee', 'HOD'], 'REC', 1],
    ['FIN-01', ['Employee', 'Finance'], 'FIN', 1],
    ['ITO-01', ['Employee', 'IT Support'], 'IT', 1],
    ['FD-01', ['Employee', 'Front Desk'], 'ADM', 1],
    ['ADM-01', ['Employee', 'Admin'], 'ADM', 1],
    ['PRO-01', ['Employee', 'Procurement'], 'PRO', 1],
    ['STO-01', ['Employee', 'Stores'], 'STO', 1],
    ['HR-01', ['Employee', 'HR'], 'HRS', 1],
    ['MGT-01', ['Employee', 'Management'], null, 1],
  ]
  for (const [employeeNo, roleNames, deptCode, isPrimary] of grants) {
    const userId = byEmployeeNo[employeeNo]
    for (let i = 0; i < roleNames.length; i++) {
      const roleName = roleNames[i]
      const roleId = roleIds[roleName]
      await query(
        `INSERT INTO user_role_assignments (user_id, role_id, effective_from, is_primary) VALUES (?, ?, '2000-01-01', ?)`,
        [userId, roleId, i === 0 ? 1 : 0],
      )
      if (deptCode && (roleName === 'Employee' || roleName === 'HOD')) {
        const dept = await queryOne('SELECT id FROM departments WHERE code = ?', [deptCode])
        await query(
          `INSERT INTO role_grants (user_id, role_id, scope_type, scope_value) VALUES (?, ?, 'department', ?)`,
          [userId, roleId, String(dept.id)],
        )
      }
    }
    // Global scope grants for platform/oversight roles.
    if (roleNames.includes('SystemAdministrator')) {
      await query(`INSERT INTO role_grants (user_id, role_id, scope_type, scope_value) VALUES (?, ?, 'global', NULL)`, [byEmployeeNo[employeeNo], roleIds.SystemAdministrator])
    }
    if (roleNames.includes('Management')) {
      await query(`INSERT INTO role_grants (user_id, role_id, scope_type, scope_value) VALUES (?, ?, 'global', NULL)`, [byEmployeeNo[employeeNo], roleIds.Management])
    }
  }

  // Delegation: HOD Mining delegates HOD approvals to employee_mining_02 during 2026.
  await query(
    `INSERT INTO delegations (owner_user_id, delegate_user_id, action_scope, scope_description, starts_at, ends_at, reason)
     VALUES (?, ?, '["hod"]', 'HOD Approvals', '2026-01-01 00:00:00', NULL, 'Temporary delegation for the 2026 fiscal year')`,
    [byEmployeeNo['HOD-03'], byEmployeeNo['EMP-102']],
  )

  const headUpdates = [
    ['MAN', byEmployeeNo['MGT-01']],
    ['ADM', byEmployeeNo['FD-01']],
    ['FIN', byEmployeeNo['FIN-01']],
    ['IT', byEmployeeNo['ITO-01']],
    ['HRS', byEmployeeNo['HR-01']],
    ['REC', byEmployeeNo['HOD-05']],
    ['MIN', byEmployeeNo['HOD-03']],
    ['PRO', byEmployeeNo['PRO-01']],
    ['STO', byEmployeeNo['STO-01']],
  ]
  for (const [code, headId] of headUpdates) {
    await query('UPDATE departments SET head_user_id = ? WHERE code = ?', [headId, code])
  }

  return byEmployeeNo
}

async function insertReferenceData() {
  const data = [
    ['memo_types', 'General', { name: 'General', description: 'Operational memo — employee to line manager/HOD; team closure.' }],
    ['memo_types', 'Purchase', { name: 'Application/service purchase', description: 'Goods/services purchase route — line manager, Finance, procurement.' }],
    ['memo_types', 'Petty cash', { name: 'Petty cash related', description: 'Cash request route — HOD then Finance review and processing.' }],
    ['memo_types', 'Announcement', { name: 'Announcement', description: 'Organization-wide announcements — moderated, pinning available.' }],
    ['memo_types', 'Technical', { name: 'IT technical review', description: 'IT review for asset/service requests.' }],
    ['ticket_categories', 'General', { name: 'General', description: 'General support.' }],
    ['ticket_categories', 'Software', { name: 'Software', description: 'Software issues.' }],
    ['ticket_categories', 'Hardware', { name: 'Hardware', description: 'Hardware issues.' }],
    ['ticket_categories', 'Network', { name: 'Network', description: 'Network/connectivity.' }],
    ['ticket_categories', 'Access', { name: 'Access', description: 'Access / account issues.' }],
    ['ticket_categories', 'Facilities', { name: 'Facilities', description: 'Facilities/supplies.' }],
    ['correspondence_classifications', 'Public', { name: 'Public', description: 'Public correspondence — visible broadly.' }],
    ['correspondence_classifications', 'Internal', { name: 'Internal', description: 'Internal memo between departments.' }],
    ['correspondence_classifications', 'Confidential', { name: 'Confidential', description: 'Confidential — restricted access.' }],
    ['stock_units', 'Each', { name: 'Each', description: 'Single item.' }],
    ['stock_units', 'Pieces', { name: 'Pieces', description: 'Small pieces.' }],
    ['stock_units', 'Cartons', { name: 'Cartons', description: 'Cartons.' }],
    ['stock_units', 'Boxes', { name: 'Boxes', description: 'Boxes.' }],
    ['leave_types', 'Annual Leave', { name: 'Annual Leave', description: 'Paid annual leave.' }],
    ['leave_types', 'Sick Leave', { name: 'Sick Leave', description: 'Sick leave.' }],
    ['leave_types', 'Maternity Leave', { name: 'Maternity Leave', description: 'Maternity leave.' }],
    ['leave_types', 'Unpaid Leave', { name: 'Unpaid Leave', description: 'Unpaid leave.' }],
  ]
  for (const [category, name, value] of data) {
    await query('INSERT IGNORE INTO reference_data (category, name, value) VALUES (?, ?, ?)', [category, name, JSON.stringify(value)])
  }

  const sequences = [
    ['memo', 'MEM', 4], ['petty_cash_request', 'PC', 4], ['stores_request', 'STO', 4],
    ['procurement_task', 'PRM', 4], ['helpdesk_ticket', 'ITK', 4], ['leave_request', 'LEV', 4],
    ['correspondence', 'COR', 4],
  ]
  for (const [type, prefix, pad] of sequences) {
    await query('INSERT IGNORE INTO reference_sequences (type, prefix, last_value, zero_pad) VALUES (?, ?, 0, ?)', [type, prefix, pad])
  }
  const bump = async (type, n) => {
    await query('UPDATE reference_sequences SET last_value = GREATEST(last_value, ?) WHERE type = ?', [n, type])
  }
  await bump('memo', 1)
  await bump('petty_cash_request', 1)
  await bump('stores_request', 1)
  await bump('helpdesk_ticket', 1)
  await bump('leave_request', 1)
  await bump('correspondence', 1)
}

async function insertWorkflowDefinitions() {
  const actor = 1 // SYS-001
  const definitions = [
    { module: 'memos', requestType: 'general', name: 'General memo', stages: [
      { label: 'Reviewer', resolvers: [{ type: 'manager_or_hod' }], required_comment: true, allowedDecisions: ['approve', 'reject', 'return', 'reassign'] },
    ], requiredCommentReject: true },
    { module: 'memos', requestType: 'purchase', name: 'Purchase memo', stages: [
      { label: 'Line Manager / HOD', resolvers: [{ type: 'manager_or_hod' }], required_comment: true },
      { label: 'Finance', resolvers: [{ type: 'role', value: 'Finance' }], required_comment: true },
      { label: 'Procurement', resolvers: [{ type: 'role', value: 'Procurement' }] },
    ], requiredCommentReject: true },
    { module: 'memos', requestType: 'technical', name: 'IT technical review', stages: [
      { label: 'Line Manager / HOD', resolvers: [{ type: 'manager_or_hod' }], required_comment: true },
      { label: 'IT Support', resolvers: [{ type: 'role', value: 'IT Support' }] },
    ], requiredCommentReject: true },
    { module: 'memos', requestType: 'announcement', name: 'Organization announcement', stages: [
      { label: 'Moderation', resolvers: [{ type: 'role', value: 'HR' }], required_comment: true, allowedDecisions: ['approve', 'reject', 'return', 'reassign'] },
    ], requiredCommentReject: true },
    { module: 'memos', requestType: 'petty cash', name: 'Petty cash memo', stages: [
      { label: 'HOD Approval', resolvers: [{ type: 'hod' }], allowedDecisions: ['approve', 'reject', 'return', 'reassign'] },
      { label: 'Finance Review', resolvers: [{ type: 'role', value: 'Finance' }], allowedDecisions: ['approve', 'reject', 'return', 'reassign'] },
    ], requiredCommentReject: true },
    { module: 'petty_cash', requestType: 'standard', name: 'Standard petty cash', stages: [
      { label: 'HOD Approval', resolvers: [{ type: 'hod' }], allowedDecisions: ['approve', 'reject', 'return', 'reassign'] },
      { label: 'Finance Review', resolvers: [{ type: 'role', value: 'Finance' }], allowedDecisions: ['approve', 'reject', 'return', 'reassign'] },
    ], requiredCommentReject: true },
    { module: 'stores', requestType: 'request', name: 'Stores request', stages: [
      { label: 'HOD Approval', resolvers: [{ type: 'hod' }], allowedDecisions: ['approve', 'reject', 'return', 'reassign'] },
    ], requiredCommentReject: true },
    { module: 'leave', requestType: 'standard', name: 'Standard leave', stages: [
      { label: 'Line Manager / HOD', resolvers: [{ type: 'manager_or_hod' }], allowedDecisions: ['approve', 'reject', 'return', 'reassign'] },
    ], requiredCommentReject: true },
  ]
  for (const def of definitions) {
    await query(
      `INSERT INTO workflow_definitions
         (module, request_type, name, stages, approver_resolution, status, version, created_by, published_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'published', 1, ?, ?, ?, ?)`,
      [def.module, def.requestType, def.name, JSON.stringify(def.stages), JSON.stringify(def.stages.flatMap((s) => s.resolvers || [])), actor, actor, now, now],
    )
  }
}

/** Act as the first pending assignee of a workflow instance (mirrors engine resolvers). */
async function actAsAssignee(instanceId, decision, comment = '', label = 'action') {
  const [rows] = await query('SELECT * FROM workflow_actions WHERE instance_id = ? AND status = ? ORDER BY id LIMIT 1', [instanceId, 'pending'])
  const action = rows && rows[0]
  if (!action) throw new Error(`No pending action for instance ${instanceId} (${label})`)
  const [userRows] = await query('SELECT id FROM users WHERE id = ? AND employment_status = ?', [action.assigned_to_user_id, 'active'])
  const actor = userRows && userRows[0] ? userRows[0].id : action.assigned_to_user_id
  const result = await actOnWorkflow(actor, action.id, decision, comment)
  return { actor, ...result }
}

async function seedSampleRecords() {
  const [users] = await query('SELECT * FROM users')
  const byNo = Object.fromEntries(users.map((u) => [u.employee_no, u]))

  // ---- Memo 1: general memo, submitted by employee_mining_01 (reviewer: HOD Mining) ----
  const memoRef1 = await nextReference('memo', 'MEM', 4)
  const [memo1] = await query(
    `INSERT INTO memos (memo_reference_no, type, subject, body, status, requester_id, department_id, current_stage, version)
     VALUES (?, 'general', 'Team building workshop proposal', 'Propose a company-wide team building event in Q3.', 'submitted', ?, ?, 0, 1)`,
    [memoRef1, byNo['EMP-101'].id, byNo['EMP-101'].department_id],
  )
  await query(`INSERT INTO memo_recipients (memo_id, user_id, role) VALUES (?, ?, 'reviewer')`, [memo1.insertId, byNo['HOD-03'].id])
  const memo1Wf = await startWorkflow({
    module: 'memos', requestType: 'general', title: memoRef1, recordKind: 'memo', recordId: memo1.insertId,
    initiatorId: byNo['EMP-101'].id, departmentId: byNo['EMP-101'].department_id,
  })
  await actAsAssignee(memo1Wf.instance.id, 'approve', 'Agreed — team building approved', 'memo1')
  await query('UPDATE memos SET status = ? WHERE id = ?', ['approved', memo1.insertId])

  // ---- Memo 2: draft only ----
  const memoRef2 = await nextReference('memo', 'MEM', 4)
  await query(
    `INSERT INTO memos (memo_reference_no, type, subject, body, status, requester_id, department_id, current_stage)
     VALUES (?, 'general', 'Draft — revised quality meeting notes', 'Notes pending', 'draft', ?, ?, 0)`,
    [memoRef2, byNo['EMP-102'].id, byNo['EMP-102'].department_id],
  )

  // ---- Petty cash: submitted; HOD approved; waiting Finance ----
  const pcRef = await nextReference('petty_cash_request', 'PC', 4)
  const [pc] = await query(
    `INSERT INTO petty_cash_requests
       (reference_no, department_id, title, purpose, details, required_by, total_amount, status, requester_id, hod_id)
     VALUES (?, ?, 'Field transport reimbursement', 'Transport for site visit', 'Local transport costs for Reclamation inspection', '2026-08-31', 0.00, 'submitted', ?, NULL)`,
    [pcRef, byNo['EMP-101'].department_id, byNo['EMP-101'].id],
  )
  await query('INSERT INTO petty_cash_line_items (request_id, description, quantity, unit_price) VALUES (?, ?, ?, ?)', [pc.insertId, 'Petrol', 2, moneySql('45.00')])
  await query('INSERT INTO petty_cash_line_items (request_id, description, quantity, unit_price) VALUES (?, ?, ?, ?)', [pc.insertId, 'Toll charges', 1, moneySql('60.00')])
  const pcTotal = await sumLineItems(pc.insertId)
  await query('UPDATE petty_cash_requests SET total_amount = ? WHERE id = ?', [formatMoney(pcTotal), pc.insertId])
  const pcWf = await startWorkflow({
    module: 'petty_cash', requestType: 'standard', title: pcRef, recordKind: 'petty_cash_request', recordId: pc.insertId,
    initiatorId: byNo['EMP-101'].id, departmentId: byNo['EMP-101'].department_id,
  })
  await actAsAssignee(pcWf.instance.id, 'approve', 'Within HOD limit', 'pettycash')
  await query(
    `UPDATE petty_cash_requests SET status = 'pending_finance', hod_id = ?, submitted_at = ? WHERE id = ?`,
    [pcWf.instance.owner_user_id, now, pc.insertId],
  )

  // ---- Stores items & stock opening movements (synthetic opening balances) ----
  const stockItems = [
    ['SP-01', 'Laptop battery', 'Each', 5],
    ['SP-02', 'Antivirus subscription', 'Each', 2],
    ['SP-03', 'Hammer set', 'Cartons', 3],
    ['SP-04', 'PVC pipe 2"', 'Pieces', 20],
  ]
  for (const [code, description, unit, onHand] of stockItems) {
    const [item] = await query(`INSERT INTO stores_items (item_code, description, unit, active) VALUES (?, ?, ?, 1)`, [code, description, unit])
    await query('INSERT INTO stock_movements (movement_type, item_id, quantity, actor_user_id, reason) VALUES (?, ?, ?, ?, ?)', [
      'opening_stock', item.insertId, onHand, byNo['STO-01'].id, 'Seeded opening stock (synthetic)',
    ])
  }

  // ---- Stores request: approved by HOD ----
  const stoRef = await nextReference('stores_request', 'STO', 4)
  const [sp01] = await query('SELECT id FROM stores_items WHERE item_code = ?', ['SP-01'])
  const [sto] = await query(
    `INSERT INTO stores_requests (reference_no, requester_id, item_id, quantity, purpose, required_by, status)
     VALUES (?, ?, ?, ?, 'Spare parts for mining vehicle', '2026-07-31', 'submitted')`,
    [stoRef, byNo['EMP-101'].id, sp01[0].id, 2],
  )
  const stoWf = await startWorkflow({
    module: 'stores', requestType: 'request', title: stoRef, recordKind: 'stores_request', recordId: sto.insertId,
    initiatorId: byNo['EMP-101'].id, departmentId: byNo['EMP-101'].department_id,
  })
  await actAsAssignee(stoWf.instance.id, 'approve', 'In stock', 'stores')
  await query('UPDATE stores_requests SET status = ?, decided_at = ? WHERE id = ?', ['approved', now, sto.insertId])

  // ---- Helpdesk ticket: assigned to IT Support ----
  const ticketRef = await nextReference('helpdesk_ticket', 'ITK', 4)
  await query(
    `INSERT INTO helpdesk_tickets
       (ticket_no, requester_id, category, subject, description, priority, assignee_user_id, status)
     VALUES (?, ?, 'Network', 'VPN access for field assignment', 'Slow VPN latency observed on laptop.', 'normal', ?, 'in_progress')`,
    [ticketRef, byNo['EMP-101'].id, byNo['ITO-01'].id],
  )

  // ---- Correspondence: Front Desk intake ----
  const corrRef = await nextReference('correspondence', 'COR', 4)
  await query(
    `INSERT INTO correspondence_records
       (reference_no, direction, status, priority, classification, sender_organization, sender_contact, subject, description,
        recipient_organization, recipient_email, destination_department_id, assigned_to_user_id, scanned_filename, scanned_storage_key, received_at, assigned_at)
     VALUES (?, 'incoming', 'assigned', 'high', 'internal', 'City Engineering Board', 'Eng. A. Nwa',
             'Infrastructure grants application', 'Details pending — to be routed to Administration.',
             'Administration', '', (SELECT id FROM departments WHERE code = 'ADM'), NULL,
             'grant-application-scan.pdf', 'rcomsdep-seed/correspondence/grant-application-scan.pdf', ?, ?)`,
    [corrRef, now, now],
  )

  // ---- Leave: submitted, waiting HOD ----
  const leaveRef = await nextReference('leave_request', 'LEV', 4)
  const [leave] = await query(
    `INSERT INTO leave_requests (reference_no, requester_id, leave_type, start_date, end_date, reason, status)
     VALUES (?, ?, 'Annual Leave', '2026-08-10', '2026-08-14', 'Family occasion', 'submitted')`,
    [leaveRef, byNo['EMP-101'].id],
  )
  const leaveWf = await startWorkflow({
    module: 'leave', requestType: 'standard', title: leaveRef, recordKind: 'leave_request', recordId: leave.insertId,
    initiatorId: byNo['EMP-101'].id, departmentId: byNo['EMP-101'].department_id,
  })
  void leaveWf

  // ---- Appraisal cycle: open ----
  await query(
    `INSERT INTO appraisal_cycles (name, status, opens_at, closes_at, created_by)
     VALUES ('Q2 2026 Performance Appraisal', 'open', '2026-05-01 00:00:00', '2026-06-30 23:59:00', ?)`,
    [byNo['HR-01'].id],
  )

  // ---- Staff Hub: synthetic announcements (demo content, not policy) ----
  await query(
    `INSERT INTO posts (author_user_id, title, body, category, is_pinned, is_official, organization_wide, department_scope_id)
     VALUES (?, ?, ?, 'announcement', 1, 1, 1, NULL)`,
    [byNo['HR-01'].id, 'Field teams advance the 2025 land reclamation programme',
      'Cross-functional teams have completed the first phase of the 2025 land reclamation programme across key sites. Thank you to everyone who supported the fieldwork and logistics.'],
  )
  await query(
    `INSERT INTO posts (author_user_id, title, body, category, is_pinned, is_official, organization_wide, department_scope_id)
     VALUES (?, ?, ?, 'announcement', 0, 1, 1, NULL)`,
    [byNo['ITO-01'].id, 'Workspace safety refresher — 26 June',
      'A workspace safety refresher will run from 9:00 AM to 11:00 AM in the Main Auditorium. Attendance is recommended for all staff involved in field operations.'],
  )
  await query(
    `INSERT INTO posts (author_user_id, title, body, category, is_pinned, is_official, organization_wide, department_scope_id)
     VALUES (?, ?, ?, 'training', 0, 0, 0, ?)`,
    [byNo['HOD-03'].id, 'Mining team: procurement request walkthrough',
      'A short walkthrough on raising stores and procurement requests correctly. Bring examples of recent requests so we can review them together.',
      byNo['HOD-03'].department_id],
  )

  // ---- Procurement suppliers ----
  await query(`INSERT IGNORE INTO procurement_suppliers (name, email, phone, notes) VALUES ('Regional Supplier Alpha', 'sales@supplier-alpha.example', '+234-1-555-0101', 'Quotes: quotes.rcomsdep.example/alpha')`)
  await query(`INSERT IGNORE INTO procurement_suppliers (name, email, phone, notes) VALUES ('National Supplier Beta', 'orders@supplier-beta.example', '+234-1-555-0202', 'Lead time 4-6 weeks for YMM items')`)

  return { byNo }
}

async function runSeed() {
  await insertDepartments()
  await insertRolesAndPermissions()
  await insertUsers()
  await insertReferenceData()
  await insertWorkflowDefinitions()
  await seedSampleRecords()
  const [deptCount] = await query('SELECT COUNT(*) AS c FROM departments')
  const [userCount] = await query('SELECT COUNT(*) AS c FROM users')
  const [memoCount] = await query('SELECT COUNT(*) AS c FROM memos')
  console.log(`seed complete — departments: ${deptCount.c}, users: ${userCount.c}, memos: ${memoCount.c}`)
}

import { pathToFileURL } from 'node:url'

const isMainModule = import.meta.url === (pathToFileURL(process.argv[1] || '').href)
if (isMainModule) {
  runSeed().then(() => process.exit(0)).catch((err) => {
    console.error(err)
    process.exit(1)
  })
}
