"use server";

import { revalidatePath } from "next/cache";
import { hasPermission, requireUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

function message(error: unknown) { return error instanceof Error ? error.message : "Something went wrong."; }

export async function createManagementReportAction(formData: FormData) {
  try {
    const user = await requireUser();
    if (!hasPermission(user, "management", "view_reports")) throw new Error("Not permitted.");
    const title = String(formData.get("title") ?? "").trim();
    if (!title) throw new Error("Give the report a title.");
    const admin = createAdminClient();
    const { error } = await admin.from("management_reports").insert({
      title, report_type: String(formData.get("report_type") ?? "custom").trim() || "custom", created_by: user.id, status: "draft",
    });
    if (error) throw new Error(error.message);
  } catch (error) { revalidatePath("/management"); throw new Error(message(error)); }
  revalidatePath("/management");
}

export async function setManagementReportStatusAction(formData: FormData) {
  try {
    const user = await requireUser();
    if (!hasPermission(user, "management", "view_reports")) throw new Error("Not permitted.");
    const id = Number(formData.get("id") ?? 0);
    const status = String(formData.get("status") ?? "");
    if (!id) throw new Error("Missing report.");
    if (!["draft", "published", "archived"].includes(status)) throw new Error("Unknown status.");
    const admin = createAdminClient();
    const { error } = await admin.from("management_reports").update({ status }).eq("id", id);
    if (error) throw new Error(error.message);
  } catch (error) { revalidatePath("/management"); throw new Error(message(error)); }
  revalidatePath("/management");
}
