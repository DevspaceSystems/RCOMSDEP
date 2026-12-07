import { requireUser, hasPermission } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDate, humanize } from "@/lib/format";
import { EmptyState, PageHead, StatusPill } from "@/components/ui";
import { addStaffCommentAction, createPostAction, setPostPinnedAction, setPostStatusAction } from "./actions";

export default async function StaffHubPage() {
  const user = await requireUser();
  const admin = createAdminClient();
  const canPost = hasPermission(user, "staffhub", "post") || hasPermission(user, "staffhub", "post_department") || hasPermission(user, "staffhub", "moderate");
  const canModerate = hasPermission(user, "staffhub", "moderate");
  const canPin = hasPermission(user, "staffhub", "pin") || canModerate;
  const canComment = hasPermission(user, "staffhub", "comment") || canPost || hasPermission(user, "staffhub", "read");

  const { data: rows } = await admin.from("staff_posts").select("*").order("pinned", { ascending: false }).order("created_at", { ascending: false }).limit(100);
  // published visible to all; drafts to author/moderator
  const shown = (rows ?? []).filter((p) => p.status === "published" || String(p.author_id) === user.id || canModerate);

  return (
    <>
      <PageHead eyebrow="Staff Hub" title="Staff Hub" subtitle="Internal posts, announcements and discussion." />
      {shown.length === 0 ? <EmptyState icon="staff" title="No posts" message="No staff posts yet." /> : (
        <div className="stack" style={{ gap: 12 }}>
          {shown.map((p) => {
            const status = String(p.status); const isAuthor = String(p.author_id) === user.id;
            return (
              <div className="card card-pad" key={p.id}>
                <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  {p.pinned ? <span className="status-pill status-approved">Pinned</span> : null}<StatusPill status={status} />
                </div>
                <div className="card-title" style={{ marginTop: 4 }}>{p.title}</div>
                {p.body ? <p className="small" style={{ whiteSpace: "pre-wrap" }}>{p.body}</p> : null}
                <p className="muted small">{formatDate(p.published_at ?? p.created_at)}</p>
                {(isAuthor || canModerate) ? (
                  <div className="row" style={{ gap: 8, marginTop: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <form action={setPostStatusAction} className="row" style={{ gap: 6, alignItems: "center" }}>
                      <input type="hidden" name="id" value={p.id} />
                      <select name="status" defaultValue={status}><option value="draft">Draft</option><option value="published">Published</option><option value="archived">Archived</option></select>
                      <button className="btn btn-sm" type="submit">Update</button>
                    </form>
                    {canPin ? (
                      <form action={setPostPinnedAction}>
                        <input type="hidden" name="id" value={p.id} /><input type="hidden" name="pinned" value={p.pinned ? "false" : "true"} />
                        <button className="btn btn-sm" type="submit">{p.pinned ? "Unpin" : "Pin"}</button>
                      </form>
                    ) : null}
                  </div>
                ) : null}
                {canComment ? (
                  <form action={addStaffCommentAction} className="row" style={{ gap: 8, marginTop: 8 }}>
                    <input type="hidden" name="id" value={p.id} /><input name="body" placeholder="Comment…" style={{ flex: 1 }} required /><button className="btn btn-sm" type="submit">Comment</button>
                  </form>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
      {canPost ? (
        <section className="card card-pad form-card" style={{ marginTop: 18 }}>
          <h2 className="card-title">New post</h2>
          <form action={createPostAction} className="form-grid" style={{ marginTop: 16 }}>
            <div className="field full"><label htmlFor="sp-title">Title</label><input id="sp-title" name="title" required /></div>
            <div className="field full"><label htmlFor="sp-body">Body</label><textarea id="sp-body" name="body" rows={4} placeholder="Share an update with staff…" /></div>
            <div className="form-actions full">
              <button className="btn btn-primary" type="submit">Create draft</button>
            </div>
          </form>
        </section>
      ) : null}
    </>
  );
}
