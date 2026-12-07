import { requireUser, hasPermission } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { humanize } from "@/lib/format";
import { EmptyState, PageHead, StatusPill } from "@/components/ui";
import { createReservationAction, setReservationStatusAction } from "./actions";

export default async function StoresPage() {
  const user = await requireUser();
  const admin = createAdminClient();
  const canRequest = hasPermission(user, "stores", "request") || hasPermission(user, "stores", "manage");
  const canApprove = hasPermission(user, "stores", "approve") || hasPermission(user, "stores", "manage");
  const canIssue = hasPermission(user, "stores", "issue") || hasPermission(user, "stores", "manage");
  const canReceive = hasPermission(user, "stores", "receive") || hasPermission(user, "stores", "manage");

  const { data: items } = await admin.from("store_items").select("*").eq("active", true).order("name");
  const { data: reservations } = await admin.from("store_reservations").select("*").order("created_at", { ascending: false }).limit(100);

  return (
    <>
      <PageHead eyebrow="Stores" title="Inventory" subtitle="Stock items and reservations." />
      <h2 className="card-title" style={{ marginBottom: 8 }}>Items</h2>
      {(items ?? []).length === 0 ? <EmptyState icon="inventory" title="No items" message="No store items." /> : (
        <div className="stack" style={{ gap: 10 }}>
          {(items ?? []).map((it) => (
            <div className="card card-pad" key={it.id}>
              <div className="row" style={{ justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                <div><span className="mono small muted">{it.sku}</span><div className="card-title">{it.name}</div><p className="muted small">{it.category}{it.location ? ` · ${it.location}` : ""} · on hand {it.quantity_on_hand} {it.unit}{Number(it.quantity_on_hand) <= Number(it.reorder_level) ? " · reorder" : ""}</p></div>
                {canRequest ? (
                  <form action={createReservationAction} className="row" style={{ gap: 6, alignItems: "center" }}>
                    <input type="hidden" name="item_id" value={it.id} />
                    <input name="quantity" type="number" min="1" step="1" defaultValue="1" style={{ width: 70 }} />
                    <button className="btn btn-sm" type="submit">Reserve</button>
                  </form>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}

      <h2 className="card-title" style={{ margin: "18px 0 8px" }}>Reservations</h2>
      {(reservations ?? []).length === 0 ? <p className="muted small">No reservations.</p> : (
        <div className="stack" style={{ gap: 10 }}>
          {(reservations ?? []).map((r) => {
            const status = String(r.status);
            return (
              <div className="card card-pad" key={r.id}>
                <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}><span className="mono small muted">{r.reference_no}</span><StatusPill status={status} /><span className="small muted">item #{r.item_id} · qty {r.quantity}</span></div>
                {(canApprove || canIssue || canReceive || String(r.requester_id) === user.id) ? (
                  <form action={setReservationStatusAction} className="row" style={{ gap: 8, marginTop: 8, alignItems: "center" }}>
                    <input type="hidden" name="id" value={r.id} />
                    <select name="status" defaultValue={status}>
                      {["requested", "approved", "issued", "returned", "cancelled"].map((s) => <option key={s} value={s}>{humanize(s)}</option>)}
                    </select>
                    <button className="btn btn-sm" type="submit">Update</button>
                  </form>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
