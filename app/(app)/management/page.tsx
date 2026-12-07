import { requireUser, hasPermission } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { humanize } from "@/lib/format";
import { PageHead, StatusPill } from "@/components/ui";
import { createManagementReportAction, setManagementReportStatusAction } from "./actions";

export default async function ManagementPage() {
  const user = await requireUser();
  const admin = createAdminClient();
  const canReport = hasPermission(user, "management", "view_reports");

  const [memos, projects, openTickets, leavePending, pettyPending] = await Promise.all([
    admin.from("memos").select("id", { count: "exact", head: true }),
    admin.from("projects").select("id", { count: "exact", head: true }).eq("archived", false),
    admin.from("helpdesk_tickets").select("id", { count: "exact", head: true }).not("status", "in", "(resolved,closed)"),
    admin.from("leave_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
    admin.from("petty_cash_requests").select("id", { count: "exact", head: true }).eq("status", "submitted"),
  ]);
  const { data: reports } = await admin.from("management_reports").select("*").order("created_at", { ascending: false }).limit(100);

  const stats = [
    ["Memos", memos.count ?? 0], ["Active projects", projects.count ?? 0], ["Open tickets", openTickets.count ?? 0],
    ["Pending leave", leavePending.count ?? 0], ["Pending petty cash", pettyPending.count ?? 0],
  ];

  return (
    <>
      <PageHead eyebrow="Management" title="Management" subtitle="Organization-wide overview and reports." />
      <div className="row" style={{ gap: 12, flexWrap: "wrap", marginBottom: 18 }}>
        {stats.map(([label, value]) => (
          <div className="card card-pad" key={label as string} style={{ minWidth: 150, flex: 1 }}>
            <div className="muted small">{label as string}</div><div style={{ fontSize: 24, fontWeight: 700 }}>{value as number}</div>
          </div>
        ))}
      </div>

      <h2 className="card-title" style={{ marginBottom: 8 }}>Reports</h2>
      {(reports ?? []).length === 0 ? <p className="muted small">No saved reports.</p> : (
        <div className="stack" style={{ gap: 10 }}>
          {(reports ?? []).map((r) => (
            <div className="card card-pad" key={r.id}>
              <div className="row" style={{ gap: 8, alignItems: "center" }}><span className="status-pill">{humanize(r.report_type)}</span><StatusPill status={String(r.status)} /></div>
              <div className="card-title" style={{ marginTop: 4 }}>{r.title}</div>
              {canReport ? (
                <form action={setManagementReportStatusAction} className="row" style={{ gap: 8, marginTop: 8, alignItems: "center" }}>
                  <input type="hidden" name="id" value={r.id} />
                  <select name="status" defaultValue={String(r.status)}><option value="draft">Draft</option><option value="published">Published</option><option value="archived">Archived</option></select>
                  <button className="btn btn-sm" type="submit">Update</button>
                </form>
              ) : null}
            </div>
          ))}
        </div>
      )}

      {canReport ? (
        <section className="card card-pad form-card" style={{ marginTop: 18 }}>
          <h2 className="card-title">New report</h2>
          <form action={createManagementReportAction} className="form-grid" style={{ marginTop: 16 }}>
            <div className="field"><label htmlFor="mr-title">Title</label><input id="mr-title" name="title" required /></div>
            <div className="field"><label htmlFor="mr-type">Type</label><input id="mr-type" name="report_type" defaultValue="custom" /></div>
            <div className="form-actions full">
              <button className="btn btn-primary" type="submit">Create report</button>
            </div>
          </form>
        </section>
      ) : null}
    </>
  );
}
