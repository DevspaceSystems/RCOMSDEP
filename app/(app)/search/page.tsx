import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { searchEverything } from "@/lib/data";
import { formatDate, humanize } from "@/lib/format";
import { Icon } from "@/components/icon";
import { EmptyState, PageHead, StatusPill } from "@/components/ui";

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const user = await requireUser();
  const params = await searchParams;
  const term = String(params.q ?? "").trim();
  const admin = createAdminClient();
  const results = term ? await searchEverything(admin, user, term) : { memos: [], projects: [], tasks: [], people: [] };
  const total = results.memos.length + results.projects.length + results.tasks.length + results.people.length;

  return (
    <>
      <PageHead
        eyebrow="Workspace · Search"
        title="Search"
        subtitle="Find memos, projects, tasks and people you are allowed to see."
      />

      <div className="card card-pad" style={{ marginBottom: 18 }}>
        <form method="get" action="/search" className="row" style={{ gap: 8 }}>
          <div className="search-box" style={{ position: "relative", flex: 1 }}>
            <Icon name="search" size={17} />
            <input
              type="search"
              name="q"
              defaultValue={term}
              placeholder="Search references, subjects, project names, people…"
              autoFocus
              style={{ paddingLeft: 40, width: "100%" }}
            />
          </div>
          <button className="btn btn-primary" type="submit">
            Search
          </button>
        </form>
      </div>

      {!term ? (
        <EmptyState
          icon="search"
          title="Search the whole workspace"
          message="Results are permission-filtered: you only see records you are authorized to discover."
        />
      ) : total === 0 ? (
        <EmptyState
          icon="search"
          title={`No results for “${term}”`}
          message="Try a reference number, a person's name, a memo subject or a project name."
          action={
            <Link className="btn btn-sm btn-soft" href="/memos">
              Browse memos
            </Link>
          }
        />
      ) : (
        <>
          <p className="muted small" style={{ marginBottom: 14 }}>
            {total} result{total === 1 ? "" : "s"} for <strong>{term}</strong>
          </p>

          {results.memos.length ? (
            <div className="card card-pad search-result-group">
              <div className="card-head">
                <div className="card-title">
                  <Icon name="memo" size={16} /> Memos
                  <span className="pill-count">{results.memos.length}</span>
                </div>
              </div>
              <div className="stack">
                {results.memos.map((memo) => (
                  <Link className="search-result" href={`/memos/${memo.id}`} key={memo.id}>
                    <span className="result-icon">
                      <Icon name="memo" size={15} />
                    </span>
                    <span style={{ minWidth: 0, flex: 1 }}>
                      <strong>{memo.subject}</strong>
                      <span>
                        {memo.memo_reference_no} · {memo.requester_name} · {memo.department_name} ·{" "}
                        {humanize(memo.type)} · {formatDate(memo.created_at)}
                      </span>
                    </span>
                    <StatusPill status={memo.status} />
                  </Link>
                ))}
              </div>
            </div>
          ) : null}

          {results.projects.length ? (
            <div className="card card-pad search-result-group">
              <div className="card-head">
                <div className="card-title">
                  <Icon name="kanban" size={16} /> Projects
                  <span className="pill-count">{results.projects.length}</span>
                </div>
              </div>
              <div className="stack">
                {results.projects.map((project) => (
                  <Link className="search-result" href={`/projects/${project.id}`} key={project.id}>
                    <span className="result-icon">
                      <Icon name="kanban" size={15} />
                    </span>
                    <span style={{ minWidth: 0, flex: 1 }}>
                      <strong>{project.name}</strong>
                      <span>
                        {project.reference_no} · {project.department_name} · {project.open_tasks} open of{" "}
                        {project.total_tasks} tasks
                      </span>
                    </span>
                    <StatusPill status={project.status} />
                  </Link>
                ))}
              </div>
            </div>
          ) : null}

          {results.tasks.length ? (
            <div className="card card-pad search-result-group">
              <div className="card-head">
                <div className="card-title">
                  <Icon name="check-circle" size={16} /> Tasks
                  <span className="pill-count">{results.tasks.length}</span>
                </div>
              </div>
              <div className="stack">
                {results.tasks.map((task) => (
                  <Link
                    className="search-result"
                    href={`/projects/${task.project_id}?editTask=${task.id}`}
                    key={task.id}
                  >
                    <span className="result-icon">
                      <Icon name="check-circle" size={15} />
                    </span>
                    <span style={{ minWidth: 0, flex: 1 }}>
                      <strong>{task.title}</strong>
                      <span>
                        {task.project_name} · {humanize(task.status)}
                        {task.due_date ? ` · due ${formatDate(task.due_date)}` : ""}
                      </span>
                    </span>
                    <StatusPill status={task.priority} />
                  </Link>
                ))}
              </div>
            </div>
          ) : null}

          {results.people.length ? (
            <div className="card card-pad search-result-group">
              <div className="card-head">
                <div className="card-title">
                  <Icon name="staff" size={16} /> People
                  <span className="pill-count">{results.people.length}</span>
                </div>
              </div>
              <div className="stack">
                {results.people.map((person) => (
                  <div className="search-result" key={person.id}>
                    <span className="result-icon">
                      <Icon name="staff" size={15} />
                    </span>
                    <span style={{ minWidth: 0, flex: 1 }}>
                      <strong>{person.name}</strong>
                      <span>
                        {person.email}
                        {person.job_title ? ` · ${person.job_title}` : ""}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </>
      )}

      <p className="page-footer">Search respects department scope and module permissions.</p>
    </>
  );
}
