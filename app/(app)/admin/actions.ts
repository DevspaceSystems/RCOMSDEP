"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { hasPermission, requireUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { logAudit } from "@/lib/workflow";

function message(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong.";
}

function fail(path: string, error: unknown): never {
  redirect(`${path}?error=${encodeURIComponent(message(error))}`);
}

export async function createUserAction(formData: FormData) {
  const user = await requireUser();
  const firstName = String(formData.get("first_name") ?? "").trim();
  const lastName = String(formData.get("last_name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const employeeNo = String(formData.get("employee_no") ?? "").trim().toUpperCase();
  const jobTitle = String(formData.get("job_title") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const departmentId = Number(formData.get("department_id") ?? 0) || null;
  const managerId = String(formData.get("manager_id") ?? "").trim() || null;
  const roleId = Number(formData.get("role_id") ?? 0) || null;

  try {
    if (!hasPermission(user, "admin", "users_manage")) throw new Error("User management is not permitted.");
    if (!firstName || !lastName) throw new Error("Enter the first and last name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Enter a valid work email address.");
    if (!employeeNo) throw new Error("Enter the employee number.");
    if (!/^[A-Z0-9][A-Z0-9-]{1,19}$/.test(employeeNo)) {
      throw new Error("Use an employee number like EMP-303 (letters, digits and hyphens).");
    }
    if (password.length < 8) throw new Error("The temporary password must be at least 8 characters.");

    const admin = createAdminClient();

    let roleName: string | null = null;
    if (roleId) {
      const { data: role, error: roleReadError } = await admin
        .from("roles")
        .select("name")
        .eq("id", roleId)
        .maybeSingle();
      if (roleReadError) throw new Error(roleReadError.message);
      roleName = role?.name ? String(role.name) : null;
      if (!roleName) throw new Error("Choose a valid role.");
      if (
        ["SystemAdministrator", "Management"].includes(roleName) &&
        !user.roleNames.includes("SystemAdministrator")
      ) {
        throw new Error("Only a System Administrator can grant that role.");
      }
    }

    const { data: existing } = await admin
      .from("profiles")
      .select("id")
      .or(`work_email.eq.${email},employee_no.eq.${employeeNo}`)
      .limit(1)
      .maybeSingle();
    if (existing) throw new Error("A profile already uses that email or employee number.");

    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        employee_no: employeeNo,
        first_name: firstName,
        last_name: lastName,
        job_title: jobTitle,
      },
    });
    if (createError) throw new Error(createError.message);
    const newUserId = created.user?.id;
    if (!newUserId) throw new Error("Supabase did not return the new user id.");

    try {
      const { error: profileError } = await admin.from("profiles").upsert(
        {
          id: newUserId,
          employee_no: employeeNo,
          first_name: firstName,
          last_name: lastName,
          work_email: email,
          job_title: jobTitle,
          department_id: departmentId,
          manager_id: managerId,
          employment_status: "active",
        },
        { onConflict: "id" },
      );
      if (profileError) throw new Error(profileError.message);

      if (roleId) {
        const { error: roleError } = await admin.from("user_roles").insert({
          user_id: newUserId,
          role_id: roleId,
          department_id: departmentId,
          is_primary: true,
        });
        if (roleError) throw new Error(roleError.message);
      }
    } catch (setupError) {
      // Do not leave an auth user without a usable profile.
      await admin.auth.admin.deleteUser(newUserId).catch(() => undefined);
      throw setupError;
    }

    await logAudit(admin, { id: user.id, name: user.name }, "user_created", "profile", newUserId, {
      email,
      employee_no: employeeNo,
      role_id: roleId,
    });

    revalidatePath("/admin");
  } catch (error) {
    fail("/admin", error);
  }

  redirect(`/admin?ok=${encodeURIComponent("User created. Share the temporary password securely and ask them to change it.")}`);
}

export async function createDepartmentAction(formData: FormData) {
  const user = await requireUser();
  const code = String(formData.get("code") ?? "").trim().toUpperCase();
  const name = String(formData.get("name") ?? "").trim();
  const type = String(formData.get("department_type") ?? "operational");
  const parentCode = String(formData.get("parent_code") ?? "").trim().toUpperCase();

  try {
    if (!hasPermission(user, "admin", "departments_manage")) {
      throw new Error("Department management is not permitted.");
    }
    if (!/^[A-Z0-9]{2,8}$/.test(code)) throw new Error("Use a short code (2–8 letters or digits).");
    if (!name) throw new Error("Enter the department name.");
    if (!["operational", "functional", "oversight"].includes(type)) {
      throw new Error("Choose a valid department type.");
    }

    const admin = createAdminClient();
    let parentId: number | null = null;
    if (parentCode) {
      const { data: parent } = await admin.from("departments").select("id").eq("code", parentCode).maybeSingle();
      if (!parent) throw new Error(`Unknown parent department code: ${parentCode}`);
      parentId = Number(parent.id);
    }

    const { error } = await admin.from("departments").insert({
      code,
      name,
      department_type: type,
      parent_department_id: parentId,
      active: true,
    });
    if (error) throw new Error(error.message);

    await logAudit(admin, { id: user.id, name: user.name }, "department_created", "department", code, {
      name,
      type,
    });
    revalidatePath("/admin");
  } catch (error) {
    fail("/admin", error);
  }

  redirect(`/admin?ok=${encodeURIComponent("Department created.")}`);
}
