import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMemoForUser } from "@/lib/data";
import { formatDateTime, humanize } from "@/lib/format";
import { Icon } from "@/components/icon";
import { EmptyState, Flash, PageHead, StatusPill } from "@/components/ui";
import { decideMemoAction, submitMemoAction } from "../actions";

export default async function MemoDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; ok?: string }>;
}) {
  const user = await requireUser();
  const { id } = await params;
  const query = await searchParams;
  const memoId = Number(id);
  if (!Number.isInteger(memoId) || memoId <= 0) notFound();

  const admin = createAdminClient();
  const info = await getMemoForUser(admin, user, memoId);
  if (!info) notFound();

  const { memo, instance, pendingAction } = info;
  const stages = instance?.stages ?? [];
  const actions = instance?.actions ?? [];
  const canSubmit = memo.requester_id === user.id && ["draft", "returned"].includes(memo.status);

  return (
    <>
      <PageHead
        eyebrow={memo.memo_reference_no}
        title={memo.subject}
        subtitle={`${humanize(memo.type)} · ${info.departmentName} · created ${formatDateTime(memo.created_at)}`}
        actions={
          <>
            <StatusPill status={memo.status} />
            <Link className="btn" href="/memos">
              <Icon name="chevron-left" size={15} /> Back
            </Link>
          </>
        }
      />
      <Flash error={query.error} ok={query.ok} />

      <div className="detail-grid">
        <div className="stack">
          <div className="card card-pad">
            <div className="detail-meta" style={{ marginTop: 0 }}>
              <span>
                Requested by <strong>{info.requesterName}</strong>
              </span>
              <span>
                <Icon name="clock" size={12} />{" "}
                {formatDateTime(memo.submitted_at ?? memo.created_at)}
              </span>
              <span>
                <Icon name="building" size={12} /> {info.departmentName}
              </span>
            </div>
            <div className="divider" />
            <div className="detail-body memo-body-text">{memo.body}</div>

            {info.attachments.length ? (
              <>
                <div className="divider" />
                <div className="card-title" style={{ fontSize: 11, marginBottom: 4 }}>
                  Attachments
                </div>
                {info.attachments.map((attachment) => (
                  <div className="row" key={attachment.id} style={{ padding: "8px 0", borderBottom: "1px solid var(--line)" }}>
                    <span style={{ color: "var(--muted)" }}>
                      <Icon name="documents" size={15} />
                    </span>
                    <span style={{ fontSize: 11, fontWeight: 600 }}>
                      {attachment.original_name ?? attachment.filename}
                    </span>
                    <span className="muted small" style={{ marginLeft: "auto" }}>
                      {Math.round(Number(attachment.size_bytes ?? 0) / 1024)} KB
                    </span>
                  </div>
                ))}
              </>
            ) : null}
          </div>

          {pendingAction ? (
            <div className="card card-pad">
              <div className="card-title" style={{ marginBottom: 10 }}>
                <Icon name="approvals" size={16} /> Your decision
              </div>
              <form action={decideMemoAction}>
                <input type="hidden" name="memo_id" value={memo.id} />
                <div className="field">
                  <label htmlFor="comment">Comment</label>
                  <textarea
                    id="comment"
                    name="comment"
                    rows={3}
                    placeholder="Required when returning or rejecting. Optional for approval."
                  />
                </div>
                <div className="form-actions" style={{ justifyContent: "flex-start", marginTop: 12 }}>
                  <button className="btn btn-primary" name="decision" value="approve" type="submit">
                    <Icon name="check" size={15} /> Approve
                  </button>
                  <button className="btn" name="decision" value="return" type="submit">
                    Return for changes
                  </button>
                  <button className="btn btn-danger" name="decision" value="reject" type="submit">
                    Reject
                  </button>
                </div>
              </form>
            </div>
          ) : canSubmit ? (
            <div className="card card-pad">
              <div className="card-title" style={{ marginBottom: 6 }}>
                <Icon name="send" size={16} /> Ready to submit
              </div>
              <p className="muted small" style={{ marginBottom: 12 }}>
                Submitting starts the configured approval workflow for this memo type.
              </p>
              <form action={submitMemoAction}>
                <input type="hidden" name="memo_id" value={memo.id} />
                <button className="btn btn-primary" type="submit">
                  Submit for approval <Icon name="arrow-right" size={15} />
                </button>
              </form>
            </div>
          ) : null}
        </div>

        <div className="stack">
          <div className="card card-pad">
            <div className="card-head">
              <div className="card-title">
                <Icon name="clock" size={16} /> Approval trail
              </div>
            </div>
            {actions.length ? (
              <div className="timeline">
                {actions.map((action) => {
                  const stage = stages[Number(action.stage)] as { label?: string } | undefined;
                  const done = action.status !== "pending";
                  const rejected = action.decision === "reject" || action.status === "rejected";
                  const who = action.actor_name || action.assigned_name || "";
                  return (
                    <div className={`tl-item ${rejected ? "rejected" : done ? "done" : ""}`} key={action.id}>
                      <div className="tl-title">
                        {stage?.label ?? `Stage ${Number(action.stage) + 1}`} ·{" "}
                        {humanize(action.decision ?? action.status)}
                      </div>
                      <div className="tl-meta">
                        {who ? `${who} · ` : ""}
                        {action.acted_at ? formatDateTime(action.acted_at) : "Awaiting decision"}
                      </div>
                      {action.comment ? <div className="tl-comment">{action.comment}</div> : null}
                    </div>
                  );
                })}
              </div>
            ) : (
              <EmptyState
                icon="approvals"
                title="No workflow yet"
                message="Submit the memo to start the approval trail."
              />
            )}
          </div>
        </div>
      </div>
    </>
  );
}
