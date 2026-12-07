import { requireUser, hasPermission } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDate, humanize } from "@/lib/format";
import { EmptyState, PageHead, StatusPill } from "@/components/ui";
import { openCycleAction, submitAppraisalAction } from "./actions";

export default async function AppraisalsPage() {
  const user = await requireUser();
  const admin = createAdminClient();
  const canOpen = hasPermission(user, "appraisal", "open_cycle");
  const canSelf = hasPermission(user, "appraisal", "self_assess");
  const canManager = hasPermission(user, "appraisal", "manager_assess");
  const canViewOthers = hasPermission(user, "appraisal", "view_others");

  const { data: cycles } = await admin.from("appraisal_cycles").select("*").order("period_start", { ascending: false });
  const { data: rows } = await admin.from("appraisals").select("*").order("created_at", { ascending: false }).limit(200);
  const visible = (rows ?? []).filter((a) => canViewOthers || String(a.user_id) === user.id || String(a.manager_id) === user.id);

  // name lookup
  const ids = [...new Set(visible.flatMap((a) => [a.user_id, a.manager_id].filter(Boolean) as string[]))];
  const { data: names } = ids.length ? await admin.from("profiles").select("id, first_name, last_name").in("id", ids) : { data: [] as { id: string; first_name: string; last_name: string }[] };
  const nameOf = (id: string | null) => { const n = (names ?? []).find((x) => x.id === id); return n ? `${n.first_name} ${n.last_name}` : "—"; };
  const cycleName = (id: number) => (cycles ?? []).find((c) => c.id === id)?.name ?? `Cycle ${id}`;

  return (
    <>
      <PageHead eyebrow="Appraisals" title="Appraisals" subtitle="Cycles, self and manager assessment." />
      {visible.length === 0 ? <EmptyState icon="appraisal" title="No appraisals" message="No appraisals assigned." /> : (
        <div className="stack" style={{ gap: 12 }}>
          {visible.map((a) => {
            const status = String(a.status); const isOwner = String(a.user_id) === user.id; const isManager = String(a.manager_id) === user.id || canManager;
            return (
              <div className="card card-pad" key={a.id}>
                <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}><span className="status-pill">{cycleName(a.cycle_id)}</span><StatusPill status={status} /></div>
                <div className="card-title" style={{ marginTop: 4 }}>{nameOf(a.user_id)}</div>
                <p className="muted small">Manager: {nameOf(a.manager_id)}{a.rating ? ` · rating ${a.rating}` : ""}</p>
                {isOwner && status === "draft" && canSelf ? (
                  <form action={submitAppraisalAction} className="form-grid" style={{ marginTop: 12 }}>
                    <input type="hidden" name="id" value={a.id} />
                    <div className="field full">
                      <label htmlFor={`self-${a.id}`}>Self assessment</label>
                      <textarea id={`self-${a.id}`} name="self_assessment" rows={3} placeholder="Summarise your performance this cycle…" defaultValue={a.self_assessment ?? ""} />
                    </div>
                    <div className="form-actions full">
                      <button className="btn btn-primary btn-sm" type="submit">Submit self assessment</button>
                    </div>
                  </form>
                ) : null}
                {isManager && status === "self_submitted" ? (
                  <form action={submitAppraisalAction} className="form-grid" style={{ marginTop: 12 }}>
                    <input type="hidden" name="id" value={a.id} />
                    {a.self_assessment ? <p className="small muted full" style={{ whiteSpace: "pre-wrap" }}>Self: {a.self_assessment}</p> : null}
                    <div className="field full">
                      <label htmlFor={`mgr-${a.id}`}>Manager assessment</label>
                      <textarea id={`mgr-${a.id}`} name="manager_assessment" rows={3} placeholder="Manager assessment…" defaultValue={a.manager_assessment ?? ""} />
                    </div>
                    <div className="field">
                      <label htmlFor={`rating-${a.id}`}>Rating</label>
                      <select id={`rating-${a.id}`} name="rating" defaultValue=""><option value="">No rating</option>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}</select>
                    </div>
                    <div className="form-actions full">
                      <button className="btn btn-primary btn-sm" type="submit">Submit manager assessment</button>
                    </div>
                  </form>
                ) : null}
                {isManager && status === "manager_submitted" ? (
                  <form action={submitAppraisalAction} style={{ marginTop: 10 }}><input type="hidden" name="id" value={a.id} /><button className="btn btn-sm" type="submit">Complete</button></form>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
      {canOpen ? (
        <section className="card card-pad form-card" style={{ marginTop: 18 }}>
          <h2 className="card-title">Open a cycle</h2>
          <form action={openCycleAction} className="form-grid" style={{ marginTop: 16 }}>
            <div className="field full"><label htmlFor="ap-name">Name</label><input id="ap-name" name="name" placeholder="e.g. FY2027 mid-year review" required /></div>
            <div className="field"><label htmlFor="ap-start">Start</label><input id="ap-start" name="period_start" type="date" required /></div>
            <div className="field"><label htmlFor="ap-end">End</label><input id="ap-end" name="period_end" type="date" required /></div>
            <div className="form-actions full">
              <button className="btn btn-primary" type="submit">Open cycle</button>
            </div>
          </form>
        </section>
      ) : null}
      {cycles?.length ? <p className="page-footer muted small">{cycles.length} cycle{cycles.length === 1 ? "" : "s"} · {formatDate(cycles[0].period_start)}</p> : null}
    </>
  );
}
