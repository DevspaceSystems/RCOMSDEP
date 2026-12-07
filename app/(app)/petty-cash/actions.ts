"use server";

import { revalidatePath } from "next/cache";
import { hasPermission, requireUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

const STATUSES = ["draft", "submitted", "approved", "rejected", "paid", "closed"];
const TRANSITIONS: Record<string, string[]> = {
  draft: ["submitted"],
  submitted: ["approved", "rejected", "draft"],
  approved: ["paid", "closed", "rejected"],
  rejected: ["draft", "submitted"],
  paid: ["closed"],
  closed: [],
};

function message(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong.";
}

export async function createPettyCashAction(formData: FormData) {
  try {
    const user = await requireUser();
    if (!hasPermission(user, "pettycash", "create") && !hasPermission(user, "pettycash", "manage")) throw new Error("Not permitted.");
    const purpose = String(formData.get("purpose") ?? "").trim();
    const amount = Number(formData.get("amount") ?? 0);
    if (!purpose) throw new Error("State the purpose.");
    if (!Number.isFinite(amount) || amount <= 0) throw new Error("Enter a positive amount.");
    const admin = createAdminClient();
    const { data: reference, error: refError } = await admin.rpc("next_reference", { p_type: "petty_cash_request" });
    if (refError) throw new Error(refError.message);
    const { error } = await admin.from("petty_cash_requests").insert({
      reference_no: reference as string, requester_id: user.id, department_id: user.departmentId,
      purpose, amount, status: "draft",
    });
    if (error) throw new Error(error.message);
  } catch (error) { revalidatePath("/petty-cash"); throw new Error(message(error)); }
  revalidatePath("/petty-cash");
}

export async function setPettyCashStatusAction(formData: FormData) {
  try {
    const user = await requireUser();
    const id = Number(formData.get("id") ?? 0);
    const status = String(formData.get("status") ?? "");
    if (!id) throw new Error("Missing request.");
    if (!STATUSES.includes(status)) throw new Error("Unknown status.");
    const admin = createAdminClient();
    const { data: row, error } = await admin.from("petty_cash_requests").select("id, status, requester_id").eq("id", id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error("Request not found.");
    const current = String(row.status);
    const isOwner = String(row.requester_id) === user.id;
    const canApprove = hasPermission(user, "pettycash", "approve") || hasPermission(user, "pettycash", "manage");
    const canManage = hasPermission(user, "pettycash", "manage");
    const canReject = hasPermission(user, "pettycash", "reject") || canApprove;

    // requester can submit own draft + cancel own draft; finance can approve/reject/paid; manage can do anything allowed.
    const requesterMove = isOwner && ((current === "draft" && status === "submitted") || (current === "draft" && status === "rejected"));
    const approverMove =
      (current === "submitted" && ((status === "approved" && canApprove) || (status === "rejected" && canReject) || (status === "draft" && canApprove))) ||
      (current === "approved" && ((status === "paid" && canManage) || (status === "closed" && canManage) || (status === "rejected" && canApprove))) ||
      (current === "paid" && status === "closed" && canManage);
    const reopenMove = (current === "rejected" && status === "draft" && isOwner);
    if (!((TRANSITIONS[current] ?? []).includes(status))) throw new Error(`Cannot move ${current} -> ${status}.`);
    if (!(requesterMove || approverMove || reopenMove)) throw new Error("Not permitted to set that status.");
    const update: Record<string, unknown> = { status };
    if (status === "approved") update.approved_by = user.id;
    const { error: updateError } = await admin.from("petty_cash_requests").update(update).eq("id", id);
    if (updateError) throw new Error(updateError.message);
  } catch (error) { revalidatePath("/petty-cash"); throw new Error(message(error)); }
  revalidatePath("/petty-cash");
}
