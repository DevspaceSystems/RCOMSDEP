const LABELS: Record<string, string> = {
  "in-progress": "In progress",
  in_progress: "In progress",
  in_review: "In review",
  todo: "To do",
  submitted: "Submitted",
  draft: "Draft",
  returned: "Returned",
  approved: "Approved",
  rejected: "Rejected",
  pending: "Pending",
  reserved: "Reserved",
  shortage: "Shortage",
  fulfilled: "Fulfilled",
  issued: "Issued",
  ordered: "Ordered",
  delivered: "Delivered",
  quoted: "Quoted",
  raised: "Raised",
  closed: "Closed",
  completed: "Completed",
  new: "New",
  assigned: "Assigned",
  resolved: "Resolved",
  active: "Active",
  suspended: "Suspended",
  deactivated: "Deactivated",
  open: "Open",
  planning: "Planning",
  on_hold: "On hold",
  cancelled: "Cancelled",
  normal: "Normal",
  high: "High",
  urgent: "Urgent",
};

export function humanize(value: string | null | undefined) {
  if (!value) return "—";
  return LABELS[value] ?? LABELS[value.toLowerCase()] ?? value.replace(/[_-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function statusKey(value: string | null | undefined) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function initials(name: string | null | undefined) {
  const parts = String(name ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return "?";
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
}

export function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value.length <= 10 ? `${value}T00:00:00Z` : value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export function formatDateTime(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
  }).format(date);
}

export function relativeTime(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const seconds = Math.round((Date.now() - date.getTime()) / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days}d ago`;
  return formatDate(value);
}

export function greeting() {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: "UTC" }).format(new Date()),
  );
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}
