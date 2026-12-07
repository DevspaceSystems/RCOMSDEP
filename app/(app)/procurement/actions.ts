"use server";

import { revalidatePath } from "next/cache";
import { hasPermission, requireUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

const TRANSITIONS: Record<string, string[]> = {
  draft: ["submitted", "cancelled"],
  submitted: ["approved", "draft", "cancelled"],
  approved: ["ordered", "cancelled"],
  ordered: ["received", "cancelled"],
  received: ["closed"],
  closed: [],
  cancelled: [],
};

function message(error: unknown) { return error instanceof Error ? error.message : "Something went wrong."; }

export async function createProcurementAction(formData: FormData) {
  try {
    const user = await requireUser();
    if (!hasPermission(user, "procurement", "create_task") && !hasPermission(user, "procurement", "manage")) throw new Error("Not permitted.");
    const title = String(formData.get("title") ?? "").trim();
    if (!title) throw new Error("Give the order a title.");
    const vendor = String(formData.get("vendor") ?? "").trim();
    const amount = Number(formData.get("amount") ?? 0);
    const admin = createAdminClient();
    const { data: reference, error: refError } = await admin.rpc("next_reference", { p_type: "procurement_task" });
    if (refError) throw new Error(refError.message);
    const { error } = await admin.from("procurement_orders").insert({
      reference_no: reference as string, title, vendor, amount: Number.isFinite(amount) ? amount : 0,
      department_id: user.departmentId, requester_id: user.id, status: "draft",
    });
    if (error) throw new Error(error.message);
  } catch (error) { revalidatePath("/procurement"); throw new Error(message(error)); }
  revalidatePath("/procurement");
}

export async function setProcurementStatusAction(formData: FormData) {
  try {
    const user = await requireUser();
    const id = Number(formData.get("id") ?? 0);
    const status = String(formData.get("status") ?? "");
    if (!id) throw new Error("Missing order.");
    const admin = createAdminClient();
    const { data: row, error } = await admin.from("procurement_orders").select("id, status, requester_id").eq("id", id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error("Order not found.");
    const current = String(row.status);
    if (!((TRANSITIONS[current] ?? []).includes(status))) throw new Error(`Cannot move ${current} -> ${status}.`);

    const isOwner = String(row.requester_id) === user.id;
    const canReview = hasPermission(user, "procurement", "review") || hasPermission(user, "procurement", "manage");
    const canOrder = hasPermission(user, "procurement", "order") || hasPermission(user, "procurement", "manage");
    const canApprove = hasPermission(user, "procurement", "approve") || hasPermission(user, "procurement", "manage");

    let permitted = false;
    if (isOwner && ((current === "draft" && status === "submitted") || (current === "draft" && status === "cancelled") || (current === "submitted" && status === "draft"))) permitted = true;
    if (current === "submitted" && status === "approved" && canApprove) permitted = true;
    if (current === "submitted" && status === "draft" && canReview) permitted = true;
    if (current === "approved" && status === "ordered" && canOrder) permitted = true;
    if (current === "ordered" && status === "received" && canOrder) permitted = true;
    if (current === "received" && status === "closed" && canOrder) permitted = true;
    if (status === "cancelled" && (canApprove || isOwner)) permitted = true;
    if (!permitted) throw new Error("Not permitted to set that status.");

    const { error: updateError } = await admin.from("procurement_orders").update({ status }).eq("id", id);
    if (updateError) throw new Error(updateError.message);
  } catch (error) { revalidatePath("/procurement"); throw new Error(message(error)); }
  revalidatePath("/procurement");
}
