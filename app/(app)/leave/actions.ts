"use server";

import { revalidatePath } from "next/cache";
import { hasPermission, requireUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

const LEAVE_TYPES = ["annual", "sick", "maternity", "unpaid", "other"];
function message(error: unknown) { return error instanceof Error ? error.message : "Something went wrong."; }

export async function createLeaveAction(formData: FormData) {
  try {
    const user = await requireUser();
    if (!hasPermission(user, "leave", "apply") && !hasPermission(user, "leave", "manage")) throw new Error("Not permitted.");
    const leaveTypeRaw = String(formData.get("leave_type") ?? "annual");
    const leave_type = LEAVE_TYPES.includes(leaveTypeRaw) ? leaveTypeRaw : "annual";
    const start_date = String(formData.get("start_date") ?? "").trim();
    const end_date = String(formData.get("end_date") ?? "").trim();
    if (!start_date || !end_date) throw new Error("Choose start and end dates.");
    if (end_date < start_date) throw new Error("End date cannot be before start date.");
    const startMs = new Date(`${start_date}T00:00:00Z`).getTime();
    const endMs = new Date(`${end_date}T00:00:00Z`).getTime();
    const days = Math.max(1, Math.round((endMs - startMs) / 86400000) + 1);
    const admin = createAdminClient();
    const { data: reference, error: refError } = await admin.rpc("next_reference", { p_type: "leave_request" });
    if (refError) throw new Error(refError.message);
    // approver = manager if set
    let approver_id: string | null = null;
    const { data: me } = await admin.from("profiles").select("manager_id").eq("id", user.id).maybeSingle();
    approver_id = (me?.manager_id as string) ?? null;
    const { error } = await admin.from("leave_requests").insert({
      reference_no: reference as string, user_id: user.id, department_id: user.departmentId,
      leave_type, start_date, end_date, days, reason: String(formData.get("reason") ?? "").trim(),
      status: "pending", approver_id,
    });
    if (error) throw new Error(error.message);
  } catch (error) { revalidatePath("/leave"); throw new Error(message(error)); }
  revalidatePath("/leave");
}

export async function setLeaveStatusAction(formData: FormData) {
  try {
    const user = await requireUser();
    const id = Number(formData.get("id") ?? 0);
    const status = String(formData.get("status") ?? "");
    if (!id) throw new Error("Missing request.");
    if (!["pending", "approved", "rejected", "cancelled"].includes(status)) throw new Error("Unknown status.");
    const admin = createAdminClient();
    const { data: row, error } = await admin.from("leave_requests").select("id, status, user_id").eq("id", id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error("Request not found.");
    const current = String(row.status);
    const isOwner = String(row.user_id) === user.id;
    const canApprove = hasPermission(user, "leave", "approve") || hasPermission(user, "leave", "manage");
    const canView = hasPermission(user, "leave", "view_queue") || canApprove;

    let permitted = false;
    if (isOwner && current === "pending" && status === "cancelled") permitted = true;
    if (isOwner && (current === "pending" || current === "approved") && status === "cancelled") permitted = true;
    if (current === "pending" && status === "approved" && canApprove) permitted = true;
    if (current === "pending" && status === "rejected" && canApprove) permitted = true;
    if (!canView && !canApprove && !isOwner) permitted = false;
    if (status === "pending" && current !== "pending") permitted = false;
    if (!permitted) throw new Error("Not permitted to set that status.");

    const update: Record<string, unknown> = { status };
    if (status === "approved" || status === "rejected") { update.approver_id = user.id; update.decision_note = String(formData.get("decision_note") ?? ""); }
    const { error: updateError } = await admin.from("leave_requests").update(update).eq("id", id);
    if (updateError) throw new Error(updateError.message);
  } catch (error) { revalidatePath("/leave"); throw new Error(message(error)); }
  revalidatePath("/leave");
}
