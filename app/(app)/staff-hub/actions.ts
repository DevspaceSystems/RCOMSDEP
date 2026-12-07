"use server";

import { revalidatePath } from "next/cache";
import { hasPermission, requireUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

function message(error: unknown) { return error instanceof Error ? error.message : "Something went wrong."; }

export async function createPostAction(formData: FormData) {
  try {
    const user = await requireUser();
    if (!hasPermission(user, "staffhub", "post") && !hasPermission(user, "staffhub", "post_department") && !hasPermission(user, "staffhub", "moderate")) throw new Error("Not permitted.");
    const title = String(formData.get("title") ?? "").trim();
    if (!title) throw new Error("Give the post a title.");
    const admin = createAdminClient();
    const { error } = await admin.from("staff_posts").insert({
      title, body: String(formData.get("body") ?? "").trim(), author_id: user.id, department_id: user.departmentId,
      status: "draft", pinned: false,
    });
    if (error) throw new Error(error.message);
  } catch (error) { revalidatePath("/staff-hub"); throw new Error(message(error)); }
  revalidatePath("/staff-hub");
}

export async function setPostStatusAction(formData: FormData) {
  try {
    const user = await requireUser();
    const id = Number(formData.get("id") ?? 0);
    const status = String(formData.get("status") ?? "");
    if (!id) throw new Error("Missing post.");
    if (!["draft", "published", "archived"].includes(status)) throw new Error("Unknown status.");
    const admin = createAdminClient();
    const { data: row, error } = await admin.from("staff_posts").select("id, author_id").eq("id", id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error("Post not found.");
    const canModerate = hasPermission(user, "staffhub", "moderate");
    if (String(row.author_id) !== user.id && !canModerate) throw new Error("Not permitted.");
    const update: Record<string, unknown> = { status };
    if (status === "published") update.published_at = new Date().toISOString();
    const { error: updateError } = await admin.from("staff_posts").update(update).eq("id", id);
    if (updateError) throw new Error(updateError.message);
  } catch (error) { revalidatePath("/staff-hub"); throw new Error(message(error)); }
  revalidatePath("/staff-hub");
}

export async function setPostPinnedAction(formData: FormData) {
  try {
    const user = await requireUser();
    if (!hasPermission(user, "staffhub", "pin") && !hasPermission(user, "staffhub", "moderate")) throw new Error("Not permitted.");
    const id = Number(formData.get("id") ?? 0);
    const pinned = formData.get("pinned") === "true";
    if (!id) throw new Error("Missing post.");
    const admin = createAdminClient();
    const { error } = await admin.from("staff_posts").update({ pinned }).eq("id", id);
    if (error) throw new Error(error.message);
  } catch (error) { revalidatePath("/staff-hub"); throw new Error(message(error)); }
  revalidatePath("/staff-hub");
}

export async function addStaffCommentAction(formData: FormData) {
  try {
    const user = await requireUser();
    if (!hasPermission(user, "staffhub", "comment") && !hasPermission(user, "staffhub", "post") && !hasPermission(user, "staffhub", "read")) throw new Error("Not permitted.");
    const id = Number(formData.get("id") ?? 0);
    const body = String(formData.get("body") ?? "").trim();
    if (!id || !body) throw new Error("Write a comment.");
    const admin = createAdminClient();
    const { error } = await admin.from("staff_comments").insert({ post_id: id, author_id: user.id, body });
    if (error) throw new Error(error.message);
  } catch (error) { revalidatePath("/staff-hub"); throw new Error(message(error)); }
  revalidatePath("/staff-hub");
}
