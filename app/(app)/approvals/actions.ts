"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser, hasPermission } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { actOnWorkflow, syncRecordStatus } from "@/lib/workflow";

function message(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong.";
}

export async function decideApprovalAction(formData: FormData) {
  const user = await requireUser();
  const actionId = Number(formData.get("action_id") ?? 0);
  const decision = String(formData.get("decision") ?? "");
  const comment = String(formData.get("comment") ?? "").trim();

  try {
    if (!actionId) throw new Error("Approval action is missing.");
    if (!["approve", "return", "reject"].includes(decision)) throw new Error("Choose a valid decision.");
    if (!hasPermission(user, "workflows", "inbox") && !hasPermission(user, "memos", "approve")) {
      throw new Error("You do not have permission to decide on approvals.");
    }

    const admin = createAdminClient();
    const { data: action, error: actionError } = await admin
      .from("workflow_actions")
      .select("id, instance_id, assigned_to_user_id, status")
      .eq("id", actionId)
      .maybeSingle();
    if (actionError) throw new Error(actionError.message);
    if (!action) throw new Error("Approval action not found.");
    if (String(action.assigned_to_user_id) !== user.id) throw new Error("This action is not assigned to you.");
    if (action.status !== "pending") throw new Error("This action has already been decided.");

    await actOnWorkflow(admin, { id: user.id, name: user.name }, actionId, decision, comment);
    await syncRecordStatus(admin, Number(action.instance_id));

    revalidatePath("/approvals");
    revalidatePath("/memos");
    revalidatePath("/");
  } catch (error) {
    redirect(`/approvals?error=${encodeURIComponent(message(error))}`);
  }

  redirect(`/approvals?ok=${encodeURIComponent("Decision recorded — the request has moved to the next stage.")}`);
}
