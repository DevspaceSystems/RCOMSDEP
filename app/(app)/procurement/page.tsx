import { requireUser, hasPermission } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDate, humanize } from "@/lib/format";
import { EmptyState, PageHead, StatusPill } from "@/components/ui";
import { createProcurementAction, setProcurementStatusAction } from "./actions";

const NEXT = ["draft", "submitted", "approved", "ordered", "received", "closed", "cancelled"];

export default async function ProcurementPage() {
  const user = await requireUser();
  const admin = createAdminClient();
  const canCreate = hasPermission(user, "procurement", "create_task") || hasPermission(user, "procurement", "manage");
  const { data: rows } = await admin.from("procurement_orders").select("*").order("created_at", { ascending: false }).limit(100);

  return (
    <>
      <PageHead eyebrow="Procurement" title="Procurement" subtitle="Purchase pipeline and order tracking." />
      {(rows ?? []).length === 0 ? <EmptyState icon="procurement" title="No orders" message="No procurement orders yet." /> : (
        <div className="stack" style={{ gap: 12 }}>
          {(rows ?? []).map((r) => {
            const status = String(r.status);
            return (
              <div className="card card-pad" key={r.id}>
                <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}><span className="mono small muted">{r.reference_no}</span><StatusPill status={status} /></div>
                <div className="card-title" style={{ marginTop: 4 }}>{r.title}</div>
                <p className="muted small">{r.vendor ? `Vendor: ${r.vendor} · ` : ""}Amount: {r.amount} · {formatDate(r.created_at)}</p>
                <form action={setProcurementStatusAction} className="row" style={{ gap: 8, marginTop: 10, alignItems: "center" }}>
                  <input type="hidden" name="id" value={r.id} />
                  <select name="status" defaultValue={status}>{NEXT.map((s) => <option key={s} value={s}>{humanize(s)}</option>)}</select>
                  <button className="btn btn-sm" type="submit">Update</button>
                </form>
              </div>
            );
          })}
        </div>
      )}
      {canCreate ? (
        <section className="card card-pad form-card" style={{ marginTop: 18 }}>
          <h2 className="card-title">New order</h2>
          <form action={createProcurementAction} className="form-grid" style={{ marginTop: 16 }}>
            <div className="field full"><label htmlFor="pr-title">Title</label><input id="pr-title" name="title" placeholder="e.g. Supply of PPE for the mining unit" required /></div>
            <div className="field"><label htmlFor="pr-vendor">Vendor</label><input id="pr-vendor" name="vendor" placeholder="Preferred supplier" /></div>
            <div className="field"><label htmlFor="pr-amount">Amount</label><input id="pr-amount" name="amount" type="number" step="0.01" min="0" placeholder="0.00" /></div>
            <div className="form-actions full">
              <button className="btn btn-primary" type="submit">Create order</button>
            </div>
          </form>
        </section>
      ) : null}
    </>
  );
}
