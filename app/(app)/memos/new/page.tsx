import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser, hasPermission } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { Icon } from "@/components/icon";
import { Flash, PageHead } from "@/components/ui";
import { createMemoAction } from "../actions";
import { scopedDepartmentIds } from "@/lib/data";

const TYPES = [
  { value: "general", label: "General", hint: "Line manager / HOD review." },
  { value: "purchase", label: "Purchase", hint: "Line manager, Finance, then Procurement." },
  { value: "technical", label: "Technical", hint: "Line manager, then IT review." },
  { value: "announcement", label: "Announcement", hint: "HR moderation before publication." },
  { value: "petty cash", label: "Petty cash", hint: "HOD approval, then Finance review." },
];

export default async function NewMemoPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; type?: string }>;
}) {
  const user = await requireUser();
  if (!hasPermission(user, "memos", "create")) redirect("/memos");

  const params = await searchParams;
  const admin = createAdminClient();
  const { data: departments } = await admin
    .from("departments")
    .select("id, code, name")
    .eq("active", true)
    .order("name");

  const canChooseDepartment = !user.departmentId;
  const scope = scopedDepartmentIds(user);
  const scopedDepartments = (departments ?? []).filter(
    (department) => !scope || scope.has(Number(department.id)),
  );
  const defaultType = TYPES.some((type) => type.value === params.type) ? params.type : "general";

  return (
    <>
      <PageHead
        eyebrow="Memos · New"
        title="Create a memo"
        subtitle="Draft a circular or request. Submitting routes it through the configured approval stages."
        actions={
          <Link className="btn" href="/memos">
            <Icon name="chevron-left" size={15} /> Back to memos
          </Link>
        }
      />
      <Flash error={params.error} />

      <div className="card card-pad" style={{ maxWidth: 860 }}>
        <form action={createMemoAction} className="form-grid">
          <div className="field">
            <label htmlFor="type">Memo type</label>
            <select id="type" name="type" defaultValue={defaultType}>
              {TYPES.map((type) => (
                <option key={type.value} value={type.value}>
                  {type.label}
                </option>
              ))}
            </select>
            <span className="hint">
              {TYPES.find((type) => type.value === defaultType)?.hint ?? TYPES[0].hint}
            </span>
          </div>
          <div className="field">
            <label htmlFor="department_id">Department</label>
            {canChooseDepartment ? (
              <select id="department_id" name="department_id" defaultValue="" required>
                <option value="" disabled>
                  Choose a department
                </option>
                {(scopedDepartments).map((department) => (
                  <option key={department.id} value={department.id}>
                    {department.name}
                  </option>
                ))}
              </select>
            ) : (
              <>
                <input type="text" value={user.departmentName ?? ""} disabled />
                <input type="hidden" name="department_id" value={user.departmentId ?? ""} />
              </>
            )}
          </div>
          <div className="field full">
            <label htmlFor="subject">Subject</label>
            <input
              id="subject"
              type="text"
              name="subject"
              required
              maxLength={300}
              placeholder="e.g. Request for field transport support"
            />
          </div>
          <div className="field full">
            <label htmlFor="body">Memo body</label>
            <textarea
              id="body"
              name="body"
              rows={9}
              required
              placeholder="Write the full memo…"
            />
            <span className="hint">
              Memos are visible to the requester, approvers and the department within your authorized scope.
            </span>
          </div>
          <div className="full form-actions">
            <Link className="btn" href="/memos">
              Cancel
            </Link>
            <button className="btn" type="submit" name="intent" value="draft">
              Save draft
            </button>
            <button className="btn btn-primary" type="submit" name="intent" value="submit">
              Create &amp; submit <Icon name="arrow-right" size={15} />
            </button>
          </div>
        </form>
      </div>
    </>
  );
}
