import { requireUser, hasPermission } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { humanize } from "@/lib/format";
import { EmptyState, PageHead, StatusPill } from "@/components/ui";
import { createDocumentAction, setDocumentStatusAction, shareDocumentAction } from "./actions";

export default async function DocumentsPage() {
  const user = await requireUser();
  const admin = createAdminClient();
  const canUpload = hasPermission(user, "documents", "upload") || hasPermission(user, "documents", "edit") || hasPermission(user, "documents", "manage");
  const canEdit = hasPermission(user, "documents", "edit") || hasPermission(user, "documents", "manage");
  const canShare = hasPermission(user, "documents", "share") || hasPermission(user, "documents", "manage");
  const canSeeConfidential = hasPermission(user, "documents", "view_confidential");

  const { data: rows } = await admin.from("documents").select("*").order("created_at", { ascending: false }).limit(100);
  const { data: staff } = canShare ? await admin.from("profiles").select("id, first_name, last_name").eq("employment_status", "active").order("first_name") : { data: [] as { id: string; first_name: string; last_name: string }[] };
  const visible = (rows ?? []).filter((d) => canSeeConfidential || !d.confidential || String(d.uploaded_by) === user.id);

  return (
    <>
      <PageHead eyebrow="Documents" title="Documents" subtitle="Document register, status and sharing." />
      {visible.length === 0 ? <EmptyState icon="documents" title="No documents" message="No documents to show." /> : (
        <div className="stack" style={{ gap: 12 }}>
          {visible.map((d) => {
            const status = String(d.status);
            return (
              <div className="card card-pad" key={d.id}>
                <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <StatusPill status={status} />{d.confidential ? <span className="status-pill status-rejected">Confidential</span> : null}{d.category ? <span className="status-pill">{d.category}</span> : null}
                </div>
                <div className="card-title" style={{ marginTop: 4 }}>{d.title}</div>
                {d.description ? <p className="small muted">{d.description}</p> : null}
                <div className="row" style={{ gap: 8, marginTop: 10, alignItems: "center", flexWrap: "wrap" }}>
                  {canEdit ? (
                    <form action={setDocumentStatusAction} className="row" style={{ gap: 6, alignItems: "center" }}>
                      <input type="hidden" name="id" value={d.id} />
                      <select name="status" defaultValue={status}><option value="draft">Draft</option><option value="active">Active</option><option value="archived">Archived</option></select>
                      <button className="btn btn-sm" type="submit">Update</button>
                    </form>
                  ) : null}
                  {canShare ? (
                    <form action={shareDocumentAction} className="row" style={{ gap: 6, alignItems: "center" }}>
                      <input type="hidden" name="id" value={d.id} />
                      <select name="shared_with" defaultValue="">
                        <option value="">Share with…</option>
                        {(staff ?? []).map((s) => <option key={s.id} value={s.id}>{s.first_name} {s.last_name}</option>)}
                      </select>
                      <button className="btn btn-sm" type="submit">Share</button>
                    </form>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {canUpload ? (
        <section className="card card-pad" style={{ marginTop: 18 }}>
          <h2 className="card-title">Add document</h2>
          <p className="muted small">Registers metadata. File storage is not wired yet.</p>
          <form action={createDocumentAction} className="stack" style={{ gap: 10, marginTop: 12, maxWidth: 480 }}>
            <div className="field"><label htmlFor="doc-title">Title</label><input id="doc-title" name="title" required /></div>
            <div className="field"><label htmlFor="doc-desc">Description</label><textarea id="doc-desc" name="description" rows={3} /></div>
            <div className="field"><label htmlFor="doc-cat">Category</label><input id="doc-cat" name="category" /></div>
            <label className="auth-toggle"><input type="checkbox" name="confidential" /> Confidential</label>
            <button className="btn btn-primary btn-sm" type="submit">Add</button>
          </form>
        </section>
      ) : null}
    </>
  );
}
