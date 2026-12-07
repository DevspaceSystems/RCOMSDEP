"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser, hasPermission } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { canAccessProject, PROJECT_STATUSES, TASK_PRIORITIES, ALL_TASK_STATUSES, scopedDepartmentIds } from "@/lib/data";
import { logAudit } from "@/lib/workflow";

function message(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong.";
}

function fail(path: string, error: unknown): never {
  redirect(`${path}?error=${encodeURIComponent(message(error))}`);
}

export async function createProjectAction(formData: FormData) {
  const user = await requireUser();
  const name = String(formData.get("name") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const status = String(formData.get("status") ?? "planning");
  const startDate = String(formData.get("start_date") ?? "") || null;
  const endDate = String(formData.get("end_date") ?? "") || null;
  const postedDepartmentId = Number(formData.get("department_id") ?? user.departmentId ?? 0);
  const departmentId = user.departmentId ?? postedDepartmentId;
  let projectId = 0;

  try {
    if (!hasPermission(user, "projects", "create")) throw new Error("Project creation is not permitted.");
    if (!name) throw new Error("Enter a project name.");
    if (!PROJECT_STATUSES.includes(status as (typeof PROJECT_STATUSES)[number])) {
      throw new Error("Choose a valid project status.");
    }
    if (!departmentId) throw new Error("Choose a department.");
    const scope = scopedDepartmentIds(user);
    if (scope && !scope.has(departmentId)) {
      throw new Error("Choose a department within your authorized scope.");
    }

    const admin = createAdminClient();
    const { data: reference, error: refError } = await admin.rpc("next_reference", { p_type: "project" });
    if (refError) throw new Error(refError.message);

    const { data, error } = await admin
      .from("projects")
      .insert({
        reference_no: String(reference),
        name,
        description,
        status,
        department_id: departmentId,
        owner_user_id: user.id,
        start_date: startDate,
        end_date: endDate,
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    projectId = Number(data.id);

    await logAudit(admin, { id: user.id, name: user.name }, "project_created", "project", String(projectId), {
      reference_no: reference,
      name,
    });
    revalidatePath("/projects");
  } catch (error) {
    fail("/projects", error);
  }

  redirect(`/projects/${projectId}?ok=${encodeURIComponent("Project created.")}`);
}

export async function updateProjectAction(formData: FormData) {
  const user = await requireUser();
  const projectId = Number(formData.get("project_id") ?? 0);
  const name = String(formData.get("name") ?? "").trim();
  const description = String(formData.get("description") ?? "");
  const status = String(formData.get("status") ?? "");
  const endDate = String(formData.get("end_date") ?? "") || null;

  try {
    if (!hasPermission(user, "projects", "edit")) throw new Error("Project editing is not permitted.");
    if (!PROJECT_STATUSES.includes(status as (typeof PROJECT_STATUSES)[number])) {
      throw new Error("Choose a valid project status.");
    }
    const admin = createAdminClient();
    const project = await canAccessProject(admin, user, projectId);
    if (!project) throw new Error("Project not found or not visible to you.");
    if (!name) throw new Error("Enter a project name.");

    const { error } = await admin
      .from("projects")
      .update({ name, description, status, end_date: endDate })
      .eq("id", projectId);
    if (error) throw new Error(error.message);
    await logAudit(admin, { id: user.id, name: user.name }, "project_updated", "project", String(projectId), {
      status,
    });
    revalidatePath("/projects");
    revalidatePath(`/projects/${projectId}`);
  } catch (error) {
    fail(`/projects/${projectId}`, error);
  }

  redirect(`/projects/${projectId}?ok=${encodeURIComponent("Project updated.")}`);
}

export async function createTaskAction(formData: FormData) {
  const user = await requireUser();
  const projectId = Number(formData.get("project_id") ?? 0);
  const title = String(formData.get("title") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const status = String(formData.get("status") ?? "todo");
  const priority = String(formData.get("priority") ?? "normal");
  const dueDate = String(formData.get("due_date") ?? "") || null;

  try {
    if (!hasPermission(user, "projects", "create")) throw new Error("Task creation is not permitted.");
    if (!title) throw new Error("Enter a task title.");
    if (!ALL_TASK_STATUSES.includes(status as (typeof ALL_TASK_STATUSES)[number])) {
      throw new Error("Choose a valid task column.");
    }
    if (!TASK_PRIORITIES.includes(priority as (typeof TASK_PRIORITIES)[number])) {
      throw new Error("Choose a valid priority.");
    }

    const admin = createAdminClient();
    const project = await canAccessProject(admin, user, projectId);
    if (!project) throw new Error("Project not found or not visible to you.");

    const { data: last } = await admin
      .from("project_tasks")
      .select("position")
      .eq("project_id", projectId)
      .eq("status", status)
      .order("position", { ascending: false })
      .limit(1)
      .maybeSingle();

    const { data, error } = await admin
      .from("project_tasks")
      .insert({
        project_id: projectId,
        title,
        description,
        status,
        owner_user_id: user.id,
        priority,
        due_date: dueDate,
        position: Number(last?.position ?? -1) + 1,
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    await logAudit(admin, { id: user.id, name: user.name }, "project_task_created", "project_task", String(data.id), {
      project_id: projectId,
      title,
    });
    revalidatePath(`/projects/${projectId}`);
    revalidatePath("/projects");
  } catch (error) {
    fail(`/projects/${projectId}`, error);
  }

  redirect(`/projects/${projectId}?ok=${encodeURIComponent("Task added.")}`);
}

export async function updateTaskAction(formData: FormData) {
  const user = await requireUser();
  const projectId = Number(formData.get("project_id") ?? 0);
  const taskId = Number(formData.get("task_id") ?? 0);
  const title = String(formData.get("title") ?? "").trim();
  const description = String(formData.get("description") ?? "");
  const priority = String(formData.get("priority") ?? "normal");
  const dueDate = String(formData.get("due_date") ?? "") || null;

  try {
    if (!hasPermission(user, "projects", "edit")) throw new Error("Task editing is not permitted.");
    if (!title) throw new Error("Enter a task title.");
    if (!TASK_PRIORITIES.includes(priority as (typeof TASK_PRIORITIES)[number])) {
      throw new Error("Choose a valid priority.");
    }

    const admin = createAdminClient();
    const project = await canAccessProject(admin, user, projectId);
    if (!project) throw new Error("Project not found or not visible to you.");

    const { data: task } = await admin
      .from("project_tasks")
      .select("id")
      .eq("id", taskId)
      .eq("project_id", projectId)
      .maybeSingle();
    if (!task) throw new Error("Task not found on this project.");

    const { error } = await admin
      .from("project_tasks")
      .update({ title, description, priority, due_date: dueDate })
      .eq("id", taskId);
    if (error) throw new Error(error.message);
    await logAudit(admin, { id: user.id, name: user.name }, "project_task_updated", "project_task", String(taskId), {
      project_id: projectId,
    });
    revalidatePath(`/projects/${projectId}`);
  } catch (error) {
    fail(`/projects/${projectId}`, error);
  }

  redirect(`/projects/${projectId}?ok=${encodeURIComponent("Task updated.")}`);
}

export async function duplicateTaskAction(formData: FormData) {
  const user = await requireUser();
  const projectId = Number(formData.get("project_id") ?? 0);
  const taskId = Number(formData.get("task_id") ?? 0);

  try {
    if (!hasPermission(user, "projects", "edit")) throw new Error("Task duplication is not permitted.");
    const admin = createAdminClient();
    const project = await canAccessProject(admin, user, projectId);
    if (!project) throw new Error("Project not found or not visible to you.");
    const { data: task } = await admin
      .from("project_tasks")
      .select("*")
      .eq("id", taskId)
      .eq("project_id", projectId)
      .maybeSingle();
    if (!task) throw new Error("Task not found.");

    const { data: last } = await admin
      .from("project_tasks")
      .select("position")
      .eq("project_id", projectId)
      .eq("status", task.status)
      .order("position", { ascending: false })
      .limit(1)
      .maybeSingle();

    const { data, error } = await admin
      .from("project_tasks")
      .insert({
        project_id: projectId,
        title: `${task.title} (copy)`,
        description: task.description,
        status: task.status,
        owner_user_id: task.owner_user_id ?? user.id,
        priority: task.priority,
        due_date: task.due_date,
        position: Number(last?.position ?? -1) + 1,
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    await logAudit(admin, { id: user.id, name: user.name }, "project_task_duplicated", "project_task", String(data.id), {
      title: task.title,
    });
    revalidatePath(`/projects/${projectId}`);
  } catch (error) {
    fail(`/projects/${projectId}`, error);
  }

  redirect(`/projects/${projectId}?ok=${encodeURIComponent("Task duplicated.")}`);
}

export async function deleteTaskAction(formData: FormData) {
  const user = await requireUser();
  const projectId = Number(formData.get("project_id") ?? 0);
  const taskId = Number(formData.get("task_id") ?? 0);

  try {
    if (!hasPermission(user, "projects", "edit")) throw new Error("Task deletion is not permitted.");
    const admin = createAdminClient();
    const project = await canAccessProject(admin, user, projectId);
    if (!project) throw new Error("Project not found or not visible to you.");
    const { data: task } = await admin
      .from("project_tasks")
      .select("id, title")
      .eq("id", taskId)
      .eq("project_id", projectId)
      .maybeSingle();
    if (!task) throw new Error("Task not found.");
    const { error } = await admin.from("project_tasks").delete().eq("id", taskId);
    if (error) throw new Error(error.message);
    await logAudit(admin, { id: user.id, name: user.name }, "project_task_deleted", "project_task", String(taskId), {
      title: task.title,
    });
    revalidatePath(`/projects/${projectId}`);
  } catch (error) {
    fail(`/projects/${projectId}`, error);
  }

  redirect(`/projects/${projectId}?ok=${encodeURIComponent("Task deleted.")}`);
}
