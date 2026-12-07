"use server";

import { revalidatePath } from "next/cache";
import { hasPermission, requireUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

function message(error: unknown) { return error instanceof Error ? error.message : "Something went wrong."; }

export async function openCycleAction(formData: FormData) {
  try {
    const user = await requireUser();
    if (!hasPermission(user, "appraisal", "open_cycle")) throw new Error("Not permitted.");
    const name = String(formData.get("name") ?? "").trim();
    const period_start = String(formData.get("period_start") ?? "").trim();
    const period_end = String(formData.get("period_end") ?? "").trim();
    if (!name || !period_start || !period_end) throw new Error("Name + period required.");
    const admin = createAdminClient();
    const { error } = await admin.from("appraisal_cycles").insert({ name, period_start, period_end, status: "open" });
    if (error) throw new Error(error.message);
  } catch (error) { revalidatePath("/appraisals"); throw new Error(message(error)); }
  revalidatePath("/appraisals");
}

export async function submitAppraisalAction(formData: FormData) {
  try {
    const user = await requireUser();
    const id = Number(formData.get("id") ?? 0);
    if (!id) throw new Error("Missing appraisal.");
    const admin = createAdminClient();
    const { data: row, error } = await admin.from("appraisals").select("id, user_id, manager_id, status").eq("id", id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error("Not found.");

    const isOwner = String(row.user_id) === user.id;
    const isManager = String(row.manager_id) === user.id || hasPermission(user, "appraisal", "manager_assess");
    const update: Record<string, unknown> = {};

    if (isOwner && hasPermission(user, "appraisal", "self_assess") && String(row.status) === "draft") {
      update.self_assessment = String(formData.get("self_assessment") ?? "");
      update.status = "self_submitted";
    } else if (isManager && String(row.status) === "self_submitted") {
      update.manager_assessment = String(formData.get("manager_assessment") ?? "");
      const rating = Number(formData.get("rating") ?? 0);
      if (rating >= 1 && rating <= 5) update.rating = rating;
      update.status = "manager_submitted";
    } else if (isManager && String(row.status) === "manager_submitted") {
      update.status = "completed";
    } else {
      throw new Error("Not permitted at this stage.");
    }

    const { error: updateError } = await admin.from("appraisals").update(update).eq("id", id);
    if (updateError) throw new Error(updateError.message);
  } catch (error) { revalidatePath("/appraisals"); throw new Error(message(error)); }
  revalidatePath("/appraisals");
}
