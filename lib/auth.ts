import { cache } from "react";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

export type RoleRef = {
  id: number;
  name: string;
  departmentId: number | null;
};

export type CurrentUser = {
  id: string;
  employeeNo: string;
  firstName: string;
  lastName: string;
  name: string;
  email: string;
  jobTitle: string;
  departmentId: number | null;
  departmentName: string | null;
  departmentCode: string | null;
  managerId: string | null;
  managerName: string | null;
  status: string;
  roles: RoleRef[];
  roleNames: string[];
  permissions: string[];
  globalScope: boolean;
};

const ROLE_PRIORITY = [
  "SystemAdministrator",
  "Admin",
  "HOD",
  "Finance",
  "IT Support",
  "Front Desk",
  "Procurement",
  "Stores",
  "HR",
  "Management",
  "Employee",
];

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

type UserRoleRow = {
  role_id: number;
  department_id: number | null;
  roles: { name: string } | { name: string }[] | null;
};

function one<T>(value: T | T[] | null): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

/**
 * Resolve the signed-in Supabase user to an RCOMSDEP profile, roles and
 * permission strings. Cached for the duration of a single request.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  // The service-role key is required to resolve roles/permissions. Without it,
  // send the user back to the login page, which explains the missing setting.
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY && !process.env.SUPABASE_SECRET_KEY) return null;

  const admin = createAdminClient();
  const [{ data: profileData }, { data: roleData }] = await Promise.all([
    admin
      .from("profiles")
      .select("id, employee_no, first_name, last_name, work_email, job_title, department_id, manager_id, employment_status, departments!profiles_department_id_fkey(name, code)")
      .eq("id", user.id)
      .maybeSingle(),
    admin
      .from("user_roles")
      .select("role_id, department_id, roles(name)")
      .eq("user_id", user.id)
      .lte("effective_from", new Date().toISOString().slice(0, 10))
      .or(`effective_to.is.null,effective_to.gte.${new Date().toISOString().slice(0, 10)}`),
  ]);

  const profile = profileData as unknown as ProfileRow | null;
  if (!profile) return null;
  // Suspended or deactivated staff must not keep an application session.
  if (profile.employment_status !== "active") return null;

  const department = one(profile.departments);
  const roleRows = (roleData ?? []) as unknown as UserRoleRow[];
  const roles: RoleRef[] = roleRows
    .map((row) => {
      const role = one(row.roles);
      return role ? { id: row.role_id, name: role.name, departmentId: row.department_id } : null;
    })
    .filter((role): role is RoleRef => Boolean(role));

  const roleIds = [...new Set(roles.map((role) => role.id))];
  let permissions: string[] = [];
  if (roleIds.length) {
    const { data: permData } = await admin
      .from("role_permissions")
      .select("permissions(resource, action)")
      .in("role_id", roleIds);
    permissions = [
      ...new Set(
        ((permData ?? []) as unknown as { permissions: { resource: string; action: string } | { resource: string; action: string }[] | null }[])
          .map((row) => one(row.permissions))
          .filter((perm): perm is { resource: string; action: string } => Boolean(perm))
          .map((perm) => `${perm.resource}:${perm.action}`),
      ),
    ];
  }

  let managerName: string | null = null;
  if (profile.manager_id) {
    const { data: manager } = await admin
      .from("profiles")
      .select("first_name, last_name")
      .eq("id", profile.manager_id)
      .maybeSingle();
    if (manager) managerName = `${manager.first_name} ${manager.last_name}`;
  }

  const roleNames = roles.map((role) => role.name);
  // Only platform/oversight roles are organization-wide. A role grant with no
  // department must not silently widen an ordinary user's visibility.
  const globalScope = roleNames.includes("SystemAdministrator") || roleNames.includes("Management");

  return {
    id: profile.id,
    employeeNo: profile.employee_no,
    firstName: profile.first_name,
    lastName: profile.last_name,
    name: `${profile.first_name} ${profile.last_name}`.trim(),
    email: profile.work_email,
    jobTitle: profile.job_title,
    departmentId: profile.department_id,
    departmentName: department?.name ?? null,
    departmentCode: department?.code ?? null,
    managerId: profile.manager_id,
    managerName,
    status: profile.employment_status,
    roles,
    roleNames,
    permissions,
    globalScope,
  };
});

export function hasPermission(user: CurrentUser | null, resource: string, action: string) {
  return Boolean(user?.permissions.includes(`${resource}:${action}`));
}

export function hasAnyPermission(user: CurrentUser | null, pairs: [string, string][]) {
  return pairs.some(([resource, action]) => hasPermission(user, resource, action));
}

export function hasRole(user: CurrentUser | null, role: string) {
  return Boolean(user?.roleNames.includes(role));
}

export function primaryRole(user: CurrentUser | null) {
  if (!user) return "Employee";
  return ROLE_PRIORITY.find((role) => user.roleNames.includes(role)) ?? user.roleNames[0] ?? "Employee";
}

export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export function requirePermission(user: CurrentUser, resource: string, action: string) {
  if (!hasPermission(user, resource, action)) {
    throw new Error(`Not authorized: ${resource}:${action}`);
  }
}
