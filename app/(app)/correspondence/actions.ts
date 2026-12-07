"use server";

import { revalidatePath } from "next/cache";
import { hasPermission, requireUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

function message(error: unknown) { return error instanceof Error ? error.message : "Something went wrong."; }

export async function createCorrespondenceAction(formData: FormData) {
  try {
    const user = await requireUser();
    if (!hasPermission(user, "correspondence", "create") && !hasPermission(user, "correspondence", "register") && !hasPermission(user, "correspondence", "manage")) throw new Error("Not permitted.");
    const subject = String(formData.get("subject") ?? "").trim();
    const directionRaw = String(formData.get("direction") ?? "incoming");
    const direction = directionRaw === "outgoing" ? "outgoing" : "incoming";
    if (!subject) throw new Error("Give it a subject.");
    const admin = createAdminClient();
    const { data: reference, error: refError } = await admin.rpc("next_reference", { p_type: "correspondence" });
    if (refError) throw new Error(refError.message);
    const { error } = await admin.from("correspondence").insert({
      reference_no: reference as string, subject, direction,
      classification: String(formData.get("classification") ?? "Internal").trim() || "Internal",
      sender: String(formData.get("sender") ?? "").trim(), recipient: String(formData.get("recipient") ?? "").trim(),
      body: String(formData.get("body") ?? "").trim(), department_id: user.departmentId, created_by: user.id,
      status: direction === "incoming" ? "registered" : "draft", reference_date: String(formData.get("reference_date") ?? "").trim() || null,
    });
    if (error) throw new Error(error.message);
  } catch (error) { revalidatePath("/correspondence"); throw new Error(message(error)); }
  revalidatePath("/correspondence");
}

export async function setCorrespondenceStatusAction(formData: FormData) {
  try {
    const user = await requireUser();
    const id = Number(formData.get("id") ?? 0);
    const status = String(formData.get("status") ?? "");
    if (!id) throw new Error("Missing item.");
    if (!["draft", "registered", "sent", "received", "closed"].includes(status)) throw new Error("Unknown status.");
    const admin = createAdminClient();
    const { data: row, error } = await admin.from("correspondence").select("id, status, created_by").eq("id", id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error("Not found.");
    const canManage = hasPermission(user, "correspondence", "manage");
    const canSend = hasPermission(user, "correspondence", "send") || canManage;
    const current = String(row.status);
    const allowed = canManage || canSend || String(row.created_by) === user.id;
    if (!allowed) throw new Error("Not permitted.");
    // light transition check
    const order = ["draft", "registered", "sent", "received", "closed"];
    if (status !== "closed" && order.indexOf(status) < order.indexOf(current) && !canManage) throw new Error("Cannot move backward.");
    if (current === "sent" && status === "sent" && !canSend) throw new Error("Cannot mark sent.");
    const { error: updateError } = await admin.from("correspondence").update({ status }).eq("id", id);
    if (updateError) throw new Error(updateError.message);
  } catch (error) { revalidatePath("/correspondence"); throw new Error(message(error)); }
  revalidatePath("/correspondence");
}
