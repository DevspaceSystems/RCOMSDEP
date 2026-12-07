import Link from "next/link";
import { requireUser, hasPermission } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { listMemosForUser } from "@/lib/data";
import { formatDate, humanize } from "@/lib/format";
import { Icon } from "@/components/icon";
import { DataTable, Flash, PageHead, StatusPill } from "@/components/ui";

const TABS = [
  ["", "All"],
  ["draft", "Drafts"],
  ["submitted", "Submitted"],
  ["returned", "Returned"],
  ["approved", "Approved"],
  ["rejected", "Rejected"],
] as const;

export default async function MemosPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string; error?: string; ok?: string }>;
}) {
  const user = await requireUser();
  const admin = createAdminClient();
  const params = await searchParams;
  const status = params.status ?? "";
  const search = params.q ?? "";
  const { items, total } = await listMemosForUser(admin, user, { status, search, limit: 100 });

  const filterHref = (key: string) => {
    const query = new URLSearchParams();
    if (key) query.set("status", key);
    if (search) query.set("q", search);
    const value = query.toString();
    return `/memos${value ? `?${value}` : ""}`;
  };

  const rows = items.map((memo) => [
    <Link key="ref" className="table-link" href={`/memos/${memo.id}`}>
      {memo.memo_reference_no}
    </Link>,
    <span key="subject">
      <Link className="table-link" href={`/memos/${memo.id}`}>
        {memo.subject}
      </Link>
      <span className="sub">{humanize(memo.type)}</span>
    </span>,
    <StatusPill key="status" status={memo.status} />,
    memo.requester_name,
    memo.department_name,
    <span key="created" className="nowrap">
      {formatDate(memo.created_at)}
    </span>,
  ]);

  return (
    <>
      <PageHead
        eyebrow="Workspace · Memos"
        title="Memos"
        subtitle="Drafts, submissions and approval trails — routed by memo type and department."
        actions={
          hasPermission(user, "memos", "create") ? (
            <Link className="btn btn-primary" href="/memos/new">
              <Icon name="plus" size={15} /> New memo
            </Link>
          ) : null
        }
      />
      <Flash error={params.error} ok={params.ok} />

      <div className="row" style={{ justifyContent: "space-between", marginBottom: 14 }}>
        <div className="filters">
          {TABS.map(([key, label]) => (
            <Link key={key || "all"} className={`chip${status === key ? " active" : ""}`} href={filterHref(key)}>
              {label}
            </Link>
          ))}
        </div>
        <form method="get" action="/memos" className="row" style={{ gap: 6 }}>
          {status ? <input type="hidden" name="status" value={status} /> : null}
          <input
            className="input-sm"
            style={{ width: 220, border: "1px solid var(--line-2)", background: "#fff" }}
            type="text"
            name="q"
            defaultValue={search}
            placeholder="Search memos…"
          />
          <button className="btn btn-sm" type="submit" aria-label="Search memos">
            <Icon name="search" size={14} />
          </button>
        </form>
      </div>

      <DataTable
        columns={["Reference", "Subject", "Status", "Owner", "Department", "Created"]}
        rows={rows}
        empty="No memos match this view."
      />
      <p className="page-footer">
        {total} memo{total === 1 ? "" : "s"} visible to you. Memos are scoped to your role and department.
      </p>
    </>
  );
}
