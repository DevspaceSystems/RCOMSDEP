import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { navGroups } from "@/lib/nav";
import { createAdminClient } from "@/lib/supabase/admin";
import { AppShell } from "@/components/app-shell";
import { primaryRole } from "@/lib/auth";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const admin = createAdminClient();

  const { count } = await admin
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("recipient_user_id", user.id)
    .is("read_at", null);

  return (
    <AppShell
      user={{
        name: user.name,
        email: user.email,
        role: primaryRole(user),
        departmentCode: user.departmentCode,
      }}
      nav={navGroups(user)}
      unread={count ?? 0}
    >
      {children}
    </AppShell>
  );
}

export const dynamic = "force-dynamic";
