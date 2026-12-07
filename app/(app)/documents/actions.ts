"use server";

import { revalidatePath } from "next/cache";
import { hasPermission, requireUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

function message(error: unknown) { return error instanceof Error ? error.message : "Something went wrong."; }

export async function createDocumentAction(formData: FormData) {
  try {
    const user = await requireUser();
    if (!hasPermission(user, "documents", "upload") && !hasPermission(user, "documents", "edit") && !hasPermission(user, "documents", "manage")) throw new Error("Not permitted.");
    const title = String(formData.get("title") ?? "").trim();
    if (!title) throw new Error("Give the document a title.");
    const admin = createAdminClient();
    const { error } = await admin.from("documents").insert({
      title, description: String(formData.get("description") ?? "").trim(), category: String(formData.get("category") ?? "").trim(),
      storage_key: String(formData.get("storage_key") ?? "").trim(), department_id: user.departmentId, uploaded_by: user.id,
      status: "draft", confidential: formData.get("confidential") === "on",
    });
    if (error) throw new Error(error.message);
  } catch (error) { revalidatePath("/documents"); throw new Error(message(error)); }
  revalidatePath("/documents");
}

export async function setDocumentStatusAction(formData: FormData) {
  try {
    const user = await requireUser();
    const id = Number(formData.get("id") ?? 0);
    const status = String(formData.get("status") ?? "");
    if (!id) throw new Error("Missing document.");
    if (!["draft", "active", "archived"].includes(status)) throw new Error("Unknown status.");
    const canEdit = hasPermission(user, "documents", "edit") || hasPermission(user, "documents", "manage");
    if (!canEdit) throw new Error("Not permitted.");
    const admin = createAdminClient();
    const { error } = await admin.from("documents").update({ status }).eq("id", id);
    if (error) throw new Error(error.message);
  } catch (error) { revalidatePath("/documents"); throw new Error(message(error)); }
  revalidatePath("/documents");
}

export async function shareDocumentAction(formData: FormData) {
  try {
    const user = await requireUser();
    if (!hasPermission(user, "documents", "share") && !hasPermission(user, "documents", "manage")) throw new Error("Not permitted.");
    const id = Number(formData.get("id") ?? 0);
    const sharedWith = String(formData.get("shared_with") ?? "").trim();
    if (!id || !sharedWith) throw new Error("Choose a document and a user.");
    const admin = createAdminClient();
    const { error } = await admin.from("document_shares").insert({ document_id: id, shared_with: sharedWith, created_by: user.id });
    if (error && !error.message.includes("duplicate")) throw new Error(error.message);
  } catch (error) { revalidatePath("/documents"); throw new Error(message(error)); }
  revalidatePath("/documents");
}
