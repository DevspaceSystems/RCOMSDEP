import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser, hasPermission } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { scopedDepartmentIds } from "@/lib/data";
import { Icon } from "@/components/icon";
import { PageHead, StatusPill } from "@/components/ui";
import { humanize } from "@/lib/format";

export default async function DepartmentPage({ params }: { params: Promise<{ code: string }> }) {
  const user = await requireUser();
  const { code } = await params;
  const admin = createAdminClient();

  const { data: department } = await admin
    .from("departments")
    .select("id, code, name, department_type, parent_department_id, head_user_id, active")
    .eq("code", code.toUpperCase())
    .maybeSingle();
  if (!department) notFound();

  const [{ data: members }, { data: head }] = await Promise.all([
    admin
      .from("profiles")
      .select("id, first_name, last_name, job_title, work_email, employment_status")
      .eq("department_id", department.id)
      .order("first_name"),
    department.head_user_id
      ? admin
          .from("profiles")
          .select("first_name, last_name, job_title, work_email")
          .eq("id", department.head_user_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const scope = scopedDepartmentIds(user);
  const canSeeMembers =
    !scope || scope.has(Number(department.id)) || hasPermission(user, "admin", "users_view");

  return (
    <>
      <PageHead
        eyebrow="Organization · Department"
        title={department.name}
        subtitle={`${department.code} · ${humanize(department.department_type)} department`}
        actions={
          <Link className="btn" href="/">
            <Icon name="chevron-left" size={14} /> Dashboard
          </Link>
        }
      />

      <div className="card card-pad" style={{ marginBottom: 18 }}>
        <div className="detail-meta" style={{ marginTop: 0 }}>
          <span>
            <Icon name="staff" size={12} /> Head:{" "}
            <strong>{head ? `${head.first_name} ${head.last_name}` : "Not assigned"}</strong>
          </span>
          <span>
            <Icon name="building" size={12} /> {members?.length ?? 0} staff
          </span>
          <StatusPill status={department.active ? "active" : "suspended"} />
        </div>
      </div>

      {canSeeMembers ? (
        <div className="table-card">
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Job title</th>
                  <th>Email</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {(members ?? []).length ? (
                  (members ?? []).map((member) => (
                    <tr key={member.id}>
                      <td>
                        {member.first_name} {member.last_name}
                      </td>
                      <td>{member.job_title || "—"}</td>
                      <td>{member.work_email}</td>
                      <td>
                        <StatusPill status={member.employment_status} />
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td className="empty" colSpan={4}>
                      No staff assigned to this department yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="card card-pad">
          <p className="muted small">
            The staff directory for this department is restricted. Ask an administrator if you need access.
          </p>
        </div>
      )}

      <p className="page-footer">Department workspaces will gain module dashboards in phase 2.</p>
    </>
  );
}
