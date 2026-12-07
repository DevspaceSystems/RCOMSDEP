import type { SupabaseClient } from "@supabase/supabase-js";
import { hasPermission, type CurrentUser } from "@/lib/auth";
import { getApprovalInbox, getInstanceView, linkFor } from "@/lib/workflow";

export type MemoRow = {
  id: number;
  memo_reference_no: string;
  type: string;
  subject: string;
  body: string;
  status: string;
  requester_id: string;
  department_id: number | null;
  current_stage: number;
  version: number;
  submitted_at: string | null;
  created_at: string;
  updated_at: string;
};

export type MemoListItem = MemoRow & {
  requester_name: string;
  department_name: string;
};

export type ProjectRow = {
  id: number;
  reference_no: string;
  name: string;
  description: string;
  status: string;
  owner_user_id: string;
  department_id: number | null;
  start_date: string | null;
  end_date: string | null;
  archived: boolean;
  created_at: string;
  updated_at: string;
};

export type ProjectTaskRow = {
  id: number;
  project_id: number;
  title: string;
  description: string;
  status: string;
  owner_user_id: string | null;
  priority: string;
  due_date: string | null;
  position: number;
  created_at: string;
  updated_at: string;
};

export type ProjectSummary = ProjectRow & {
  owner_name: string;
  department_name: string;
  open_tasks: number;
  total_tasks: number;
  completion_pct: number;
};

export type ProjectBoard = ProjectRow & {
  owner_name: string;
  department_name: string;
  tasks: Record<string, (ProjectTaskRow & { owner_name: string })[]>;
  columns: string[];
  total: number;
  done: number;
};

export const BOARD_COLUMNS = ["todo", "in_progress", "in_review", "done"] as const;
export const ALL_TASK_STATUSES = ["todo", "in_progress", "in_review", "done", "cancelled"] as const;
export const PROJECT_STATUSES = ["planning", "active", "on_hold", "completed", "cancelled"] as const;
export const TASK_PRIORITIES = ["low", "normal", "high", "urgent"] as const;

export function scopedDepartmentIds(user: CurrentUser) {
  if (user.globalScope) return null;
  const ids = new Set<number>();
  if (user.departmentId) ids.add(user.departmentId);
  for (const role of user.roles) {
    if (role.departmentId) ids.add(role.departmentId);
  }
  return ids;
}

async function profileMap(admin: SupabaseClient, ids: (string | null)[]) {
  const unique = [...new Set(ids.filter((id): id is string => Boolean(id)))];
  const map = new Map<string, { name: string; email: string }>();
  if (!unique.length) return map;
  const { data } = await admin.from("profiles").select("id, first_name, last_name, work_email").in("id", unique);
  for (const row of data ?? []) {
    map.set(String(row.id), {
      name: `${row.first_name ?? ""} ${row.last_name ?? ""}`.trim() || String(row.work_email ?? ""),
      email: String(row.work_email ?? ""),
    });
  }
  return map;
}

async function departmentMap(admin: SupabaseClient, ids: (number | null)[]) {
  const unique = [...new Set(ids.filter((id): id is number => Boolean(id)))];
  const map = new Map<number, string>();
  if (!unique.length) return map;
  const { data } = await admin.from("departments").select("id, name").in("id", unique);
  for (const row of data ?? []) map.set(Number(row.id), String(row.name));
  return map;
}

type MemoAccess = {
  departmentIds: Set<number> | null;
  workflowRecordIds: Set<string>;
  bccIds: Set<number>;
  canManage: boolean;
};

async function memoAccess(admin: SupabaseClient, user: CurrentUser): Promise<MemoAccess> {
  const assignedActions = await admin
    .from("workflow_actions")
    .select("instance_id")
    .eq("assigned_to_user_id", user.id);
  const instanceIds = [...new Set((assignedActions.data ?? []).map((row) => Number(row.instance_id)))];
  const workflowRecordIds = new Set<string>();

  if (instanceIds.length) {
    const { data: instances } = await admin
      .from("workflow_instances")
      .select("record_id, record_kind")
      .in("id", instanceIds)
      .eq("record_kind", "memo");
    for (const row of instances ?? []) workflowRecordIds.add(String(row.record_id));
  }

  const { data: owned } = await admin
    .from("workflow_instances")
    .select("record_id")
    .eq("record_kind", "memo")
    .eq("owner_user_id", user.id)
    .eq("status", "in_progress");
  for (const row of owned ?? []) workflowRecordIds.add(String(row.record_id));

  const { data: bcc } = await admin
    .from("memo_recipients")
    .select("memo_id")
    .eq("user_id", user.id)
    .eq("role", "bcc");
  const bccIds = new Set((bcc ?? []).map((row) => Number(row.memo_id)));

  return {
    departmentIds: scopedDepartmentIds(user),
    workflowRecordIds,
    bccIds,
    canManage: hasPermission(user, "memos", "manage"),
  };
}

function canSeeMemo(access: MemoAccess, user: CurrentUser, memo: MemoRow) {
  if (memo.requester_id === user.id) return true;
  if (access.canManage) return true;
  if (memo.department_id && access.departmentIds?.has(Number(memo.department_id))) return true;
  if (!access.departmentIds) return true;
  if (access.workflowRecordIds.has(String(memo.id))) return true;
  if (access.bccIds.has(Number(memo.id))) return true;
  return false;
}

export async function listMemosForUser(
  admin: SupabaseClient,
  user: CurrentUser,
  opts: { status?: string; search?: string; limit?: number; offset?: number } = {},
) {
  if (!hasPermission(user, "memos", "read")) {
    return { items: [] as MemoListItem[], total: 0, statusCounts: new Map<string, number>() };
  }
  const access = await memoAccess(admin, user);
  let query = admin
    .from("memos")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(300);

  if (opts.status) query = query.eq("status", opts.status);

  const { data, error } = await query;
  if (error) throw new Error(error.message);

  const term = String(opts.search ?? "").trim().toLowerCase();
  const filtered = ((data ?? []) as MemoRow[])
    .filter((memo) => canSeeMemo(access, user, memo))
    .filter((memo) => {
      if (!term) return true;
      return (
        memo.subject.toLowerCase().includes(term) ||
        memo.body.toLowerCase().includes(term) ||
        memo.memo_reference_no.toLowerCase().includes(term)
      );
    });

  const offset = opts.offset ?? 0;
  const limit = opts.limit ?? 100;
  const page = filtered.slice(offset, offset + limit);

  const profiles = await profileMap(admin, page.map((memo) => memo.requester_id));
  const departments = await departmentMap(admin, page.map((memo) => memo.department_id));

  const items: MemoListItem[] = page.map((memo) => ({
    ...memo,
    requester_name: profiles.get(memo.requester_id)?.name ?? "Unknown",
    department_name: memo.department_id ? departments.get(Number(memo.department_id)) ?? "Unassigned" : "Unassigned",
  }));

  const statusCounts = new Map<string, number>();
  for (const memo of filtered) {
    const key = String(memo.status);
    statusCounts.set(key, (statusCounts.get(key) ?? 0) + 1);
  }

  return { items, total: filtered.length, statusCounts };
}

export async function getMemoForUser(admin: SupabaseClient, user: CurrentUser, memoId: number) {
  if (!hasPermission(user, "memos", "read")) return null;
  const access = await memoAccess(admin, user);
  const { data: memo, error } = await admin.from("memos").select("*").eq("id", memoId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!memo) return null;
  if (!canSeeMemo(access, user, memo as MemoRow)) return null;

  const [{ data: attachments }, { data: recipients }, profiles, departments] = await Promise.all([
    admin.from("memo_attachments").select("*").eq("memo_id", memoId).order("id"),
    admin.from("memo_recipients").select("*").eq("memo_id", memoId).order("id"),
    profileMap(admin, [String(memo.requester_id)]),
    departmentMap(admin, [memo.department_id ? Number(memo.department_id) : null]),
  ]);

  const { data: instanceRow } = await admin
    .from("workflow_instances")
    .select("*")
    .eq("record_kind", "memo")
    .eq("record_id", String(memoId))
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();

  const instance = instanceRow ? await getInstanceView(admin, Number(instanceRow.id)) : null;
  const pendingAction =
    instance?.actions.find(
      (action) => action.status === "pending" && String(action.assigned_to_user_id) === user.id,
    ) ?? null;

  const canSeeBcc = hasPermission(user, "memos", "manage");
  const visibleRecipients = (recipients ?? [])
    .filter((recipient) => recipient.role !== "bcc" || canSeeBcc || String(recipient.user_id) === user.id)
    .map((recipient) => ({ ...recipient, role: String(recipient.role) }));

  return {
    memo: memo as MemoRow,
    requesterName: profiles.get(String(memo.requester_id))?.name ?? "Unknown",
    departmentName: memo.department_id
      ? departments.get(Number(memo.department_id)) ?? "Unassigned"
      : "Unassigned",
    attachments: attachments ?? [],
    recipients: visibleRecipients,
    instance,
    pendingAction,
  };
}

export async function getApprovalTasks(admin: SupabaseClient, user: CurrentUser) {
  const tasks = await getApprovalInbox(admin, user.id);
  if (!tasks.length) return [];

  const { data: instances } = await admin
    .from("workflow_instances")
    .select("id, definition_id, initiator_id, department_id, created_at")
    .in("id", [...new Set(tasks.map((task) => task.instanceId))]);
  const instanceMap = new Map((instances ?? []).map((row) => [Number(row.id), row]));

  const definitionIds = [...new Set((instances ?? []).map((row) => Number(row.definition_id)))];
  const { data: defs } = definitionIds.length
    ? await admin.from("workflow_definitions").select("id, stages").in("id", definitionIds)
    : { data: [] as { id: number; stages: unknown }[] };
  const stagesByDefinition = new Map<number, unknown[]>();
  for (const def of defs ?? []) {
    stagesByDefinition.set(Number(def.id), Array.isArray(def.stages) ? (def.stages as unknown[]) : []);
  }

  const profiles = await profileMap(
    admin,
    tasks.flatMap((task) => {
      const instance = instanceMap.get(task.instanceId);
      return [task.initiatorId, instance?.initiator_id ? String(instance.initiator_id) : null];
    }),
  );
  const departments = await departmentMap(
    admin,
    tasks.map((task) => {
      const instance = instanceMap.get(task.instanceId);
      return instance?.department_id ? Number(instance.department_id) : null;
    }),
  );

  return tasks.map((task) => {
    const instance = instanceMap.get(task.instanceId);
    const stages = instance ? stagesByDefinition.get(Number(instance.definition_id)) ?? [] : [];
    const stage = stages[task.stage] as { label?: string } | undefined;
    return {
      ...task,
      href: linkFor(task.recordKind, task.recordId),
      stageLabel: stage?.label ?? `Stage ${task.stage + 1}`,
      initiatorName: profiles.get(task.initiatorId)?.name ?? "Unknown",
      departmentName: task.departmentId ? departments.get(task.departmentId) ?? "Unassigned" : "Unassigned",
    };
  });
}

function canSeeProject(user: CurrentUser, project: ProjectRow, departments: Set<number> | null) {
  if (!departments) return true;
  if (project.owner_user_id === user.id) return true;
  return project.department_id ? departments.has(Number(project.department_id)) : false;
}

export async function listProjectsForUser(admin: SupabaseClient, user: CurrentUser): Promise<ProjectSummary[]> {
  if (!hasPermission(user, "projects", "view")) return [];
  const scopeIds = scopedDepartmentIds(user);
  const { data, error } = await admin
    .from("projects")
    .select("*")
    .eq("archived", false)
    .order("updated_at", { ascending: false });
  if (error) throw new Error(error.message);

  const projects = ((data ?? []) as ProjectRow[]).filter((project) => canSeeProject(user, project, scopeIds));
  const ids = projects.map((project) => project.id);
  const { data: tasks } = ids.length
    ? await admin.from("project_tasks").select("project_id, status").in("project_id", ids)
    : { data: [] as { project_id: number; status: string }[] };

  const stats = new Map<number, { total: number; open: number }>();
  for (const task of tasks ?? []) {
    const entry = stats.get(Number(task.project_id)) ?? { total: 0, open: 0 };
    entry.total += 1;
    if (!["done", "cancelled"].includes(String(task.status))) entry.open += 1;
    stats.set(Number(task.project_id), entry);
  }

  const profiles = await profileMap(admin, projects.map((project) => project.owner_user_id));
  const departmentNames = await departmentMap(admin, projects.map((project) => project.department_id));
  return projects.map((project) => {
    const entry = stats.get(project.id) ?? { total: 0, open: 0 };
    return {
      ...project,
      owner_name: profiles.get(project.owner_user_id)?.name ?? "Unassigned",
      department_name: project.department_id ? departmentNames.get(Number(project.department_id)) ?? "Unassigned" : "Unassigned",
      open_tasks: entry.open,
      total_tasks: entry.total,
      completion_pct: entry.total ? Math.round(((entry.total - entry.open) / entry.total) * 100) : 0,
    };
  });
}

export async function getProjectBoard(admin: SupabaseClient, user: CurrentUser, projectId: number): Promise<ProjectBoard | null> {
  if (!hasPermission(user, "projects", "view")) return null;
  const { data, error } = await admin.from("projects").select("*").eq("id", projectId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  const project = data as ProjectRow;
  if (!canSeeProject(user, project, scopedDepartmentIds(user))) return null;

  const { data: taskRows, error: taskError } = await admin
    .from("project_tasks")
    .select("*")
    .eq("project_id", projectId)
    .order("position", { ascending: true })
    .order("id", { ascending: true });
  if (taskError) throw new Error(taskError.message);

  const tasks = (taskRows ?? []) as ProjectTaskRow[];
  const profiles = await profileMap(admin, tasks.map((task) => task.owner_user_id));
  const withNames = tasks.map((task) => ({
    ...task,
    owner_name: task.owner_user_id ? profiles.get(task.owner_user_id)?.name ?? "" : "",
  }));

  const grouped: Record<string, (ProjectTaskRow & { owner_name: string })[]> = {};
  for (const status of [...BOARD_COLUMNS, "cancelled"]) grouped[status] = [];
  for (const task of withNames) {
    if (!grouped[task.status]) grouped[task.status] = [];
    grouped[task.status].push(task);
  }

  const departments = await departmentMap(admin, [project.department_id]);
  const owners = await profileMap(admin, [project.owner_user_id]);

  return {
    ...project,
    owner_name: owners.get(project.owner_user_id)?.name ?? "Unassigned",
    department_name: project.department_id ? departments.get(Number(project.department_id)) ?? "Unassigned" : "Unassigned",
    tasks: grouped,
    columns: [...BOARD_COLUMNS],
    total: tasks.filter((task) => task.status !== "cancelled").length,
    done: tasks.filter((task) => task.status === "done").length,
  };
}

export async function getTaskForUser(admin: SupabaseClient, user: CurrentUser, projectId: number, taskId: number) {
  const board = await getProjectBoard(admin, user, projectId);
  if (!board) return null;
  const all = Object.values(board.tasks).flat();
  return all.find((task) => task.id === taskId) ?? null;
}

export async function canAccessProject(
  admin: SupabaseClient,
  user: CurrentUser,
  projectId: number,
) {
  if (!hasPermission(user, "projects", "view")) return null;
  const { data } = await admin.from("projects").select("*").eq("id", projectId).maybeSingle();
  if (!data) return null;
  const project = data as ProjectRow;
  return canSeeProject(user, project, scopedDepartmentIds(user)) ? project : null;
}

export async function getDashboardData(admin: SupabaseClient, user: CurrentUser) {
  const [memoResult, projectResult] = await Promise.all([
    listMemosForUser(admin, user, { limit: 6 }),
    listProjectsForUser(admin, user),
  ]);

  const { data: pendingActions } = await admin
    .from("workflow_actions")
    .select("instance_id")
    .eq("assigned_to_user_id", user.id)
    .eq("status", "pending");
  const pendingInstanceIds = [...new Set((pendingActions ?? []).map((row) => Number(row.instance_id)))];
  let pendingInstances: { id: number; title: string; record_kind: string; record_id: string; created_at: string }[] = [];
  if (pendingInstanceIds.length) {
    const { data } = await admin
      .from("workflow_instances")
      .select("id, title, record_kind, record_id, created_at")
      .in("id", pendingInstanceIds)
      .eq("status", "in_progress")
      .order("created_at", { ascending: true });
    pendingInstances = data ?? [];
  }

  const [{ count: unread }, { data: notifications }] = await Promise.all([
    admin
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("recipient_user_id", user.id)
      .is("read_at", null),
    admin
      .from("notifications")
      .select("id, type, title, body, link, read_at, created_at")
      .eq("recipient_user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(4),
  ]);

  const statusCounts = memoResult.statusCounts;

  return {
    memos: memoResult.items,
    memoTotal: memoResult.total,
    projects: projectResult,
    pending: pendingInstances,
    unread: unread ?? 0,
    notifications: notifications ?? [],
    statusCounts,
  };
}

export async function searchEverything(admin: SupabaseClient, user: CurrentUser, term: string) {
  const trimmed = term.trim();
  if (!trimmed) return { memos: [], projects: [], tasks: [], people: [] };

  const [memoResult, projects] = await Promise.all([
    listMemosForUser(admin, user, { search: trimmed, limit: 20 }),
    listProjectsForUser(admin, user),
  ]);

  const matchingProjects = projects.filter((project) =>
    `${project.name} ${project.description} ${project.reference_no}`.toLowerCase().includes(trimmed.toLowerCase()),
  );

  let tasks: (ProjectTaskRow & { project_name: string })[] = [];
  if (projects.length) {
    const like = trimmed.replace(/[%_,()]/g, " ").trim() || trimmed;
    const { data } = await admin
      .from("project_tasks")
      .select("*")
      .in("project_id", projects.map((project) => project.id))
      .or(`title.ilike.%${like}%,description.ilike.%${like}%`)
      .limit(20);
    const projectMap = new Map(projects.map((project) => [project.id, project.name]));
    tasks = ((data ?? []) as ProjectTaskRow[]).map((task) => ({
      ...task,
      project_name: projectMap.get(Number(task.project_id)) ?? "Project",
    }));
  }

  let people: { id: string; name: string; email: string; job_title: string }[] = [];
  if (hasPermission(user, "admin", "users_view")) {
    const like = trimmed.replace(/[%_,()]/g, " ").trim() || trimmed;
    const { data } = await admin
      .from("profiles")
      .select("id, first_name, last_name, work_email, job_title")
      .or(`first_name.ilike.%${like}%,last_name.ilike.%${like}%,work_email.ilike.%${like}%`)
      .limit(20);
    people = (data ?? []).map((row) => ({
      id: String(row.id),
      name: `${row.first_name ?? ""} ${row.last_name ?? ""}`.trim(),
      email: String(row.work_email ?? ""),
      job_title: String(row.job_title ?? ""),
    }));
  }

  return { memos: memoResult.items, projects: matchingProjects, tasks, people };
}

export async function listNotifications(admin: SupabaseClient, user: CurrentUser) {
  const [{ data, error }, { count }] = await Promise.all([
    admin
      .from("notifications")
      .select("*")
      .eq("recipient_user_id", user.id)
      .order("created_at", { ascending: false })
      .limit(100),
    admin
      .from("notifications")
      .select("id", { count: "exact", head: true })
      .eq("recipient_user_id", user.id)
      .is("read_at", null),
  ]);
  if (error) throw new Error(error.message);
  return { notifications: data ?? [], unread: count ?? 0 };
}
