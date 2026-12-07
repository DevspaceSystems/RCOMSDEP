import { requireUser, hasPermission } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDate, humanize } from "@/lib/format";
import { Icon } from "@/components/icon";
import { EmptyState, PageHead, StatusPill } from "@/components/ui";
import { createPettyCashAction, setPettyCashStatusAction } from "./actions";

const NEXT = ["draft", "submitted", "approved", "rejected", "paid", "closed"];

export default async function PettyCashPage() {
  const user = await requireUser();
  const admin = createAdminClient();
  const canCreate = hasPermission(user, "pettycash", "create") || hasPermission(user, "pettycash", "manage");
  const canApprove = hasPermission(user, "pettycash", "approve") || hasPermission(user, "pettycash", "manage");
  const canManage = hasPermission(user, "pettycash", "manage");

  const { data: rows } = await admin.from("petty_cash_requests").select("*").order("created_at", { ascending: false }).limit(100);
  const visible = (rows ?? []).filter((r) => canApprove || canManage || String(r.requester_id) === user.id);

  return (
    <>
      <PageHead eyebrow="Finance · Petty cash" title="Petty cash" subtitle="Cash requests, endorsement and disbursement." />
      {visible.length === 0 ? <EmptyState icon="finance" title="No requests" message="No petty-cash requests yet." /> : (
        <div className="stack" style={{ gap: 12 }}>
          {visible.map((r) => {
            const status = String(r.status); const isOwner = String(r.requester_id) === user.id;
            return (
              <div className="card card-pad" key={r.id}>
                <div className="row" style={{ justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                  <div>
                    <div className="row" style={{ gap: 8, alignItems: "center" }}><span className="mono small muted">{r.reference_no}</span><StatusPill status={status} /></div>
                    <div className="card-title" style={{ marginTop: 4 }}>{r.purpose}</div>
                    <p className="muted small">Amount: {r.amount} · {formatDate(r.created_at)}</p>
                  </div>
                </div>
                <form action={setPettyCashStatusAction} className="row" style={{ gap: 8, marginTop: 10, alignItems: "center", flexWrap: "wrap" }}>
                  <input type="hidden" name="id" value={r.id} />
                  <select name="status" defaultValue={status}>{NEXT.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}</select>
                  <button className="btn btn-sm" type="submit">Update</button>
                  {!isOwner && !canApprove && !canManage ? null : null}
                </form>
              </div>
            );
          })}
        </div>
      )}
      {canCreate ? (
        <section className="card card-pad form-card" style={{ marginTop: 18 }}>
          <h2 className="card-title">New petty-cash request</h2>
          <form action={createPettyCashAction} className="form-grid" style={{ marginTop: 16 }}>
            <div className="field"><label htmlFor="pc-purpose">Purpose</label><input id="pc-purpose" name="purpose" placeholder="What is the cash for?" required /></div>
            <div className="field"><label htmlFor="pc-amount">Amount</label><input id="pc-amount" name="amount" type="number" step="0.01" min="0" placeholder="0.00" required /></div>
            <div className="form-actions full">
              <button className="btn btn-primary" type="submit"><Icon name="plus" size={15} /> Create request</button>
            </div>
          </form>
        </section>
      ) : null}
    </>
  );
}
