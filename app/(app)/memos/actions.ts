"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser, hasPermission } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { actOnWorkflow, logAudit, startWorkflow, syncRecordStatus } from "@/lib/workflow";
import { scopedDepartmentIds } from "@/lib/data";

const MEMO_TYPES = ["general", "purchase", "technical", "announcement", "petty cash"];

function message(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong.";
}

async function submitMemo(memoId: number) {
  const user = await requireUser();
  const admin = createAdminClient();
  const { data: memo, error } = await admin
    .from("memos")
    .select("*")
    .eq("id", memoId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!memo) throw new Error("Memo not found.");
  if (String(memo.requester_id) !== user.id) throw new Error("Only the requester can submit this memo.");
  if (!hasPermission(user, "memos", "submit") && !hasPermission(user, "memos", "create")) {
    throw new Error("You do not have permission to submit memos.");
  }
  if (!["draft", "returned"].includes(String(memo.status))) {
    throw new Error(`This memo is not a draft (current status: ${memo.status}).`);
  }

  await startWorkflow(admin, {
    module: "memos",
    requestType: String(memo.type),
    title: String(memo.memo_reference_no),
    recordKind: "memo",
    recordId: memoId,
    initiatorId: user.id,
    departmentId: memo.department_id ? Number(memo.department_id) : null,
  });

  const { error: updateError } = await admin
    .from("memos")
    .update({
      status: "submitted",
      current_stage: 0,
      submitted_at: new Date().toISOString(),
    })
    .eq("id", memoId);
  if (updateError) throw new Error(updateError.message);

  await logAudit(admin, { id: user.id, name: user.name }, "memo_submitted", "memo", String(memoId), {
    reference_no: memo.memo_reference_no,
  });
  revalidatePath("/memos");
  revalidatePath(`/memos/${memoId}`);
  revalidatePath("/approvals");
}

export async function createMemoAction(formData: FormData) {
  const user = await requireUser();
  if (!hasPermission(user, "memos", "create")) redirect("/memos?error=You%20do%20not%20have%20permission%20to%20create%20memos.");

  const type = String(formData.get("type") ?? "general").trim().toLowerCase();
  const subject = String(formData.get("subject") ?? "").trim();
  const body = String(formData.get("body") ?? "").trim();
  const postedDepartmentId = Number(formData.get("department_id") ?? user.departmentId ?? 0);
  const departmentId = user.departmentId ?? postedDepartmentId;
  const intent = String(formData.get("intent") ?? "draft");
  let newId = 0;

  try {
    if (!MEMO_TYPES.includes(type)) throw new Error("Choose a valid memo type.");
    if (!subject) throw new Error("Enter a subject for the memo.");
    if (!body) throw new Error("Write the memo body.");
    if (!departmentId) throw new Error("Choose a department.");
    const scope = scopedDepartmentIds(user);
    if (scope && !scope.has(departmentId)) {
      throw new Error("Choose a department within your authorized scope.");
    }

    const admin = createAdminClient();
    const { data: reference, error: refError } = await admin.rpc("next_reference", { p_type: "memo" });
    if (refError) throw new Error(refError.message);

    const { data, error } = await admin
      .from("memos")
      .insert({
        memo_reference_no: String(reference),
        type,
        subject,
        body,
        status: "draft",
        requester_id: user.id,
        department_id: departmentId,
        current_stage: 0,
        version: 1,
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    newId = Number(data.id);

    await logAudit(admin, { id: user.id, name: user.name }, "memo_created", "memo", String(newId), {
      reference_no: reference,
      subject,
    });
  } catch (error) {
    redirect(`/memos/new?error=${encodeURIComponent(message(error))}`);
  }

  if (intent === "submit") {
    try {
      await submitMemo(newId);
    } catch (error) {
      redirect(`/memos/${newId}?error=${encodeURIComponent(message(error))}`);
    }
    redirect(`/memos/${newId}?ok=${encodeURIComponent("Memo submitted for approval.")}`);
  }

  redirect(`/memos/${newId}?ok=${encodeURIComponent("Draft memo created.")}`);
}

export async function submitMemoAction(formData: FormData) {
  const memoId = Number(formData.get("memo_id") ?? 0);
  if (!memoId) redirect("/memos");

  try {
    await submitMemo(memoId);
  } catch (error) {
    redirect(`/memos/${memoId}?error=${encodeURIComponent(message(error))}`);
  }

  redirect(`/memos/${memoId}?ok=${encodeURIComponent("Memo submitted for approval.")}`);
}

export async function decideMemoAction(formData: FormData) {
  const user = await requireUser();
  const memoId = Number(formData.get("memo_id") ?? 0);
  const decision = String(formData.get("decision") ?? "");
  const comment = String(formData.get("comment") ?? "").trim();

  if (!memoId) redirect("/memos");
  if (!["approve", "return", "reject"].includes(decision)) {
    redirect(`/memos/${memoId}?error=${encodeURIComponent("Choose a valid decision.")}`);
  }

  try {
    if (!hasPermission(user, "workflows", "inbox") && !hasPermission(user, "memos", "approve")) {
      throw new Error("You do not have permission to decide on this memo.");
    }

    const admin = createAdminClient();
    const { data: instance, error: instanceError } = await admin
      .from("workflow_instances")
      .select("id")
      .eq("record_kind", "memo")
      .eq("record_id", String(memoId))
      .eq("status", "in_progress")
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (instanceError) throw new Error(instanceError.message);
    if (!instance) throw new Error("This memo has no active approval workflow.");

    const { data: action, error: actionError } = await admin
      .from("workflow_actions")
      .select("id")
      .eq("instance_id", instance.id)
      .eq("status", "pending")
      .eq("assigned_to_user_id", user.id)
      .order("id")
      .limit(1)
      .maybeSingle();
    if (actionError) throw new Error(actionError.message);
    if (!action) throw new Error("No approval action is assigned to you for this memo.");

    await actOnWorkflow(admin, { id: user.id, name: user.name }, Number(action.id), decision, comment);
    await syncRecordStatus(admin, Number(instance.id));

    revalidatePath("/memos");
    revalidatePath(`/memos/${memoId}`);
    revalidatePath("/approvals");
    revalidatePath("/");
  } catch (error) {
    redirect(`/memos/${memoId}?error=${encodeURIComponent(message(error))}`);
  }

  redirect(`/memos/${memoId}?ok=${encodeURIComponent("Decision recorded.")}`);
}
