import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, hasPermission } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { getProjectBoard, getTaskForUser, PROJECT_STATUSES, TASK_PRIORITIES, ALL_TASK_STATUSES } from "@/lib/data";
import { formatDate, humanize } from "@/lib/format";
import { Icon } from "@/components/icon";
import { Flash, PageHead, StatusPill } from "@/components/ui";
import { KanbanBoard } from "@/components/kanban-board";
import { createTaskAction, updateProjectAction, updateTaskAction } from "../actions";

export default async function ProjectBoardPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ editTask?: string; newTask?: string; error?: string; ok?: string }>;
}) {
  const user = await requireUser();
  const { id } = await params;
  const query = await searchParams;
  const projectId = Number(id);
  if (!Number.isInteger(projectId) || projectId <= 0) notFound();

  const admin = createAdminClient();
  const project = await getProjectBoard(admin, user, projectId);
  if (!project) notFound();

  const canEdit = hasPermission(user, "projects", "edit");
  const canCreate = hasPermission(user, "projects", "create");

  if (query.editTask) {
    const taskId = Number(query.editTask);
    const task = Number.isInteger(taskId) ? await getTaskForUser(admin, user, projectId, taskId) : null;
    if (!task) notFound();

    return (
      <>
        <PageHead
          eyebrow={project.reference_no}
          title={`Edit card — ${task.title}`}
          subtitle="Update the card, then return to the board. Drag cards to change their column."
          actions={
            <Link className="btn" href={`/projects/${projectId}`}>
              <Icon name="chevron-left" size={14} /> Back to board
            </Link>
          }
        />
        <Flash error={query.error} ok={query.ok} />
        <div className="card card-pad" style={{ maxWidth: 640 }}>
          <form action={updateTaskAction} className="form-grid">
            <input type="hidden" name="project_id" value={projectId} />
            <input type="hidden" name="task_id" value={task.id} />
            <div className="field full">
              <label htmlFor="title">Title</label>
              <input id="title" type="text" name="title" required defaultValue={task.title} />
            </div>
            <div className="field full">
              <label htmlFor="description">Description</label>
              <textarea id="description" name="description" rows={4} defaultValue={task.description} />
            </div>
            <div className="field">
              <label htmlFor="priority">Priority</label>
              <select id="priority" name="priority" defaultValue={task.priority}>
                {TASK_PRIORITIES.map((priority) => (
                  <option key={priority} value={priority}>
                    {humanize(priority)}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="due_date">Due date</label>
              <input id="due_date" type="date" name="due_date" defaultValue={task.due_date ?? ""} />
            </div>
            <div className="full form-actions">
              <Link className="btn" href={`/projects/${projectId}`}>
                Cancel
              </Link>
              <button className="btn btn-primary" type="submit">
                Save card
              </button>
            </div>
          </form>
        </div>
        <p className="page-footer">Column: {humanize(task.status)} · owner {task.owner_name || "Unassigned"}</p>
      </>
    );
  }

  const initial: Record<string, { id: number; title: string; description: string; status: string; priority: string; due_date: string | null; owner_name: string }[]> = {};
  for (const status of [...ALL_TASK_STATUSES]) {
    initial[status] = (project.tasks[status] ?? []).map((task) => ({
      id: task.id,
      title: task.title,
      description: task.description,
      status: task.status,
      priority: task.priority,
      due_date: task.due_date,
      owner_name: task.owner_name,
    }));
  }

  const defaultColumn = ALL_TASK_STATUSES.includes(query.newTask as (typeof ALL_TASK_STATUSES)[number])
    ? String(query.newTask)
    : "todo";

  return (
    <>
      <PageHead
        eyebrow={project.reference_no}
        title={project.name}
        subtitle={`Created ${formatDate(project.created_at)}${project.end_date ? ` · due ${formatDate(project.end_date)}` : ""} · ${project.done}/${project.total} done`}
        actions={
          <>
            <StatusPill status={project.status} />
            <Link className="btn" href="/projects">
              <Icon name="chevron-left" size={14} /> Projects
            </Link>
          </>
        }
      />
      <div className="kanban-tip">
        <Icon name="eye" size={15} /> Drag cards between columns to move them. Drops reorder the column they land in.
      </div>
      <Flash error={query.error} ok={query.ok} />

      <div className="row" style={{ gap: 10, marginBottom: 12, flexWrap: "wrap" }}>
        <span className="muted small">
          Owner {project.owner_name} · {project.department_name}
        </span>
      </div>

      {canCreate ? (
        <details className="board-new-task" open={query.newTask !== undefined} style={{ marginBottom: 12 }}>
          <summary style={{ cursor: "pointer", fontSize: 11.5, fontWeight: 650 }}>+ New task</summary>
          <form action={createTaskAction} className="form-grid" style={{ marginTop: 10 }}>
            <input type="hidden" name="project_id" value={projectId} />
            <div className="field full">
              <label htmlFor="task-title">Title</label>
              <input id="task-title" name="title" required placeholder="What needs doing?" />
            </div>
            <div className="field">
              <label htmlFor="task-status">Column</label>
              <select id="task-status" name="status" defaultValue={defaultColumn}>
                {ALL_TASK_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {humanize(status)}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="task-priority">Priority</label>
              <select id="task-priority" name="priority" defaultValue="normal">
                {TASK_PRIORITIES.map((priority) => (
                  <option key={priority} value={priority}>
                    {humanize(priority)}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="task-due">Due date</label>
              <input id="task-due" type="date" name="due_date" />
            </div>
            <div className="field full">
              <label htmlFor="task-description">Description</label>
              <textarea id="task-description" name="description" rows={2} placeholder="Context, steps, links…" />
            </div>
            <div className="full form-actions">
              <button className="btn btn-primary btn-sm" type="submit">
                Add task
              </button>
            </div>
          </form>
        </details>
      ) : null}

      {canEdit ? (
        <details className="card card-pad" style={{ marginBottom: 12 }}>
          <summary style={{ cursor: "pointer", fontSize: 12, fontWeight: 650 }}>Settings</summary>
          <form action={updateProjectAction} className="form-grid" style={{ marginTop: 12 }}>
            <input type="hidden" name="project_id" value={projectId} />
            <div className="field">
              <label htmlFor="project-name">Name</label>
              <input id="project-name" type="text" name="name" required defaultValue={project.name} />
            </div>
            <div className="field">
              <label htmlFor="project-status">Status</label>
              <select id="project-status" name="status" defaultValue={project.status}>
                {PROJECT_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {humanize(status)}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="project-end">End date</label>
              <input id="project-end" type="date" name="end_date" defaultValue={project.end_date ?? ""} />
            </div>
            <div className="field full">
              <label htmlFor="project-description">Description</label>
              <textarea id="project-description" name="description" rows={2} defaultValue={project.description} />
            </div>
            <div className="full form-actions">
              <button className="btn btn-primary btn-sm" type="submit">
                Save changes
              </button>
            </div>
          </form>
        </details>
      ) : null}

      <KanbanBoard projectId={projectId} initial={initial} canEdit={canEdit} canCreate={canCreate} />
    </>
  );
}
