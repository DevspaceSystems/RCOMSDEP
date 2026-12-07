import Link from "next/link";
import { requireUser, hasPermission } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { listProjectsForUser, PROJECT_STATUSES, scopedDepartmentIds } from "@/lib/data";
import { formatDate, humanize } from "@/lib/format";
import { Icon } from "@/components/icon";
import { DataTable, Flash, PageHead, SectionHead, StatusPill } from "@/components/ui";
import { createProjectAction } from "./actions";

export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; ok?: string }>;
}) {
  const user = await requireUser();
  const admin = createAdminClient();
  const params = await searchParams;
  const projects = await listProjectsForUser(admin, user);
  const canCreate = hasPermission(user, "projects", "create");

  const { data: departments } = canCreate
    ? await admin.from("departments").select("id, name").eq("active", true).order("name")
    : { data: [] as { id: number; name: string }[] };
  const scope = scopedDepartmentIds(user);
  const scopedDepartments = (departments ?? []).filter(
    (department) => !scope || scope.has(Number(department.id)),
  );

  const rows = projects.map((project) => {
    const activity = project.total_tasks === 0 ? "idle" : project.open_tasks > 0 ? "active" : "completed";
    return [
      <Link key="ref" className="table-link" href={`/projects/${project.id}`}>
        {project.reference_no}
      </Link>,
      <span key="name">
        <Link className="table-link" href={`/projects/${project.id}`}>
          {project.name}
        </Link>
        <span className="sub">{project.department_name ?? ""}</span>
      </span>,
      <StatusPill key="status" status={project.status} />,
      <StatusPill key="activity" status={activity} />,
      <span key="progress" className="amount">
        {project.completion_pct}% done
      </span>,
      `${project.open_tasks} / ${project.total_tasks} open`,
      project.end_date ? formatDate(project.end_date) : "—",
      <span key="owner" className="muted small">
        {project.owner_name}
      </span>,
    ];
  });

  return (
    <>
      <PageHead
        eyebrow="Projects"
        title="Projects"
        subtitle="Track initiatives and projects — order and progress are visible on each Kanban board."
      />
      <Flash error={params.error} ok={params.ok} />

      {canCreate ? (
        <details className="card card-pad form-card" style={{ marginBottom: 18 }}>
          <summary style={{ cursor: "pointer", fontSize: 12.5, fontWeight: 750, display: "flex", alignItems: "center", gap: 8 }}>
            <Icon name="kanban" size={16} /> New project
          </summary>
          <form action={createProjectAction} className="form-grid" style={{ marginTop: 16 }}>
            <div className="field">
              <label htmlFor="name">Name</label>
              <input id="name" name="name" required placeholder="Marketing campaign" />
            </div>
            <div className="field">
              <label htmlFor="status">Status</label>
              <select id="status" name="status" defaultValue="planning">
                {PROJECT_STATUSES.slice(0, 3).map((status) => (
                  <option key={status} value={status}>
                    {humanize(status)}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="start_date">Start</label>
              <input id="start_date" type="date" name="start_date" />
            </div>
            <div className="field">
              <label htmlFor="end_date">End</label>
              <input id="end_date" type="date" name="end_date" />
            </div>
            {user.departmentId ? (
              <input type="hidden" name="department_id" value={user.departmentId} />
            ) : (
              <div className="field">
                <label htmlFor="department_id">Department</label>
                <select id="department_id" name="department_id" required defaultValue="">
                  <option value="" disabled>
                    Choose a department
                  </option>
                  {(scopedDepartments).map((department) => (
                    <option key={department.id} value={department.id}>
                      {department.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="field full">
              <label htmlFor="description">Description</label>
              <textarea id="description" name="description" rows={2} placeholder="What is this project about?" />
            </div>
            <div className="full form-actions">
              <button className="btn btn-primary" type="submit">
                Create project <Icon name="arrow-right" size={14} />
              </button>
            </div>
          </form>
        </details>
      ) : null}

      <SectionHead title="All projects" subtitle={`${projects.length} project${projects.length === 1 ? "" : "s"}.`} />
      <DataTable
        columns={["Ref", "Name", "Status", "Activity", "Progress", "Tasks", "End", "Owner"]}
        rows={rows}
        empty="No projects yet."
      />
      <p className="page-footer">Click a project to open its Kanban board. Drag cards to reorder between columns.</p>
    </>
  );
}
