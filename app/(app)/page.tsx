import Link from "next/link";
import { requireUser, hasPermission } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { getDashboardData } from "@/lib/data";
import { greeting, humanize, relativeTime } from "@/lib/format";
import { linkFor } from "@/lib/workflow";
import { Icon } from "@/components/icon";
import { EmptyState, SectionHead, StatusPill } from "@/components/ui";

const HERO_ART = (
  <svg viewBox="0 0 420 230" fill="none" aria-hidden="true">
    <rect x="30" y="96" width="92" height="134" rx="5" fill="#e2ecfa" />
    <rect x="52" y="116" width="16" height="12" rx="2" fill="#c9dcf5" />
    <rect x="80" y="116" width="16" height="12" rx="2" fill="#c9dcf5" />
    <rect x="52" y="140" width="16" height="12" rx="2" fill="#c9dcf5" />
    <rect x="80" y="140" width="16" height="12" rx="2" fill="#c9dcf5" />
    <rect x="52" y="164" width="16" height="12" rx="2" fill="#c9dcf5" />
    <rect x="80" y="164" width="16" height="12" rx="2" fill="#c9dcf5" />
    <rect x="136" y="62" width="112" height="168" rx="5" fill="#d7e6fa" />
    <rect x="158" y="84" width="20" height="14" rx="2" fill="#b7d1f1" />
    <rect x="190" y="84" width="20" height="14" rx="2" fill="#b7d1f1" />
    <rect x="222" y="84" width="20" height="14" rx="2" fill="#b7d1f1" />
    <rect x="158" y="112" width="20" height="14" rx="2" fill="#b7d1f1" />
    <rect x="190" y="112" width="20" height="14" rx="2" fill="#b7d1f1" />
    <rect x="222" y="112" width="20" height="14" rx="2" fill="#b7d1f1" />
    <rect x="158" y="140" width="20" height="14" rx="2" fill="#b7d1f1" />
    <rect x="190" y="140" width="20" height="14" rx="2" fill="#b7d1f1" />
    <rect x="222" y="140" width="20" height="14" rx="2" fill="#b7d1f1" />
    <rect x="158" y="168" width="20" height="14" rx="2" fill="#b7d1f1" />
    <rect x="190" y="168" width="20" height="14" rx="2" fill="#b7d1f1" />
    <rect x="222" y="168" width="20" height="14" rx="2" fill="#b7d1f1" />
    <rect x="262" y="108" width="96" height="122" rx="5" fill="#cfe0f7" />
    <rect x="282" y="128" width="18" height="12" rx="2" fill="#aecdf0" />
    <rect x="312" y="128" width="18" height="12" rx="2" fill="#aecdf0" />
    <rect x="282" y="152" width="18" height="12" rx="2" fill="#aecdf0" />
    <rect x="312" y="152" width="18" height="12" rx="2" fill="#aecdf0" />
    <rect x="282" y="176" width="18" height="12" rx="2" fill="#aecdf0" />
    <rect x="312" y="176" width="18" height="12" rx="2" fill="#aecdf0" />
    <circle cx="384" cy="196" r="26" fill="#dcebf7" />
    <rect x="378" y="196" width="12" height="34" rx="4" fill="#c3d9ee" />
    <circle cx="22" cy="208" r="18" fill="#e3eef8" />
    <rect x="17" y="208" width="10" height="22" rx="3" fill="#cfdfef" />
  </svg>
);

export default async function DashboardPage() {
  const user = await requireUser();
  const admin = createAdminClient();
  const data = await getDashboardData(admin, user);

  const today = new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  })
    .format(new Date())
    .toUpperCase();

  const activeProjects = data.projects.filter((project) => project.status === "active").length;
  const approved = data.statusCounts.get("approved") ?? 0;
  const submitted = data.statusCounts.get("submitted") ?? 0;
  const returned = data.statusCounts.get("returned") ?? 0;

  const chart = [
    ["Memos", data.memoTotal],
    ["Projects", data.projects.length],
    ["Approved", approved],
    ["Submitted", submitted],
  ] as const;
  const maxChart = Math.max(1, ...chart.map(([, value]) => value));

  const quick = [
    hasPermission(user, "memos", "create")
      ? { label: "Create memo", hint: "Send a circular", href: "/memos/new", icon: "memo", tone: "tone-blue" }
      : null,
    hasPermission(user, "projects", "create")
      ? { label: "New project", hint: "Start a board", href: "/projects", icon: "kanban", tone: "tone-green" }
      : null,
    hasPermission(user, "workflows", "inbox")
      ? { label: "Approvals", hint: "Decide requests", href: "/approvals", icon: "approvals", tone: "tone-violet" }
      : null,
    hasPermission(user, "admin", "users_view")
      ? { label: "Administration", hint: "Users and roles", href: "/admin", icon: "settings", tone: "tone-orange" }
      : null,
    { label: "Search", hint: "Find anything", href: "/search", icon: "search", tone: "tone-blue" },
  ].filter((tile): tile is NonNullable<typeof tile> => Boolean(tile));

  return (
    <>
      <div className="hero">
        <div className="hero-art">{HERO_ART}</div>
        <div className="hero-content">
          <p className="hero-date">{today}</p>
          <h1>
            {greeting()}, <span className="accent">{user.firstName}.</span>
          </h1>
          <p>
            Your workspace is ready. Here&apos;s what&apos;s happening across{" "}
            {user.departmentName ?? "the organization"} today.
          </p>
        </div>
      </div>

      <div className="card quick-card">
        <div className="card-head">
          <div className="card-title">
            <Icon name="bolt" size={17} /> Quick actions
          </div>
          <Link className="card-link" href="/search">
            View all <Icon name="arrow-right" size={13} />
          </Link>
        </div>
        <div className="quick-grid">
          {quick.map((tile) => (
            <Link className="quick-tile" href={tile.href} key={tile.label}>
              <span className={`quick-ico ${tile.tone}`}>
                <Icon name={tile.icon} size={18} />
              </span>
              <span>
                <strong>{tile.label}</strong>
                <span>{tile.hint}</span>
              </span>
            </Link>
          ))}
        </div>
      </div>

      <div className="dash-grid">
        <div className="dash-col">
          <div className="activity-card">
            <div className="card-head">
              <div className="card-title">
                <Icon name="bolt" size={16} /> Your activity
              </div>
              <span className="month-pill">
                Live <Icon name="chevron-down" size={12} />
              </span>
            </div>
            <div className="activity-body">
              <div className="activity-stats">
                <div className="activity-stat">
                  <span className="ico blue">
                    <Icon name="clock" size={13} /> Pending
                  </span>
                  <strong>{data.pending.length}</strong>
                  <span>Actions</span>
                </div>
                <div className="activity-stat">
                  <span className="ico green">
                    <Icon name="refresh" size={13} /> In progress
                  </span>
                  <strong>{submitted}</strong>
                  <span>Memos</span>
                </div>
                <div className="activity-stat">
                  <span className="ico violet">
                    <Icon name="check" size={13} /> Completed
                  </span>
                  <strong>{approved}</strong>
                  <span>Approved</span>
                </div>
              </div>
              <div className="activity-chart">
                {chart.map(([label, value], index) => (
                  <span
                    className={`bar${index % 2 ? " dim" : ""}`}
                    key={label}
                    style={{ height: 8 + Math.round((value / maxChart) * 62) }}
                    title={`${label}: ${value}`}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="card card-pad">
            <div className="card-head">
              <div className="card-title">
                <Icon name="approvals" size={16} /> Waiting on you
              </div>
              <Link className="card-link" href="/approvals">
                Approvals <Icon name="arrow-right" size={13} />
              </Link>
            </div>
            {data.pending.length ? (
              <div className="stack">
                {data.pending.slice(0, 5).map((instance) => (
                  <Link className="cal-item" href={linkFor(instance.record_kind, instance.record_id)} key={instance.id}>
                    <span className="cal-date">
                      <small>{humanize(instance.record_kind).slice(0, 3).toUpperCase()}</small>
                      <strong>#{String(instance.id).padStart(2, "0")}</strong>
                      <em>OPEN</em>
                    </span>
                    <span className="cal-main">
                      <strong>{instance.title}</strong>
                      <span className="cal-meta">
                        <span>
                          <Icon name="clock" size={11} /> {relativeTime(instance.created_at)}
                        </span>
                        <span>
                          <Icon name="approvals" size={11} /> {humanize(instance.record_kind)}
                        </span>
                      </span>
                    </span>
                  </Link>
                ))}
              </div>
            ) : (
              <EmptyState
                icon="check-circle"
                title="Inbox zero"
                message="No approval tasks are waiting on you. Requests you submit will appear here for their approvers."
                action={
                  <Link className="btn btn-sm btn-soft" href="/memos">
                    Open memos
                  </Link>
                }
              />
            )}
          </div>

          <div className="card card-pad">
            <div className="card-head">
              <div className="card-title">
                <Icon name="kanban" size={16} /> Projects
              </div>
              <Link className="card-link" href="/projects">
                All projects <Icon name="arrow-right" size={13} />
              </Link>
            </div>
            {data.projects.length ? (
              <div className="stack">
                {data.projects.slice(0, 3).map((project) => (
                  <Link className="row" href={`/projects/${project.id}`} key={project.id} style={{ justifyContent: "space-between", gap: 12 }}>
                    <span style={{ minWidth: 0 }}>
                      <strong style={{ display: "block", fontSize: 12 }}>{project.name}</strong>
                      <span className="muted small">
                        {project.reference_no} · {project.open_tasks} open of {project.total_tasks}
                      </span>
                    </span>
                    <span className="row" style={{ gap: 8 }}>
                      <span className="amount small">{project.completion_pct}%</span>
                      <StatusPill status={project.status} />
                    </span>
                  </Link>
                ))}
              </div>
            ) : (
              <EmptyState
                icon="kanban"
                title="No projects yet"
                message="Projects you own or that belong to your department will show up here."
              />
            )}
          </div>
        </div>

        <div className="dash-col">
          <div className="card card-pad">
            <div className="card-head">
              <div className="card-title">
                <Icon name="memo" size={16} /> Recent memos
              </div>
              <Link className="card-link" href="/memos">
                View all <Icon name="arrow-right" size={13} />
              </Link>
            </div>
            {data.memos.length ? (
              <div className="stack">
                {data.memos.slice(0, 5).map((memo) => (
                  <Link className="search-result" href={`/memos/${memo.id}`} key={memo.id}>
                    <span className="result-icon">
                      <Icon name="memo" size={15} />
                    </span>
                    <span style={{ minWidth: 0 }}>
                      <strong>{memo.subject}</strong>
                      <span>
                        {memo.memo_reference_no} · {memo.requester_name} · {humanize(memo.type)}
                      </span>
                    </span>
                    <StatusPill status={memo.status} />
                  </Link>
                ))}
              </div>
            ) : (
              <EmptyState
                icon="memo"
                title="No memos yet"
                message="Draft your first memo and route it for approval."
                action={
                  hasPermission(user, "memos", "create") ? (
                    <Link className="btn btn-sm btn-soft" href="/memos/new">
                      New memo
                    </Link>
                  ) : undefined
                }
              />
            )}
          </div>

          <div className="card card-pad">
            <div className="card-head">
              <div className="card-title">
                <Icon name="bell" size={16} /> Notifications
              </div>
              <Link className="card-link" href="/notifications">
                Open <Icon name="arrow-right" size={13} />
              </Link>
            </div>
            {data.notifications.length ? (
              <div className="stack">
                {data.notifications.map((notification) => (
                  <Link className="search-result" href={notification.link?.startsWith("/") ? notification.link : "/notifications"} key={notification.id}>
                    <span className="result-icon">
                      <Icon name="bell" size={15} />
                    </span>
                    <span style={{ minWidth: 0 }}>
                      <strong>{notification.title}</strong>
                      <span>
                        {relativeTime(notification.created_at)}
                        {notification.body ? ` · ${notification.body}` : ""}
                      </span>
                    </span>
                  </Link>
                ))}
              </div>
            ) : (
              <EmptyState icon="message" title="Nothing new" message="Notifications appear here as records move." />
            )}
          </div>

          <div className="promo-card">
            <div>
              <h3>
                Empowering
                <br />
                Productivity.
              </h3>
              <p>Every record, request and approval in one connected workspace.</p>
            </div>
            <Link className="promo-arrow" href={user.departmentCode ? `/search?q=${user.departmentCode}` : "/search"} aria-label="Search the workspace">
              <Icon name="arrow-right" size={16} />
            </Link>
          </div>
        </div>
      </div>

      <SectionHead title="At a glance" subtitle="All data is scoped to your roles and department." />
      <div className="stat-cards">
        <div className="stat-card">
          <div className="stat-top">
            <span className="stat-ico tone-blue">
              <Icon name="memo" size={16} />
            </span>
          </div>
          <strong>{data.memoTotal}</strong>
          <span>Visible memos</span>
        </div>
        <div className="stat-card">
          <div className="stat-top">
            <span className="stat-ico tone-violet">
              <Icon name="kanban" size={16} />
            </span>
          </div>
          <strong>{activeProjects}</strong>
          <span>Active projects</span>
        </div>
        <div className="stat-card">
          <div className="stat-top">
            <span className="stat-ico tone-green">
              <Icon name="approvals" size={16} />
            </span>
          </div>
          <strong>{data.pending.length}</strong>
          <span>Pending approvals</span>
        </div>
        <div className="stat-card">
          <div className="stat-top">
            <span className="stat-ico tone-orange">
              <Icon name="refresh" size={16} />
            </span>
          </div>
          <strong>{returned}</strong>
          <span>Returned for changes</span>
        </div>
      </div>

      <p className="page-footer">
        {data.unread} unread notification{data.unread === 1 ? "" : "s"} · {user.roleNames.join(", ") || "No role assigned"}
      </p>
    </>
  );
}
