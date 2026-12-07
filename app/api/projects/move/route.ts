import { NextResponse } from "next/server";
import { getCurrentUser, hasPermission } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { canAccessProject, ALL_TASK_STATUSES } from "@/lib/data";
import { logAudit } from "@/lib/workflow";

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  if (!hasPermission(user, "projects", "edit")) {
    return NextResponse.json({ error: "You do not have permission to move project tasks." }, { status: 403 });
  }

  let body: { taskId?: number; status?: string; index?: number };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const taskId = Number(body.taskId);
  const status = String(body.status ?? "");
  const rawIndex = body.index === undefined || body.index === null ? null : Number(body.index);

  if (!Number.isInteger(taskId) || taskId <= 0) {
    return NextResponse.json({ error: "Task is missing." }, { status: 400 });
  }
  if (!ALL_TASK_STATUSES.includes(status as (typeof ALL_TASK_STATUSES)[number])) {
    return NextResponse.json({ error: "Invalid task column." }, { status: 400 });
  }
  if (rawIndex !== null && (!Number.isInteger(rawIndex) || rawIndex < 0)) {
    return NextResponse.json({ error: "Invalid drop position." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: task, error: taskError } = await admin
    .from("project_tasks")
    .select("*")
    .eq("id", taskId)
    .maybeSingle();
  if (taskError) return NextResponse.json({ error: taskError.message }, { status: 500 });
  if (!task) return NextResponse.json({ error: "Task not found." }, { status: 404 });

  const project = await canAccessProject(admin, user, Number(task.project_id));
  if (!project) return NextResponse.json({ error: "Project not visible." }, { status: 403 });

  const { data: columnRows, error: columnError } = await admin
    .from("project_tasks")
    .select("id")
    .eq("project_id", task.project_id)
    .eq("status", status)
    .order("position", { ascending: true })
    .order("id", { ascending: true });
  if (columnError) return NextResponse.json({ error: columnError.message }, { status: 500 });

  const column = (columnRows ?? []).map((row) => Number(row.id)).filter((id) => id !== taskId);
  const index = rawIndex === null ? column.length : Math.min(rawIndex, column.length);
  column.splice(index, 0, taskId);

  for (let position = 0; position < column.length; position += 1) {
    const { error } = await admin
      .from("project_tasks")
      .update({ status, position })
      .eq("id", column[position]);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  }

  await logAudit(admin, { id: user.id, name: user.name }, "project_task_moved", "project_task", String(taskId), {
    status,
    position: index,
  });

  return NextResponse.json({ ok: true });
}
