import { requireUser, hasPermission } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDate, humanize } from "@/lib/format";
import { EmptyState, PageHead, StatusPill } from "@/components/ui";
import { createCorrespondenceAction, setCorrespondenceStatusAction } from "./actions";

const NEXT = ["draft", "registered", "sent", "received", "closed"];

export default async function CorrespondencePage() {
  const user = await requireUser();
  const admin = createAdminClient();
  const canCreate = hasPermission(user, "correspondence", "create") || hasPermission(user, "correspondence", "register") || hasPermission(user, "correspondence", "manage");
  const canManage = hasPermission(user, "correspondence", "manage");
  const canSeeConfidential = hasPermission(user, "correspondence", "read_confidential");

  const { data: rows } = await admin.from("correspondence").select("*").order("created_at", { ascending: false }).limit(100);
  // Confidential items require read_confidential (approximates legacy restriction; RLS is defense-in-depth).
  const visible = (rows ?? []).filter((r) => canSeeConfidential || String(r.classification) !== "Confidential" || String(r.created_by) === user.id);

  return (
    <>
      <PageHead eyebrow="Administration · Correspondence" title="Correspondence" subtitle="Incoming and outgoing correspondence register." />
      {visible.length === 0 ? <EmptyState icon="correspondence" title="No correspondence" message="No registered correspondence yet." /> : (
        <div className="stack" style={{ gap: 12 }}>
          {visible.map((r) => {
            const status = String(r.status);
            return (
              <div className="card card-pad" key={r.id}>
                <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <span className="mono small muted">{r.reference_no}</span>
                  <span className="status-pill">{humanize(r.direction)}</span>
                  <span className="status-pill">{r.classification}</span>
                  <StatusPill status={status} />
                </div>
                <div className="card-title" style={{ marginTop: 4 }}>{r.subject}</div>
                <p className="muted small">
                  {r.direction === "incoming" ? `From: ${r.sender || "—"}` : `To: ${r.recipient || "—"}`} · {formatDate(r.reference_date ?? r.created_at)}
                </p>
                <form action={setCorrespondenceStatusAction} className="row" style={{ gap: 8, marginTop: 10, alignItems: "center" }}>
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
        <section className="card card-pad" style={{ marginTop: 18 }}>
          <h2 className="card-title">Register correspondence</h2>
          <form action={createCorrespondenceAction} className="stack" style={{ gap: 10, marginTop: 12, maxWidth: 520 }}>
            <div className="field"><label htmlFor="cor-subject">Subject</label><input id="cor-subject" name="subject" required /></div>
            <div className="row" style={{ gap: 10 }}>
              <div className="field" style={{ flex: 1 }}><label htmlFor="cor-dir">Direction</label>
                <select id="cor-dir" name="direction" defaultValue="incoming"><option value="incoming">Incoming</option><option value="outgoing">Outgoing</option></select></div>
              <div className="field" style={{ flex: 1 }}><label htmlFor="cor-class">Classification</label>
                <select id="cor-class" name="classification" defaultValue="Internal"><option>Public</option><option>Internal</option><option>Confidential</option></select></div>
            </div>
            <div className="row" style={{ gap: 10 }}>
              <div className="field" style={{ flex: 1 }}><label htmlFor="cor-sender">From</label><input id="cor-sender" name="sender" /></div>
              <div className="field" style={{ flex: 1 }}><label htmlFor="cor-recipient">To</label><input id="cor-recipient" name="recipient" /></div>
            </div>
            <div className="field"><label htmlFor="cor-body">Notes</label><textarea id="cor-body" name="body" rows={3} /></div>
            <button className="btn btn-primary btn-sm" type="submit">{canManage ? "Register" : "Create"}</button>
          </form>
        </section>
      ) : null}
    </>
  );
}
