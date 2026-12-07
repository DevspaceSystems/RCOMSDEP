import { requireUser, hasPermission } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDate, humanize } from "@/lib/format";
import { EmptyState, PageHead, StatusPill } from "@/components/ui";
import { createLeaveAction, setLeaveStatusAction } from "./actions";

export default async function LeavePage() {
  const user = await requireUser();
  const admin = createAdminClient();
  const canApply = hasPermission(user, "leave", "apply") || hasPermission(user, "leave", "manage");
  const canApprove = hasPermission(user, "leave", "approve") || hasPermission(user, "leave", "manage");
  const isQueue = hasPermission(user, "leave", "view_queue") || canApprove;

  const { data: rows } = await admin.from("leave_requests").select("*").order("created_at", { ascending: false }).limit(100);
  const visible = (rows ?? []).filter((r) => isQueue || String(r.user_id) === user.id);

  return (
    <>
      <PageHead eyebrow="Human Resources · Leave" title="Leave" subtitle="Applications, balances and approval routing." />
      {visible.length === 0 ? <EmptyState icon="leave" title="No leave requests" message="No leave requests to show." /> : (
        <div className="stack" style={{ gap: 12 }}>
          {visible.map((r) => {
            const status = String(r.status); const isOwner = String(r.user_id) === user.id;
            return (
              <div className="card card-pad" key={r.id}>
                <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}><span className="mono small muted">{r.reference_no}</span><span className="status-pill">{humanize(r.leave_type)}</span><StatusPill status={status} /></div>
                <div className="card-title" style={{ marginTop: 4 }}>{formatDate(r.start_date)} → {formatDate(r.end_date)} <span className="muted small">({r.days} day{Number(r.days) === 1 ? "" : "s"})</span></div>
                {r.reason ? <p className="small muted" style={{ whiteSpace: "pre-wrap" }}>{r.reason}</p> : null}
                {(canApprove && status === "pending") || (isOwner && (status === "pending" || status === "approved")) ? (
                  <form action={setLeaveStatusAction} className="row" style={{ gap: 8, marginTop: 10, alignItems: "center", flexWrap: "wrap" }}>
                    <input type="hidden" name="id" value={r.id} />
                    <select name="status" defaultValue={status}>
                      <option value="pending">Pending</option>
                      {canApprove ? <><option value="approved">Approved</option><option value="rejected">Rejected</option></> : null}
                      <option value="cancelled">Cancelled</option>
                    </select>
                    <button className="btn btn-sm" type="submit">Update</button>
                  </form>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
      {canApply ? (
        <section className="card card-pad form-card" style={{ marginTop: 18 }}>
          <h2 className="card-title">Apply for leave</h2>
          <form action={createLeaveAction} className="form-grid cols-3" style={{ marginTop: 16 }}>
            <div className="field"><label htmlFor="lv-type">Type</label>
              <select id="lv-type" name="leave_type" defaultValue="annual">
                <option value="annual">Annual</option><option value="sick">Sick</option><option value="maternity">Maternity</option><option value="unpaid">Unpaid</option><option value="other">Other</option>
              </select>
            </div>
            <div className="field"><label htmlFor="lv-start">Start</label><input id="lv-start" name="start_date" type="date" required /></div>
            <div className="field"><label htmlFor="lv-end">End</label><input id="lv-end" name="end_date" type="date" required /></div>
            <div className="field full"><label htmlFor="lv-reason">Reason</label><textarea id="lv-reason" name="reason" rows={3} placeholder="Add context for your approver…" /></div>
            <div className="form-actions full">
              <button className="btn btn-primary" type="submit">Submit request</button>
            </div>
          </form>
        </section>
      ) : null}
    </>
  );
}
