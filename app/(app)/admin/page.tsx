import Link from "next/link";
import { redirect } from "next/navigation";
import { hasPermission, requireUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { DataTable, Flash, PageHead, SectionHead, StatusPill } from "@/components/ui";
import { Icon } from "@/components/icon";
import { humanize, initials } from "@/lib/format";
import { createDepartmentAction, createUserAction } from "./actions";

type ProfileRow = {
  id: string;
  employee_no: string;
  first_name: string;
  last_name: string;
  work_email: string;
  job_title: string;
  department_id: number | null;
  manager_id: string | null;
  employment_status: string;
  departments: { name: string; code: string } | { name: string; code: string }[] | null;
};

type DepartmentRow = {
  id: number;
  code: string;
  name: string;
  department_type: string;
  parent_department_id: number | null;
  head_user_id: string | null;
  active: boolean;
};

type RoleRow = {
  id: number;
  name: string;
  description: string;
  category: string;
  active: boolean;
};

function one<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? value[0] ?? null : value;
}

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; ok?: string }>;
}) {
  const user = await requireUser();
  const params = await searchParams;
  if (!hasPermission(user, "admin", "users_view")) redirect("/");
  const admin = createAdminClient();

  const [{ data: profileData }, { data: departmentData }, { data: roleData }, { data: userRoleData }, { data: permissionData }] =
    await Promise.all([
      admin
        .from("profiles")
        .select(
          "id, employee_no, first_name, last_name, work_email, job_title, department_id, manager_id, employment_status, departments!profiles_department_id_fkey(name, code)",
        )
        .order("employee_no"),
      admin
        .from("departments")
        .select("id, code, name, department_type, parent_department_id, head_user_id, active")
        .order("code"),
      admin.from("roles").select("id, name, description, category, active").order("name"),
      admin.from("user_roles").select("user_id, role_id, department_id, is_primary"),
      admin.from("role_permissions").select("role_id"),
    ]);

  const profiles = (profileData ?? []) as unknown as ProfileRow[];
  const departments = (departmentData ?? []) as DepartmentRow[];
  const roles = (roleData ?? []) as RoleRow[];

  const profilesById = new Map(profiles.map((profile) => [profile.id, profile]));
  const departmentsById = new Map(departments.map((department) => [department.id, department]));
  const rolesById = new Map(roles.map((role) => [role.id, role]));

  const rolesByUser = new Map<string, { name: string; departmentId: number | null; isPrimary: boolean }[]>();
  for (const grant of userRoleData ?? []) {
    const role = rolesById.get(Number(grant.role_id));
    if (!role) continue;
    const list = rolesByUser.get(String(grant.user_id)) ?? [];
    list.push({
      name: role.name,
      departmentId: grant.department_id ? Number(grant.department_id) : null,
      isPrimary: Boolean(grant.is_primary),
    });
    rolesByUser.set(String(grant.user_id), list);
  }

  const permissionCounts = new Map<number, number>();
  for (const row of permissionData ?? []) {
    const roleId = Number(row.role_id);
    permissionCounts.set(roleId, (permissionCounts.get(roleId) ?? 0) + 1);
  }

  const canManageUsers = hasPermission(user, "admin", "users_manage");
  const canManageDepartments = hasPermission(user, "admin", "departments_manage");

  const userRows = profiles.map((profile) => {
    const department = one(profile.departments);
    const manager = profile.manager_id ? profilesById.get(profile.manager_id) : null;
    const grants = rolesByUser.get(profile.id) ?? [];
    return [
      <span key="emp" className="nowrap">
        {profile.employee_no}
      </span>,
      <span className="cell-user" key="person">
        <span className="avatar">{initials(`${profile.first_name} ${profile.last_name}`)}</span>
        <span>
          {profile.first_name} {profile.last_name}
          <span className="sub">{profile.work_email}</span>
        </span>
      </span>,
      profile.job_title || "—",
      department?.name ?? "Unassigned",
      manager ? `${manager.first_name} ${manager.last_name}` : "—",
      <span className="role-tags" key="roles">
        {grants.length ? (
          grants.map((grant) => (
            <span className="role-tag" key={`${grant.name}-${grant.departmentId ?? "global"}`}>
              {grant.name}
              {grant.departmentId ? ` · ${departmentsById.get(grant.departmentId)?.code ?? grant.departmentId}` : ""}
            </span>
          ))
        ) : (
          <span className="muted small">No role</span>
        )}
      </span>,
      <StatusPill key="status" status={profile.employment_status} />,
    ];
  });

  const headCount = new Map<number, number>();
  for (const profile of profiles) {
    if (!profile.department_id) continue;
    headCount.set(profile.department_id, (headCount.get(profile.department_id) ?? 0) + 1);
  }

  const departmentRows = departments.map((department) => {
    const head = department.head_user_id ? profilesById.get(department.head_user_id) : null;
    const parent = department.parent_department_id
      ? departmentsById.get(department.parent_department_id)
      : null;
    return [
      <Link key="code" className="table-link" href={`/departments/${department.code}`}>
        {department.code}
      </Link>,
      department.name,
      head ? `${head.first_name} ${head.last_name}` : "—",
      parent?.name ?? "—",
      <StatusPill key="type" status={department.department_type} />,
      `${headCount.get(department.id) ?? 0} staff`,
    ];
  });

  const roleRows = roles.map((role) => [
    <span key="name">
      {role.name}
      <span className="sub">{role.description || humanize(role.category)}</span>
    </span>,
    humanize(role.category),
    `${permissionCounts.get(role.id) ?? 0} permissions`,
    <StatusPill key="active" status={role.active ? "active" : "suspended"} />,
  ]);

  return (
    <>
      <PageHead
        eyebrow="Organization · Administration"
        title="Administration"
        subtitle="Users, departments and role assignments. Changes here are written to the audit trail."
        actions={
          <Link className="btn btn-sm" href="/search">
            <Icon name="search" size={14} /> Search records
          </Link>
        }
      />
      <Flash error={params.error} ok={params.ok} />

      <div className="stat-cards cols-3" style={{ marginBottom: 18 }}>
        <div className="stat-card">
          <div className="stat-top">
            <span className="stat-ico tone-blue">
              <Icon name="staff" size={16} />
            </span>
          </div>
          <strong>{profiles.length}</strong>
          <span>Active profiles</span>
        </div>
        <div className="stat-card">
          <div className="stat-top">
            <span className="stat-ico tone-violet">
              <Icon name="building" size={16} />
            </span>
          </div>
          <strong>{departments.length}</strong>
          <span>Departments</span>
        </div>
        <div className="stat-card">
          <div className="stat-top">
            <span className="stat-ico tone-green">
              <Icon name="shield" size={16} />
            </span>
          </div>
          <strong>{roles.length}</strong>
          <span>Roles</span>
        </div>
      </div>

      {canManageUsers ? (
        <details className="card card-pad form-card" style={{ marginBottom: 18 }}>
          <summary style={{ cursor: "pointer", fontSize: 12.5, fontWeight: 750, display: "flex", alignItems: "center", gap: 8 }}>
            <Icon name="plus" size={16} /> Add a user
          </summary>
          <form action={createUserAction} className="form-grid" style={{ marginTop: 16 }}>
            <div className="field">
              <label htmlFor="first_name">First name</label>
              <input id="first_name" name="first_name" required placeholder="Amina" />
            </div>
            <div className="field">
              <label htmlFor="last_name">Last name</label>
              <input id="last_name" name="last_name" required placeholder="Bello" />
            </div>
            <div className="field">
              <label htmlFor="employee_no">Employee number</label>
              <input id="employee_no" name="employee_no" required placeholder="EMP-303" />
            </div>
            <div className="field">
              <label htmlFor="email">Work email</label>
              <input id="email" type="email" name="email" required placeholder="name@rcs.example" />
            </div>
            <div className="field">
              <label htmlFor="job_title">Job title</label>
              <input id="job_title" name="job_title" placeholder="Field Officer" />
            </div>
            <div className="field">
              <label htmlFor="password">Temporary password</label>
              <input id="password" name="password" required minLength={8} defaultValue="Password123!" />
              <span className="hint">Share it securely; the user should change it after signing in.</span>
            </div>
            <div className="field">
              <label htmlFor="department_id">Department</label>
              <select id="department_id" name="department_id" defaultValue="">
                <option value="">No department</option>
                {departments.map((department) => (
                  <option key={department.id} value={department.id}>
                    {department.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="manager_id">Line manager</label>
              <select id="manager_id" name="manager_id" defaultValue="">
                <option value="">No manager</option>
                {profiles.map((profile) => (
                  <option key={profile.id} value={profile.id}>
                    {profile.first_name} {profile.last_name} — {profile.employee_no}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="role_id">Initial role</label>
              <select id="role_id" name="role_id" defaultValue="">
                <option value="">No role yet</option>
                {roles.map((role) => (
                  <option key={role.id} value={role.id}>
                    {role.name}
                  </option>
                ))}
              </select>
              <span className="hint">The role is scoped to the selected department.</span>
            </div>
            <div className="full form-actions">
              <button className="btn btn-primary" type="submit">
                <Icon name="plus" size={14} /> Create user
              </button>
            </div>
          </form>
        </details>
      ) : null}

      <SectionHead title="Users" subtitle={`${profiles.length} profile${profiles.length === 1 ? "" : "s"} in the directory.`} />
      <DataTable
        columns={["Employee no", "Name", "Job title", "Department", "Manager", "Roles", "Status"]}
        rows={userRows}
        empty="No profiles yet. Run the seed script or add a user."
      />

      {canManageDepartments ? (
        <details className="card card-pad form-card" style={{ margin: "18px 0" }}>
          <summary style={{ cursor: "pointer", fontSize: 12.5, fontWeight: 750, display: "flex", alignItems: "center", gap: 8 }}>
            <Icon name="building" size={16} /> Add a department
          </summary>
          <form action={createDepartmentAction} className="form-grid" style={{ marginTop: 16 }}>
            <div className="field">
              <label htmlFor="code">Code</label>
              <input id="code" name="code" required maxLength={8} placeholder="OPS" />
            </div>
            <div className="field">
              <label htmlFor="name">Name</label>
              <input id="name" name="name" required placeholder="Operations" />
            </div>
            <div className="field">
              <label htmlFor="department_type">Type</label>
              <select id="department_type" name="department_type" defaultValue="operational">
                <option value="operational">Operational</option>
                <option value="functional">Functional</option>
                <option value="oversight">Oversight</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="parent_code">Parent code</label>
              <input id="parent_code" name="parent_code" placeholder="MAN" />
              <span className="hint">Optional. Use an existing department code.</span>
            </div>
            <div className="full form-actions">
              <button className="btn btn-primary" type="submit">
                <Icon name="plus" size={14} /> Create department
              </button>
            </div>
          </form>
        </details>
      ) : null}

      <SectionHead title="Departments" subtitle="Reporting structure and provisional department heads." />
      <DataTable
        columns={["Code", "Name", "Head", "Parent", "Type", "Staff"]}
        rows={departmentRows}
        empty="No departments yet."
      />

      <div style={{ marginTop: 18 }}>
        <SectionHead title="Roles" subtitle="Permissions are attached to roles and granted to users per department." />
      </div>
      <DataTable
        columns={["Role", "Category", "Permissions", "State"]}
        rows={roleRows}
        empty="No roles yet."
      />

      <p className="page-footer">
        Signed in as {user.name} · {user.roleNames.join(", ") || "No role"}
      </p>
    </>
  );
}
