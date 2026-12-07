import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { getApprovalTasks } from "@/lib/data";
import { formatDateTime, humanize } from "@/lib/format";
import { Icon } from "@/components/icon";
import { EmptyState, Flash, PageHead, StatusPill } from "@/components/ui";
import { decideApprovalAction } from "./actions";

export default async function ApprovalsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; ok?: string }>;
}) {
  const user = await requireUser();
  const admin = createAdminClient();
  const params = await searchParams;
  const tasks = await getApprovalTasks(admin, user);

  return (
    <>
      <PageHead
        eyebrow="Workflow · Inbox"
        title="Approvals"
        subtitle="Requests assigned to you. Routing is data-driven and decisions are recorded in the audit trail."
        actions={
          <span className="page-count">
            <strong>{tasks.length}</strong> pending
          </span>
        }
      />
      <Flash error={params.error} ok={params.ok} />

      {tasks.length ? (
        tasks.map((task) => (
          <div className="card card-pad" style={{ marginBottom: 12 }} key={task.actionId}>
            <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
              <div style={{ minWidth: 0 }}>
                <p className="eyebrow">
                  {humanize(task.module)} · {task.stageLabel}
                </p>
                <Link className="table-link" style={{ fontSize: 15, display: "block", marginTop: 5 }} href={task.href}>
                  {task.title || "Untitled request"}
                </Link>
                <div className="detail-meta" style={{ marginTop: 5 }}>
                  <span>
                    <Icon name="clock" size={12} /> {formatDateTime(task.createdAt)}
                  </span>
                  <span>
                    <Icon name="staff" size={12} /> {task.initiatorName}
                  </span>
                  <span>
                    <Icon name="building" size={12} /> {task.departmentName}
                  </span>
                </div>
              </div>
              <StatusPill status="pending" />
            </div>

            <form action={decideApprovalAction} className="row" style={{ marginTop: 14, gap: 8, flexWrap: "wrap" }}>
              <input type="hidden" name="action_id" value={task.actionId} />
              <input
                type="text"
                name="comment"
                placeholder="Comment (required when returning or rejecting)"
                style={{
                  flex: 1,
                  minWidth: 220,
                  border: "1px solid var(--line-2)",
                  borderRadius: 8,
                  padding: "8px 11px",
                  fontSize: 11,
                  background: "#fbfcfe",
                }}
              />
              <button className="btn btn-primary" name="decision" value="approve" type="submit">
                <Icon name="check" size={14} /> Approve
              </button>
              <button className="btn" name="decision" value="return" type="submit">
                Return
              </button>
              <button className="btn btn-danger" name="decision" value="reject" type="submit">
                Reject
              </button>
            </form>
          </div>
        ))
      ) : (
        <EmptyState
          icon="check-circle"
          title="You’re all caught up"
          message="No approval tasks are waiting on you right now."
          action={
            <Link className="btn btn-sm btn-soft" href="/memos">
              Browse memos
            </Link>
          }
        />
      )}

      <p className="page-footer">Delegated approvals appear here for the active delegation period.</p>
    </>
  );
}
