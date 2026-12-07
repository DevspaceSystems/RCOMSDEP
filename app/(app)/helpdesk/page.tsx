import { requireUser, hasPermission } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { formatDateTime, humanize } from "@/lib/format";
import { Icon } from "@/components/icon";
import { EmptyState, PageHead, StatusPill } from "@/components/ui";
import {
  addTicketCommentAction,
  assignTicketAction,
  createTicketAction,
  setTicketStatusAction,
} from "./actions";

const NEXT_STATUSES = ["open", "in_progress", "waiting", "resolved", "closed"] as const;

export default async function HelpdeskPage() {
  const user = await requireUser();
  const admin = createAdminClient();

  const canCreate = hasPermission(user, "helpdesk", "create") || hasPermission(user, "helpdesk", "manage");
  const isQueue =
    hasPermission(user, "helpdesk", "view_queue") ||
    hasPermission(user, "helpdesk", "assign") ||
    hasPermission(user, "helpdesk", "update") ||
    hasPermission(user, "helpdesk", "manage");

  const { data: tickets } = await admin
    .from("helpdesk_tickets")
    .select("id, reference_no, subject, body, category, priority, status, requester_id, assigned_to, created_at, profiles!helpdesk_tickets_requester_id_fkey(first_name, last_name)")
    .order("created_at", { ascending: false })
    .limit(100);

  const visible = (tickets ?? []).filter((t) => isQueue || String(t.requester_id) === user.id);

  const { data: categories } = await admin
    .from("reference_data")
    .select("name")
    .eq("category", "ticket_categories")
    .eq("active", true)
    .order("name");

  const { data: staff } = isQueue
    ? await admin.from("profiles").select("id, first_name, last_name").eq("employment_status", "active").order("first_name")
    : { data: [] as { id: string; first_name: string; last_name: string }[] };

  return (
    <>
      <PageHead
        eyebrow="IT · Helpdesk"
        title="Helpdesk"
        subtitle="Support tickets, assignment and resolution tracking."
        actions={
          canCreate ? (
            <a className="btn btn-primary" href="#raise">
              <Icon name="plus" size={15} /> Raise ticket
            </a>
          ) : undefined
        }
      />

      {visible.length === 0 ? (
        <EmptyState icon="helpdesk" title="No tickets" message="No support tickets to show yet." />
      ) : (
        <div className="stack" style={{ gap: 12 }}>
          {visible.map((t) => {
            const status = String(t.status);
            const embedded = (t.profiles as unknown as { first_name: string; last_name: string }[] | { first_name: string; last_name: string } | null);
            const requester = Array.isArray(embedded) ? (embedded[0] ?? null) : embedded;
            return (
              <div className="card card-pad" key={t.id}>
                <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap" }}>
                  <div style={{ minWidth: 0 }}>
                    <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <span className="mono small muted">{t.reference_no}</span>
                      <span className={`status-pill status-${String(t.priority) === "urgent" ? "rejected" : "open"}`}>
                        {humanize(t.priority)}
                      </span>
                      <StatusPill status={status} />
                    </div>
                    <div className="card-title" style={{ marginTop: 4 }}>{t.subject}</div>
                    <p className="muted small">
                      {t.category}{requester ? ` · ${requester.first_name} ${requester.last_name}` : ""} · {formatDateTime(t.created_at)}
                    </p>
                    {t.body ? <p className="small" style={{ marginTop: 6, whiteSpace: "pre-wrap" }}>{t.body}</p> : null}
                  </div>
                </div>

                {(isQueue || status === "resolved") && (
                  <form action={setTicketStatusAction} className="row" style={{ gap: 8, marginTop: 10, alignItems: "center", flexWrap: "wrap" }}>
                    <input type="hidden" name="ticketId" value={t.id} />
                    <label className="small muted">Status</label>
                    <select name="status" defaultValue={status}>
                      {NEXT_STATUSES.map((s) => (
                        <option key={s} value={s}>{humanize(s)}</option>
                      ))}
                    </select>
                    <button className="btn btn-sm" type="submit">Update</button>
                  </form>
                )}

                {isQueue ? (
                  <form action={assignTicketAction} className="row" style={{ gap: 8, marginTop: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <input type="hidden" name="ticketId" value={t.id} />
                    <label className="small muted">Assign</label>
                    <select name="assignedTo" defaultValue={t.assigned_to ?? ""}>
                      <option value="">Unassigned</option>
                      {(staff ?? []).map((s) => (
                        <option key={s.id} value={s.id}>{s.first_name} {s.last_name}</option>
                      ))}
                    </select>
                    <button className="btn btn-sm" type="submit">Save</button>
                  </form>
                ) : null}

                {canCreate || isQueue ? (
                  <form action={addTicketCommentAction} className="row" style={{ gap: 8, marginTop: 8 }}>
                    <input type="hidden" name="ticketId" value={t.id} />
                    <input name="body" placeholder="Add a comment…" style={{ flex: 1 }} required />
                    <button className="btn btn-sm" type="submit">Comment</button>
                  </form>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {canCreate ? (
        <section className="card card-pad" id="raise" style={{ marginTop: 18 }}>
          <h2 className="card-title">Raise a ticket</h2>
          <form action={createTicketAction} className="stack" style={{ gap: 10, marginTop: 12, maxWidth: 560 }}>
            <div className="field">
              <label htmlFor="hd-subject">Subject</label>
              <input id="hd-subject" name="subject" required />
            </div>
            <div className="field">
              <label htmlFor="hd-body">Description</label>
              <textarea id="hd-body" name="body" rows={4} />
            </div>
            <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
              <div className="field" style={{ flex: 1, minWidth: 160 }}>
                <label htmlFor="hd-category">Category</label>
                <select id="hd-category" name="category" defaultValue="General">
                  {(categories ?? []).length ? (
                    (categories ?? []).map((c) => <option key={c.name} value={c.name}>{c.name}</option>)
                  ) : (
                    <option value="General">General</option>
                  )}
                </select>
              </div>
              <div className="field" style={{ flex: 1, minWidth: 160 }}>
                <label htmlFor="hd-priority">Priority</label>
                <select id="hd-priority" name="priority" defaultValue="normal">
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>
            </div>
            <button className="btn btn-primary btn-sm" type="submit">Create ticket</button>
          </form>
        </section>
      ) : null}
    </>
  );
}
