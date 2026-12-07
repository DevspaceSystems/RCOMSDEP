import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { listNotifications } from "@/lib/data";
import { relativeTime } from "@/lib/format";
import { Icon } from "@/components/icon";
import { EmptyState, Flash, PageHead } from "@/components/ui";
import { markAllNotificationsRead, markNotificationRead } from "./actions";

const TYPE_ICONS: Record<string, string> = {
  memo_drafted: "memo",
  memo_submitted: "memo",
  memo_approved: "memo",
  memo_returned: "arrow-up-right",
  memo_rejected: "memo",
  workflow_assigned: "approvals",
  workflow_rejected: "approvals",
  workflow_returned: "arrow-up-right",
  project_task_moved: "kanban",
};

function safeLink(link: string | null) {
  if (!link || !link.startsWith("/")) return "/";
  return link;
}

export default async function NotificationsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; ok?: string }>;
}) {
  const user = await requireUser();
  const admin = createAdminClient();
  const params = await searchParams;
  const { notifications, unread } = await listNotifications(admin, user);

  return (
    <>
      <PageHead
        eyebrow="Workspace · Notifications"
        title="Notifications"
        subtitle="Updates from memos, projects and approvals — routed to the records they belong to."
        actions={
          unread > 0 ? (
            <form action={markAllNotificationsRead}>
              <button className="btn btn-sm" type="submit">
                Mark all read
              </button>
            </form>
          ) : null
        }
      />
      <Flash error={params.error} ok={params.ok} />

      {notifications.length ? (
        notifications.map((notification) => {
          const isRead = Boolean(notification.read_at);
          return (
            <div className={`notif-item${isRead ? " read" : " unread"}`} key={notification.id}>
              <Link className="notif-main" href={safeLink(notification.link)}>
                <span className="notif-ico">
                  <Icon name={TYPE_ICONS[String(notification.type)] ?? "dot"} size={16} />
                </span>
                <span className="notif-body">
                  <span className="notif-title">{notification.title}</span>
                  <span className="notif-sub">
                    {relativeTime(notification.created_at)}
                    {notification.body ? ` · ${notification.body}` : ""}
                  </span>
                </span>
              </Link>
              {isRead ? null : (
                <form action={markNotificationRead} className="notif-read">
                  <input type="hidden" name="id" value={notification.id} />
                  <button className="notif-read-btn" type="submit" title="Mark read" aria-label="Mark notification read" />
                </form>
              )}
            </div>
          );
        })
      ) : (
        <EmptyState
          icon="message"
          title="No notifications yet"
          message="Notifications arrive as memos move through approval, requests get updates and projects change."
          action={
            <Link className="btn btn-sm btn-soft" href="/memos">
              Open memos
            </Link>
          }
        />
      )}

      <div className="page-footer">
        {notifications.length} total · {unread} unread
      </div>
    </>
  );
}
