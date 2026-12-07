/**
 * RCOMSDEP Supabase seed — synthetic demonstration data only.
 *
 * Usage:
 *   1. Apply supabase/migrations/20261203000000_core.sql in the Supabase SQL editor.
 *   2. Copy .env.example to .env.local and add your project keys.
 *   3. npm run seed
 *
 * The script is idempotent for the seeded organisation: departments, roles,
 * permissions, demo users, workflow definitions and reference data are upserted.
 * Sample memos/projects are only created when those tables are empty.
 */
import { createClient } from "@supabase/supabase-js";
import { pathToFileURL } from "node:url";

function loadEnv(file) {
  try {
    process.loadEnvFile?.(file);
  } catch {
    // Optional; real environment variables always win.
  }
}

// Always try the local files so placeholders there can't shadow real env vars
// already exported; `.env.local` is loaded first and wins over `.env`.
loadEnv(".env.local");
loadEnv(".env");

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY;

if (!url || !serviceKey || serviceKey === "your-service-role-key") {
  console.error(
    "Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. Add them to .env.local first.\n" +
      "The service key is Project Settings → API Keys → Secret key (sb_secret_… or service_role).",
  );
  process.exit(1);
}

const admin = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const PASSWORD = "Password123!";
const TODAY = new Date().toISOString().slice(0, 10);

function fail(context, error) {
  if (error) throw new Error(`${context}: ${error.message ?? JSON.stringify(error)}`);
}

function one(value) {
  if (!value) return null;
  return Array.isArray(value) ? value[0] ?? null : value;
}

const DEPARTMENTS = [
  { code: "MAN", name: "Management", type: "oversight", parent: null },
  { code: "ADM", name: "Administration", type: "operational", parent: "MAN" },
  { code: "FIN", name: "Finance", type: "operational", parent: "MAN" },
  { code: "IT", name: "IT", type: "operational", parent: "MAN" },
  { code: "HRS", name: "Human Resources", type: "operational", parent: "MAN" },
  { code: "REC", name: "Reclamation", type: "operational", parent: "MAN" },
  { code: "MIN", name: "Mining", type: "operational", parent: "MAN" },
  { code: "PRO", name: "Procurement", type: "operational", parent: "MAN" },
  { code: "STO", name: "Stores", type: "operational", parent: "MAN" },
];

const ROLES = [
  ["SystemAdministrator", "Platform configuration (users, departments, roles, workflows, audit).", "platform"],
  ["Admin", "Administration Department administration (admin console, audit viewer).", "functional"],
  ["Employee", "Employee base role — memos, projects, documents, staff hub and appraisals.", "operational"],
  ["Front Desk", "Incoming correspondence intake (functional role under Administration).", "functional"],
  ["HOD", "Head of Department — approves team work; scoped to the department grant.", "operational"],
  ["IT Support", "IT Department — manages the IT helpdesk queue.", "operational"],
  ["Finance", "Finance Department — cash, procurement review and disbursement recording.", "operational"],
  ["Procurement", "Procurement Department — sourcing, purchases and supplier records.", "operational"],
  ["Stores", "Stores Department — stock check, receipt, issue and fulfilment.", "operational"],
  ["HR", "HR Department — appraisal cycles, leave and confidential HR records.", "operational"],
  ["Management", "Management oversight role — reports and assigned approvals.", "oversight"],
];

const JOB_TITLES = {
  SystemAdministrator: "System Administrator",
  Employee: "Employee",
  HOD: "Head of Department",
  Finance: "Finance Officer",
  "IT Support": "IT Officer",
  "Front Desk": "Front Desk Officer",
  Admin: "Administration Officer",
  Procurement: "Procurement Officer",
  Stores: "Stores Officer",
  HR: "HR Officer",
  Management: "Management Viewer",
};

const PERMISSIONS = [
  ["dashboard", "view"],
  ["memos", "read"], ["memos", "create"], ["memos", "edit_draft"], ["memos", "submit"],
  ["memos", "approve"], ["memos", "reject"], ["memos", "return"], ["memos", "reassign"], ["memos", "manage"],
  ["workflows", "inbox"], ["workflows", "approve"], ["workflows", "reject"], ["workflows", "return"],
  ["workflows", "reassign"], ["workflows", "cancel"],
  ["pettycash", "read"], ["pettycash", "create"], ["pettycash", "approve"], ["pettycash", "return"],
  ["pettycash", "reject"], ["pettycash", "manage"],
  ["stores", "view"], ["stores", "request"], ["stores", "approve"], ["stores", "reserve"],
  ["stores", "issue"], ["stores", "receive"], ["stores", "manage"],
  ["procurement", "view"], ["procurement", "create_task"], ["procurement", "review"],
  ["procurement", "order"], ["procurement", "approve"], ["procurement", "manage"],
  ["correspondence", "view"], ["correspondence", "register"], ["correspondence", "create"],
  ["correspondence", "manage"], ["correspondence", "send"], ["correspondence", "read_confidential"],
  ["helpdesk", "create"], ["helpdesk", "read_own"], ["helpdesk", "view_queue"], ["helpdesk", "assign"],
  ["helpdesk", "update"], ["helpdesk", "manage"],
  ["leave", "apply"], ["leave", "read_own"], ["leave", "view_queue"], ["leave", "approve"], ["leave", "manage"],
  ["documents", "list"], ["documents", "upload"], ["documents", "preview"], ["documents", "download"],
  ["documents", "edit"], ["documents", "share"], ["documents", "manage"], ["documents", "view_confidential"],
  ["staffhub", "read"], ["staffhub", "post"], ["staffhub", "post_department"], ["staffhub", "pin"],
  ["staffhub", "comment"], ["staffhub", "moderate"],
  ["appraisal", "self_assess"], ["appraisal", "manager_assess"], ["appraisal", "read_own"],
  ["appraisal", "view_others"], ["appraisal", "open_cycle"], ["appraisal", "close_cycle"],
  ["search", "use"], ["notifications", "read"], ["notifications", "manage"], ["audit", "view"],
  ["admin", "users_view"], ["admin", "users_manage"], ["admin", "departments_manage"],
  ["admin", "roles_manage"], ["admin", "workflows_manage"], ["admin", "reference_manage"],
  ["management", "view_reports"],
  ["projects", "view"], ["projects", "create"], ["projects", "edit"],
];

const ROLE_PERMISSIONS = {
  // System administrators get every permission in addition to global scope.
  SystemAdministrator: [...PERMISSIONS],
  Admin: [
    ["admin", "users_view"], ["admin", "users_manage"], ["admin", "departments_manage"],
    ["admin", "roles_manage"], ["admin", "workflows_manage"], ["admin", "reference_manage"],
    ["audit", "view"], ["notifications", "manage"], ["dashboard", "view"], ["search", "use"],
    ["memos", "read"], ["projects", "view"], ["projects", "create"], ["projects", "edit"],
  ],
  Employee: [
    ["memos", "read"], ["memos", "create"], ["memos", "edit_draft"], ["memos", "submit"],
    ["workflows", "inbox"],
    ["pettycash", "read"], ["pettycash", "create"],
    ["helpdesk", "create"], ["helpdesk", "read_own"],
    ["leave", "apply"], ["leave", "read_own"],
    ["stores", "view"], ["stores", "request"],
    ["projects", "view"], ["projects", "create"], ["projects", "edit"],
    ["documents", "list"], ["documents", "upload"], ["documents", "preview"], ["documents", "download"],
    ["staffhub", "read"], ["staffhub", "post"], ["staffhub", "comment"],
    ["appraisal", "self_assess"], ["appraisal", "read_own"],
    ["dashboard", "view"], ["notifications", "read"], ["notifications", "manage"], ["search", "use"],
  ],
  "Front Desk": [
    ["memos", "read"], ["memos", "create"], ["memos", "edit_draft"], ["memos", "submit"],
    ["documents", "upload"], ["documents", "list"], ["staffhub", "read"], ["projects", "view"],
  ],
  HOD: [
    ["memos", "approve"], ["memos", "reject"], ["memos", "return"], ["memos", "reassign"],
    ["pettycash", "approve"], ["pettycash", "return"], ["pettycash", "reject"],
    ["leave", "view_queue"], ["leave", "approve"], ["leave", "manage"],
    ["helpdesk", "view_queue"], ["helpdesk", "assign"], ["helpdesk", "update"],
    ["stores", "view"], ["stores", "approve"], ["stores", "reserve"],
    ["procurement", "review"], ["procurement", "view"],
    ["appraisal", "view_others"],
    ["correspondence", "view"], ["correspondence", "manage"],
    ["staffhub", "post_department"], ["staffhub", "moderate"],
    ["dashboard", "view"], ["workflows", "inbox"],
    ["projects", "view"], ["projects", "create"], ["projects", "edit"],
  ],
  "IT Support": [
    ["helpdesk", "create"], ["helpdesk", "read_own"], ["helpdesk", "view_queue"],
    ["helpdesk", "assign"], ["helpdesk", "update"],
    ["memos", "read"], ["memos", "create"], ["memos", "submit"],
    ["dashboard", "view"], ["projects", "view"],
  ],
  Finance: [
    ["pettycash", "approve"], ["pettycash", "return"], ["pettycash", "reject"],
    ["pettycash", "manage"], ["pettycash", "read"],
    ["procurement", "review"], ["procurement", "view"],
    ["correspondence", "read_confidential"],
    ["memos", "read"], ["memos", "approve"],
    ["dashboard", "view"], ["projects", "view"],
  ],
  Procurement: [
    ["procurement", "view"], ["procurement", "create_task"], ["procurement", "order"],
    ["procurement", "approve"], ["procurement", "review"], ["procurement", "manage"],
    ["stores", "view"], ["dashboard", "view"], ["projects", "view"],
  ],
  Stores: [
    ["stores", "view"], ["stores", "request"], ["stores", "approve"], ["stores", "reserve"],
    ["stores", "issue"], ["stores", "receive"], ["stores", "manage"],
    ["procurement", "view"], ["dashboard", "view"], ["projects", "view"],
  ],
  HR: [
    ["leave", "view_queue"], ["leave", "manage"],
    ["appraisal", "open_cycle"], ["appraisal", "close_cycle"], ["appraisal", "view_others"],
    ["correspondence", "view"], ["correspondence", "read_confidential"],
    ["staffhub", "moderate"], ["documents", "view_confidential"],
    ["dashboard", "view"], ["projects", "view"],
  ],
  Management: [
    ["management", "view_reports"],
    ["memos", "read"], ["memos", "approve"],
    ["workflows", "inbox"], ["procurement", "review"], ["correspondence", "view"],
    ["projects", "view"], ["projects", "create"], ["projects", "edit"],
    ["dashboard", "view"], ["search", "use"],
  ],
};

const USERS = [
  { no: "SYS-001", first: "Obi", last: "Ejike", email: "sysadmin@rcs.example", dept: null, manager: null, roles: ["SystemAdministrator"], global: true },
  { no: "EMP-101", first: "Uche", last: "Ogbonna", email: "employee_mining_01@rcs.example", dept: "MIN", manager: "HOD-03", roles: ["Employee"], global: false },
  { no: "EMP-102", first: "Chijioke", last: "Okafor", email: "employee_mining_02@rcs.example", dept: "MIN", manager: "HOD-03", roles: ["Employee"], global: false },
  { no: "EMP-201", first: "Amina", last: "Babatunde", email: "employee_reclaim_01@rcs.example", dept: "REC", manager: "HOD-05", roles: ["Employee"], global: false },
  { no: "HOD-03", first: "Ese", last: "Udoh", email: "hod_mining@rcs.example", dept: "MIN", manager: null, roles: ["Employee", "HOD"], global: false },
  { no: "HOD-05", first: "Olatunde", last: "Adebayo", email: "hod_reclaim@rcs.example", dept: "REC", manager: null, roles: ["Employee", "HOD"], global: false },
  { no: "FIN-01", first: "Nneka", last: "Eze", email: "finance_officer@rcs.example", dept: "FIN", manager: null, roles: ["Employee", "Finance"], global: false },
  { no: "ITO-01", first: "Chidera", last: "Nwachukwu", email: "it_officer@rcs.example", dept: "IT", manager: null, roles: ["Employee", "IT Support"], global: false },
  { no: "FD-01", first: "Marvelous", last: "Nwankwo", email: "front_desk@rcs.example", dept: "ADM", manager: null, roles: ["Employee", "Front Desk"], global: false },
  { no: "ADM-01", first: "Bamidele", last: "Okafor", email: "admin_officer@rcs.example", dept: "ADM", manager: null, roles: ["Employee", "Admin"], global: false },
  { no: "PRO-01", first: "Ngozi", last: "Adepo", email: "procurement_officer@rcs.example", dept: "PRO", manager: null, roles: ["Employee", "Procurement"], global: false },
  { no: "STO-01", first: "Ifeanyi", last: "Nnamdi", email: "stores_officer@rcs.example", dept: "STO", manager: null, roles: ["Employee", "Stores"], global: false },
  { no: "HR-01", first: "Adaeze", last: "Iheme", email: "hr_officer@rcs.example", dept: "HRS", manager: null, roles: ["Employee", "HR"], global: false },
  { no: "MGT-01", first: "Chiamaka", last: "Obi", email: "management_viewer@rcs.example", dept: null, manager: null, roles: ["Employee", "Management"], global: true },
];

const REFERENCE_DATA = [
  ["memo_types", "General", "Operational memo — employee to line manager/HOD; team closure."],
  ["memo_types", "Purchase", "Goods/services purchase route — line manager, Finance, procurement."],
  ["memo_types", "Petty cash", "Cash request route — HOD then Finance review and processing."],
  ["memo_types", "Announcement", "Organization-wide announcements — moderated, pinning available."],
  ["memo_types", "Technical", "IT review for asset/service requests."],
  ["ticket_categories", "General", "General support."],
  ["ticket_categories", "Software", "Software issues."],
  ["ticket_categories", "Hardware", "Hardware issues."],
  ["ticket_categories", "Network", "Network and connectivity."],
  ["ticket_categories", "Access", "Access and account issues."],
  ["ticket_categories", "Facilities", "Facilities and supplies."],
  ["correspondence_classifications", "Public", "Public correspondence — visible broadly."],
  ["correspondence_classifications", "Internal", "Internal memo between departments."],
  ["correspondence_classifications", "Confidential", "Confidential — restricted access."],
  ["stock_units", "Each", "Single item."],
  ["stock_units", "Pieces", "Small pieces."],
  ["stock_units", "Cartons", "Cartons."],
  ["stock_units", "Boxes", "Boxes."],
  ["leave_types", "Annual Leave", "Paid annual leave."],
  ["leave_types", "Sick Leave", "Sick leave."],
  ["leave_types", "Maternity Leave", "Maternity leave."],
  ["leave_types", "Unpaid Leave", "Unpaid leave."],
];

const SEQUENCES = [
  ["memo", "MEM", 4],
  ["project", "PJ", 4],
  ["petty_cash_request", "PC", 4],
  ["stores_request", "STO", 4],
  ["procurement_task", "PRM", 4],
  ["helpdesk_ticket", "ITK", 4],
  ["leave_request", "LEV", 4],
  ["correspondence", "COR", 4],
];

const WORKFLOWS = [
  {
    module: "memos",
    requestType: "general",
    name: "General memo",
    stages: [{ label: "Reviewer", resolvers: [{ type: "manager_or_hod" }], required_comment: true, allowedDecisions: ["approve", "reject", "return"] }],
  },
  {
    module: "memos",
    requestType: "purchase",
    name: "Purchase memo",
    stages: [
      { label: "Line Manager / HOD", resolvers: [{ type: "manager_or_hod" }], required_comment: true },
      { label: "Finance", resolvers: [{ type: "role", value: "Finance" }], required_comment: true },
      { label: "Procurement", resolvers: [{ type: "role", value: "Procurement" }] },
    ],
  },
  {
    module: "memos",
    requestType: "technical",
    name: "IT technical review",
    stages: [
      { label: "Line Manager / HOD", resolvers: [{ type: "manager_or_hod" }], required_comment: true },
      { label: "IT Support", resolvers: [{ type: "role", value: "IT Support" }] },
    ],
  },
  {
    module: "memos",
    requestType: "announcement",
    name: "Organization announcement",
    stages: [{ label: "Moderation", resolvers: [{ type: "role", value: "HR" }], required_comment: true, allowedDecisions: ["approve", "reject", "return"] }],
  },
  {
    module: "memos",
    requestType: "petty cash",
    name: "Petty cash memo",
    stages: [
      { label: "HOD Approval", resolvers: [{ type: "hod" }], allowedDecisions: ["approve", "reject", "return"] },
      { label: "Finance Review", resolvers: [{ type: "role", value: "Finance" }], allowedDecisions: ["approve", "reject", "return"] },
    ],
  },
];

async function seedDepartments() {
  const rows = DEPARTMENTS.map((dept) => ({
    code: dept.code,
    name: dept.name,
    department_type: dept.type,
    active: true,
  }));
  const { data, error } = await admin.from("departments").upsert(rows, { onConflict: "code" }).select("id, code");
  fail("departments", error);
  const byCode = Object.fromEntries((data ?? []).map((row) => [row.code, row.id]));

  for (const dept of DEPARTMENTS) {
    if (!dept.parent) continue;
    const { error: parentError } = await admin
      .from("departments")
      .update({ parent_department_id: byCode[dept.parent] ?? null })
      .eq("code", dept.code);
    fail(`department parent ${dept.code}`, parentError);
  }
  return byCode;
}

async function seedRoles() {
  const { data, error } = await admin
    .from("roles")
    .upsert(
      ROLES.map(([name, description, category]) => ({ name, description, category })),
      { onConflict: "name" },
    )
    .select("id, name");
  fail("roles", error);
  return Object.fromEntries((data ?? []).map((row) => [row.name, row.id]));
}

async function seedPermissions(roleIds) {
  const { data, error } = await admin
    .from("permissions")
    .upsert(
      PERMISSIONS.map(([resource, action]) => ({
        resource,
        action,
        scope: "module",
        name: `${resource}.${action}`,
        description: `${resource}: ${action} (module)`,
      })),
      { onConflict: "resource,action,scope" },
    )
    .select("id, resource, action");
  fail("permissions", error);

  const permissionIds = Object.fromEntries((data ?? []).map((row) => [`${row.resource}:${row.action}`, row.id]));
  const seededRoleIds = Object.values(roleIds);
  if (seededRoleIds.length) {
    const { error: clearError } = await admin.from("role_permissions").delete().in("role_id", seededRoleIds);
    fail("clear role_permissions", clearError);
  }

  const links = [];
  for (const [roleName, pairs] of Object.entries(ROLE_PERMISSIONS)) {
    const roleId = roleIds[roleName];
    if (!roleId) continue;
    for (const [resource, action] of pairs) {
      const permissionId = permissionIds[`${resource}:${action}`];
      if (permissionId) links.push({ role_id: roleId, permission_id: permissionId });
    }
  }
  if (links.length) {
    const { error: linkError } = await admin.from("role_permissions").insert(links);
    fail("role_permissions", linkError);
  }
}

async function getExistingAuthUsers() {
  const users = [];
  for (let page = 1; page <= 10; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    fail("list auth users", error);
    users.push(...(data?.users ?? []));
    if (!data?.users || data.users.length < 200) break;
  }
  return new Map(users.map((user) => [String(user.email ?? "").toLowerCase(), user]));
}

async function seedUsers(deptIds, roleIds) {
  const existing = await getExistingAuthUsers();
  const idsByEmployeeNo = {};
  const profiles = [];

  for (const user of USERS) {
    const metadata = {
      employee_no: user.no,
      first_name: user.first,
      last_name: user.last,
      job_title: JOB_TITLES[user.roles[0]] ?? "Employee",
    };
    let authUser = existing.get(user.email.toLowerCase());

    if (authUser) {
      const { data, error } = await admin.auth.admin.updateUserById(authUser.id, {
        password: PASSWORD,
        email_confirm: true,
        user_metadata: metadata,
      });
      fail(`update auth user ${user.email}`, error);
      authUser = data.user ?? authUser;
    } else {
      const { data, error } = await admin.auth.admin.createUser({
        email: user.email,
        password: PASSWORD,
        email_confirm: true,
        user_metadata: metadata,
      });
      fail(`create auth user ${user.email}`, error);
      authUser = data.user;
      existing.set(user.email.toLowerCase(), authUser);
    }

    idsByEmployeeNo[user.no] = authUser.id;
    profiles.push({
      id: authUser.id,
      employee_no: user.no,
      first_name: user.first,
      last_name: user.last,
      work_email: user.email,
      job_title: JOB_TITLES[user.roles[0]] ?? "Employee",
      department_id: user.dept ? deptIds[user.dept] ?? null : null,
      employment_status: "active",
    });
  }

  const { error: profileError } = await admin.from("profiles").upsert(profiles, { onConflict: "id" });
  fail("profiles", profileError);

  // Managers after every profile exists.
  for (const user of USERS) {
    if (!user.manager) continue;
    const { error } = await admin
      .from("profiles")
      .update({ manager_id: idsByEmployeeNo[user.manager] ?? null })
      .eq("id", idsByEmployeeNo[user.no]);
    fail(`manager ${user.no}`, error);
  }

  // Department heads (provisional organogram, synthetic demo data).
  const heads = {
    MAN: "MGT-01",
    ADM: "FD-01",
    FIN: "FIN-01",
    IT: "ITO-01",
    HRS: "HR-01",
    REC: "HOD-05",
    MIN: "HOD-03",
    PRO: "PRO-01",
    STO: "STO-01",
  };
  for (const [code, employeeNo] of Object.entries(heads)) {
    const { error } = await admin
      .from("departments")
      .update({ head_user_id: idsByEmployeeNo[employeeNo] ?? null })
      .eq("code", code);
    fail(`head ${code}`, error);
  }

  const seededUserIds = Object.values(idsByEmployeeNo);
  const { error: clearRolesError } = await admin.from("user_roles").delete().in("user_id", seededUserIds);
  fail("clear user_roles", clearRolesError);

  const grants = [];
  for (const user of USERS) {
    const departmentId = user.dept ? deptIds[user.dept] ?? null : null;
    user.roles.forEach((roleName, index) => {
      const roleId = roleIds[roleName];
      if (!roleId) return;
      grants.push({
        user_id: idsByEmployeeNo[user.no],
        role_id: roleId,
        department_id: user.global ? null : departmentId,
        is_primary: index === 0,
        effective_from: "2000-01-01",
      });
    });
  }
  const { error: grantError } = await admin.from("user_roles").insert(grants);
  fail("user_roles", grantError);

  const { error: delegationClear } = await admin
    .from("delegations")
    .delete()
    .eq("owner_user_id", idsByEmployeeNo["HOD-03"]);
  fail("clear delegation", delegationClear);
  const { error: delegationError } = await admin.from("delegations").insert({
    owner_user_id: idsByEmployeeNo["HOD-03"],
    delegate_user_id: idsByEmployeeNo["EMP-102"],
    action_scope: ["hod"],
    scope_description: "HOD Approvals",
    starts_at: "2026-01-01T00:00:00Z",
    ends_at: null,
    reason: "Temporary delegation for the 2026 fiscal year",
  });
  fail("delegation", delegationError);

  return idsByEmployeeNo;
}

async function seedReferenceAndSequences() {
  const { error } = await admin.from("reference_data").upsert(
    REFERENCE_DATA.map(([category, name, description]) => ({
      category,
      name,
      value: { name, description },
      active: true,
    })),
    { onConflict: "category,name" },
  );
  fail("reference_data", error);

  const { data: existing, error: readError } = await admin
    .from("reference_sequences")
    .select("type, last_value");
  fail("reference_sequences read", readError);
  const lastValues = Object.fromEntries((existing ?? []).map((row) => [row.type, Number(row.last_value)]));

  const rows = SEQUENCES.map(([type, prefix, pad]) => ({
    type,
    prefix,
    zero_pad: pad,
    last_value: lastValues[type] ?? 0,
  }));
  const { error: writeError } = await admin.from("reference_sequences").upsert(rows, { onConflict: "type" });
  fail("reference_sequences", writeError);
}

async function seedWorkflows(adminUserId) {
  const { data: existing, error } = await admin
    .from("workflow_definitions")
    .select("id, module, request_type, status");
  fail("workflow definitions read", error);

  for (const definition of WORKFLOWS) {
    const hasPublished = (existing ?? []).some(
      (row) =>
        row.module === definition.module &&
        row.request_type === definition.requestType &&
        row.status === "published",
    );
    if (hasPublished) continue;

    const { error: insertError } = await admin.from("workflow_definitions").insert({
      module: definition.module,
      request_type: definition.requestType,
      name: definition.name,
      stages: definition.stages,
      approver_resolution: definition.stages.flatMap((stage) => stage.resolvers ?? []),
      status: "published",
      version: 1,
      created_by: adminUserId,
      published_by: adminUserId,
    });
    fail(`workflow ${definition.module}:${definition.requestType}`, insertError);
  }

  const { data: published, error: publishedError } = await admin
    .from("workflow_definitions")
    .select("id, module, request_type, stages")
    .eq("status", "published");
  fail("workflow definitions published", publishedError);
  return Object.fromEntries(
    (published ?? []).map((row) => [`${row.module}:${row.request_type}`, row]),
  );
}

async function reference(type) {
  const { data, error } = await admin.rpc("next_reference", { p_type: type });
  fail(`next_reference ${type}`, error);
  return String(data);
}

async function seedMemos(ids, workflows) {
  const { count, error } = await admin.from("memos").select("id", { count: "exact", head: true });
  fail("memo count", error);
  if ((count ?? 0) > 0) return;

  const profileId = (no) => ids[no];
  const general = workflows["memos:general"];
  const purchase = workflows["memos:purchase"];
  if (!general || !purchase) throw new Error("Memo workflow definitions were not seeded.");

  const memoRows = [
    {
      no: "EMP-101",
      type: "general",
      subject: "Team building workshop proposal",
      body: "Propose a company-wide team building event in Q3.\n\nThe event would bring field and office teams together for a half-day planning workshop, followed by a site visit. A detailed budget will follow once the venue is confirmed.",
      status: "approved",
    },
    {
      no: "EMP-102",
      type: "general",
      subject: "Draft — revised quality meeting notes",
      body: "Notes pending. This draft will be updated after the quality review meeting.",
      status: "draft",
    },
    {
      no: "EMP-101",
      type: "general",
      subject: "Field transport support for Q3 site inspection",
      body: "Requesting transport support for the Q3 site inspection on 12 September.\n\nTwo vehicles are needed for the day: one for the inspection team and one for equipment. Please confirm availability with Stores before the end of the week.",
      status: "submitted",
    },
    {
      no: "EMP-101",
      type: "purchase",
      subject: "Purchase of field sampling consumables",
      body: "Requesting approval to purchase sampling consumables for the reclamation programme.\n\nThe supplier quote includes sample bags, gloves and labelling materials. Finance review is requested before the order is placed.",
      status: "submitted",
    },
    {
      no: "EMP-201",
      type: "general",
      subject: "Reclamation site access — revised schedule",
      body: "Following the community meeting, site access will move to weekday mornings. Please review and confirm the revised schedule for the field team.",
      status: "returned",
    },
  ];

  const created = [];
  for (const memo of memoRows) {
    const ref = await reference("memo");
    const { data, error: insertError } = await admin
      .from("memos")
      .insert({
        memo_reference_no: ref,
        type: memo.type,
        subject: memo.subject,
        body: memo.body,
        status: memo.status,
        requester_id: profileId(memo.no),
        department_id: memo.no === "EMP-201" ? ids.__departments.REC : ids.__departments.MIN,
        current_stage: 0,
        version: 1,
        submitted_at: memo.status === "draft" ? null : new Date().toISOString(),
      })
      .select("id, memo_reference_no, status")
      .single();
    fail(`memo ${memo.subject}`, insertError);
    created.push({ ...memo, ...data });
  }

  const approved = created[0];
  const pendingGeneral = created[2];
  const pendingPurchase = created[3];
  const returned = created[4];

  // Approved general memo.
  const { data: approvedInstance, error: approvedInstanceError } = await admin
    .from("workflow_instances")
    .insert({
      definition_id: general.id,
      module: "memos",
      request_type: "general",
      title: approved.memo_reference_no,
      status: "completed",
      current_stage: 0,
      record_kind: "memo",
      record_id: String(approved.id),
      initiator_id: profileId("EMP-101"),
      owner_user_id: profileId("HOD-03"),
      department_id: ids.__departments.MIN,
    })
    .select("id")
    .single();
  fail("approved workflow", approvedInstanceError);
  await admin.from("workflow_actions").insert({
    instance_id: approvedInstance.id,
    stage: 0,
    status: "approved",
    assigned_to_user_id: profileId("HOD-03"),
    acted_by_user_id: profileId("HOD-03"),
    decision: "approve",
    comment: "Agreed — team building approved.",
    acted_at: new Date().toISOString(),
  });

  // Pending general memo — waiting on the HOD.
  const { data: pendingInstance, error: pendingError } = await admin
    .from("workflow_instances")
    .insert({
      definition_id: general.id,
      module: "memos",
      request_type: "general",
      title: pendingGeneral.memo_reference_no,
      status: "in_progress",
      current_stage: 0,
      record_kind: "memo",
      record_id: String(pendingGeneral.id),
      initiator_id: profileId("EMP-101"),
      owner_user_id: profileId("HOD-03"),
      department_id: ids.__departments.MIN,
    })
    .select("id")
    .single();
  fail("pending workflow", pendingError);
  await admin.from("workflow_actions").insert({
    instance_id: pendingInstance.id,
    stage: 0,
    status: "pending",
    assigned_to_user_id: profileId("HOD-03"),
  });

  // Purchase memo — HOD approved, Finance review pending.
  const { data: purchaseInstance, error: purchaseError } = await admin
    .from("workflow_instances")
    .insert({
      definition_id: purchase.id,
      module: "memos",
      request_type: "purchase",
      title: pendingPurchase.memo_reference_no,
      status: "in_progress",
      current_stage: 1,
      record_kind: "memo",
      record_id: String(pendingPurchase.id),
      initiator_id: profileId("EMP-101"),
      owner_user_id: profileId("FIN-01"),
      department_id: ids.__departments.MIN,
    })
    .select("id")
    .single();
  fail("purchase workflow", purchaseError);
  await admin.from("workflow_actions").insert([
    {
      instance_id: purchaseInstance.id,
      stage: 0,
      status: "approved",
      assigned_to_user_id: profileId("HOD-03"),
      acted_by_user_id: profileId("HOD-03"),
      decision: "approve",
      comment: "Endorsed for Finance review.",
      acted_at: new Date().toISOString(),
    },
    {
      instance_id: purchaseInstance.id,
      stage: 1,
      status: "pending",
      assigned_to_user_id: profileId("FIN-01"),
    },
  ]);
  await admin.from("memos").update({ current_stage: 1 }).eq("id", pendingPurchase.id);

  // Returned memo — a completed cancelled workflow with the reviewer's comment.
  const { data: returnedInstance, error: returnedError } = await admin
    .from("workflow_instances")
    .insert({
      definition_id: general.id,
      module: "memos",
      request_type: "general",
      title: returned.memo_reference_no,
      status: "cancelled",
      current_stage: 0,
      record_kind: "memo",
      record_id: String(returned.id),
      initiator_id: profileId("EMP-201"),
      owner_user_id: profileId("HOD-05"),
      department_id: ids.__departments.REC,
    })
    .select("id")
    .single();
  fail("returned workflow", returnedError);
  await admin.from("workflow_actions").insert({
    instance_id: returnedInstance.id,
    stage: 0,
    status: "returned",
    assigned_to_user_id: profileId("HOD-05"),
    acted_by_user_id: profileId("HOD-05"),
    decision: "return",
    comment: "Please attach the revised access schedule before resubmitting.",
    acted_at: new Date().toISOString(),
  });

  await admin.from("memo_recipients").insert([
    { memo_id: approved.id, user_id: profileId("HOD-03"), role: "reviewer" },
    { memo_id: pendingGeneral.id, user_id: profileId("HOD-03"), role: "reviewer" },
    { memo_id: pendingPurchase.id, user_id: profileId("HOD-03"), role: "reviewer" },
    { memo_id: pendingPurchase.id, user_id: profileId("FIN-01"), role: "reviewer" },
    { memo_id: returned.id, user_id: profileId("HOD-05"), role: "reviewer" },
  ]);

  await admin.from("notifications").insert([
    {
      recipient_user_id: profileId("HOD-03"),
      type: "workflow_assigned",
      entity: "workflow_instance",
      entity_id: String(pendingInstance.id),
      title: "Needs action — Reviewer",
      body: `${pendingGeneral.memo_reference_no}: your action is needed at stage "Reviewer".`,
      link: `/memos/${pendingGeneral.id}`,
    },
    {
      recipient_user_id: profileId("FIN-01"),
      type: "workflow_assigned",
      entity: "workflow_instance",
      entity_id: String(purchaseInstance.id),
      title: "Needs action — Finance",
      body: `${pendingPurchase.memo_reference_no}: your action is needed at stage "Finance".`,
      link: `/memos/${pendingPurchase.id}`,
    },
    {
      recipient_user_id: profileId("EMP-101"),
      type: "memo_approved",
      entity: "memo",
      entity_id: String(approved.id),
      title: "Memo approved",
      body: `${approved.memo_reference_no} was approved by Ese Udoh.`,
      link: `/memos/${approved.id}`,
      read_at: new Date().toISOString(),
    },
  ]);

  await admin.from("audit_events").insert([
    {
      actor_user_id: profileId("EMP-101"),
      actor_name: "Uche Ogbonna",
      action: "memo_submitted",
      entity: "memo",
      entity_id: String(pendingGeneral.id),
      after_json: { instance_id: pendingInstance.id },
    },
    {
      actor_user_id: profileId("HOD-03"),
      actor_name: "Ese Udoh",
      action: "workflow_action",
      entity: "workflow_action",
      entity_id: String(approvedInstance.id),
      after_json: { decision: "approve" },
    },
  ]);
}

async function seedProjects(ids) {
  const { count, error } = await admin.from("projects").select("id", { count: "exact", head: true });
  fail("project count", error);
  if ((count ?? 0) > 0) return;

  const projects = [
    {
      name: "Land reclamation phase II",
      description: "Deliver the second phase of the land reclamation programme across the eastern sites, including field validation and community engagement.",
      status: "active",
      department: "REC",
      owner: "HOD-05",
      start: "2026-06-01",
      end: "2027-03-31",
      tasks: [
        ["Complete site validation for sector 4", "in_progress", "HOD-05", "high", "2026-12-18", "Walk the boundary with the survey team and record any access constraints."],
        ["Community engagement session", "in_review", "EMP-201", "normal", "2026-12-10", "Share the revised schedule and capture questions for the project board."],
        ["Procurement — erosion control mats", "todo", "HOD-05", "high", "2027-01-15", "Raise a purchase memo once the technical specification is signed off."],
        ["Phase I close-out report", "done", "EMP-201", "normal", "2026-09-30", "Final report accepted by management."],
      ],
    },
    {
      name: "Mining site access upgrade",
      description: "Improve safe access, signage and vehicle routing at the active mining site.",
      status: "active",
      department: "MIN",
      owner: "HOD-03",
      start: "2026-08-15",
      end: "2027-02-28",
      tasks: [
        ["Install wayfinding signage", "in_progress", "EMP-101", "high", "2026-12-20", "Coordinate with Stores on the signage kit and installation window."],
        ["Update site induction pack", "todo", "EMP-102", "normal", "2026-12-31", "Add the revised vehicle route and emergency assembly point."],
        ["Vehicle route risk assessment", "in_review", "HOD-03", "urgent", "2026-12-08", "Review the assessment with the safety committee before sign-off."],
        ["Site access policy approval", "done", "HOD-03", "normal", "2026-10-15", "Approved by management and published to field teams."],
      ],
    },
    {
      name: "Records digitisation sprint",
      description: "Digitise active correspondence and establish a retention schedule for Administration.",
      status: "planning",
      department: "ADM",
      owner: "ADM-01",
      start: "2027-01-10",
      end: "2027-06-30",
      tasks: [
        ["Inventory archive boxes", "todo", "FD-01", "normal", "2027-01-24", "Count boxes by year and flag any damaged records."],
        ["Define retention schedule", "todo", "ADM-01", "high", "2027-02-15", "Draft schedule for legal and management review."],
        ["Scanning supplier shortlist", "todo", "ADM-01", "normal", "2027-03-01", "Prepare a shortlist and request quotes."],
      ],
    },
    {
      name: "Safety equipment refresh",
      description: "Refresh personal protective equipment and first-aid stock for field teams.",
      status: "on_hold",
      department: "STO",
      owner: "STO-01",
      start: "2026-10-01",
      end: "2027-01-31",
      tasks: [
        ["Stock count and gap analysis", "done", "STO-01", "normal", "2026-10-30", "Baseline count completed across both store locations."],
        ["Supplier quotation review", "in_review", "STO-01", "high", "2026-12-15", "Compare lead times and confirm the budget envelope."],
        ["Issue replacement kits to Mining", "todo", "STO-01", "normal", "2027-01-20", "Pending approval of the refreshed equipment list."],
      ],
    },
  ];

  for (const project of projects) {
    const ref = await reference("project");
    const { data, error: projectError } = await admin
      .from("projects")
      .insert({
        reference_no: ref,
        name: project.name,
        description: project.description,
        status: project.status,
        department_id: ids.__departments[project.department],
        owner_user_id: ids[project.owner],
        start_date: project.start,
        end_date: project.end,
      })
      .select("id")
      .single();
    fail(`project ${project.name}`, projectError);

    const positions = {};
    const tasks = project.tasks.map(([title, status, owner, priority, due, description]) => {
      positions[status] = positions[status] ?? 0;
      return {
        project_id: data.id,
        title,
        description,
        status,
        owner_user_id: ids[owner],
        priority,
        due_date: due,
        position: positions[status]++,
      };
    });
    const { error: taskError } = await admin.from("project_tasks").insert(tasks);
    fail(`tasks ${project.name}`, taskError);
  }
}

async function run() {
  console.log("Seeding RCOMSDEP synthetic data...");

  const deptIds = await seedDepartments();
  const roleIds = await seedRoles();
  await seedPermissions(roleIds);
  const userIds = await seedUsers(deptIds, roleIds);
  const ids = { ...userIds, __departments: deptIds };

  await seedReferenceAndSequences();
  const workflows = await seedWorkflows(userIds["SYS-001"]);
  await seedMemos(ids, workflows);
  await seedProjects(ids);

  const { count: memoCount, error: memoError } = await admin.from("memos").select("id", { count: "exact", head: true });
  fail("memo count", memoError);
  const { count: projectCount, error: projectError } = await admin.from("projects").select("id", { count: "exact", head: true });
  fail("project count", projectError);

  console.log(`Seed complete — ${Object.keys(deptIds).length} departments, ${Object.keys(userIds).length} users, ${memoCount ?? 0} memos, ${projectCount ?? 0} projects.`);
  console.log("All demo accounts use the password Password123!");
}

const isMain = import.meta.url === pathToFileURL(process.argv[1] || "").href;
if (isMain) {
  run().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

void TODAY;
void one;
