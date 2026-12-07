"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

export async function markNotificationRead(formData: FormData) {
  const user = await requireUser();
  const id = Number(formData.get("id") ?? 0);
  if (!id) redirect("/notifications");

  const admin = createAdminClient();
  const { error } = await admin
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("id", id)
    .eq("recipient_user_id", user.id);
  if (error) redirect(`/notifications?error=${encodeURIComponent(error.message)}`);

  revalidatePath("/notifications");
  revalidatePath("/");
  redirect("/notifications");
}

export async function markAllNotificationsRead() {
  const user = await requireUser();
  const admin = createAdminClient();
  const { error } = await admin
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("recipient_user_id", user.id)
    .is("read_at", null);
  if (error) redirect(`/notifications?error=${encodeURIComponent(error.message)}`);

  revalidatePath("/notifications");
  revalidatePath("/");
  redirect(`/notifications?ok=${encodeURIComponent("All notifications marked read.")}`);
}
