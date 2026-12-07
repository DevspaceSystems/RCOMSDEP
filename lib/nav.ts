import { hasAnyPermission, hasPermission, type CurrentUser } from "@/lib/auth";

export type NavItem = {
  label: string;
  href: string | null;
  icon: string;
  soon?: boolean;
};

export type NavGroup = {
  label: string;
  items: NavItem[];
};

export function navGroups(user: CurrentUser): NavGroup[] {
  const primary: NavItem[] = [
    { label: "Dashboard", href: "/", icon: "dashboard" },
    { label: "Memos", href: "/memos", icon: "memo" },
    { label: "Approvals", href: "/approvals", icon: "approvals" },
    { label: "Projects", href: "/projects", icon: "kanban" },
  ].filter((item) => {
    if (item.href === "/memos") return hasPermission(user, "memos", "read");
    if (item.href === "/approvals") {
      return hasPermission(user, "workflows", "inbox") || hasPermission(user, "memos", "approve");
    }
    if (item.href === "/projects") return hasPermission(user, "projects", "view");
    return true;
  });

  const org: NavItem[] = [];
  // Helpdesk is a phase-2 module that is now implemented.
  if (hasAnyPermission(user, [["helpdesk", "create"], ["helpdesk", "view_queue"], ["helpdesk", "manage"]])) {
    org.push({ label: "Helpdesk", href: "/helpdesk", icon: "helpdesk" });
  }
  if (hasPermission(user, "admin", "users_view")) {
    org.push({ label: "Administration", href: "/admin", icon: "settings" });
  }

  const soon: NavItem[] = [];
  if (hasAnyPermission(user, [["pettycash", "read"], ["pettycash", "create"], ["pettycash", "approve"]])) {
    soon.push({ label: "Finance", href: "/petty-cash", icon: "finance", soon: true });
  }
  if (hasAnyPermission(user, [["stores", "view"], ["stores", "request"]])) {
    soon.push({ label: "Inventory", href: "/stores", icon: "inventory", soon: true });
  }
  if (hasPermission(user, "procurement", "view")) {
    soon.push({ label: "Procurement", href: "/procurement", icon: "procurement", soon: true });
  }
  if (hasAnyPermission(user, [["correspondence", "view"], ["correspondence", "register"], ["correspondence", "create"], ["correspondence", "manage"]])) {
    soon.push({ label: "Correspondence", href: "/correspondence", icon: "correspondence", soon: true });
  }
  if (hasPermission(user, "management", "view_reports")) {
    soon.push({ label: "Management", href: "/management", icon: "reports", soon: true });
  }
  // Helpdesk is implemented; see org above.
  if (hasAnyPermission(user, [["leave", "apply"], ["leave", "view_queue"]])) {
    soon.push({ label: "Leave", href: "/leave", icon: "leave", soon: true });
  }
  if (hasPermission(user, "documents", "list")) {
    soon.push({ label: "Documents", href: "/documents", icon: "documents", soon: true });
  }
  if (hasPermission(user, "staffhub", "read")) {
    soon.push({ label: "Staff Hub", href: "/staff-hub", icon: "staff", soon: true });
  }
  if (hasAnyPermission(user, [["appraisal", "read_own"], ["appraisal", "view_others"]])) {
    soon.push({ label: "Appraisals", href: "/appraisals", icon: "appraisal", soon: true });
  }

  const groups: NavGroup[] = [{ label: "", items: primary }];
  if (org.length) groups.push({ label: "Organization", items: org });
  if (soon.length) groups.push({ label: "More modules - phase 2", items: soon });
  return groups;
}
