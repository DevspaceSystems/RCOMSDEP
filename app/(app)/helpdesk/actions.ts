"use server";

import { revalidatePath } from "next/cache";
import { hasPermission, requireUser, type CurrentUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

const TICKET_STATUSES = ["open", "in_progress", "waiting", "resolved", "closed"] as const;
type TicketStatus = (typeof TICKET_STATUSES)[number];
const PRIORITIES = ["low", "normal", "high", "urgent"] as const;

/** Allowed status transitions for a helpdesk ticket. */
const TRANSITIONS: Record<TicketStatus, TicketStatus[]> = {
  open: ["in_progress", "waiting", "resolved", "closed"],
  in_progress: ["waiting", "resolved", "closed", "open"],
  waiting: ["in_progress", "resolved", "closed", "open"],
  resolved: ["closed", "open", "in_progress"],
  closed: ["open"],
};

function message(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong.";
}

function canManageQueue(user: CurrentUser) {
  return (
    hasPermission(user, "helpdesk", "view_queue") ||
    hasPermission(user, "helpdesk", "assign") ||
    hasPermission(user, "helpdesk", "update") ||
    hasPermission(user, "helpdesk", "manage")
  );
}

export async function createTicketAction(formData: FormData) {
  try {
    const user = await requireUser();
    if (!hasPermission(user, "helpdesk", "create") && !hasPermission(user, "helpdesk", "manage")) {
      throw new Error("You do not have permission to raise tickets.");
    }
    const subject = String(formData.get("subject") ?? "").trim();
    const body = String(formData.get("body") ?? "").trim();
    const category = String(formData.get("category") ?? "General").trim() || "General";
    const priorityRaw = String(formData.get("priority") ?? "normal");
    const priority = (PRIORITIES as readonly string[]).includes(priorityRaw) ? priorityRaw : "normal";
    if (!subject) throw new Error("Give the ticket a subject.");

    const admin = createAdminClient();
    const { data: reference, error: refError } = await admin.rpc("next_reference", { p_type: "helpdesk_ticket" });
    if (refError) throw new Error(refError.message);

    const { error } = await admin.from("helpdesk_tickets").insert({
      reference_no: reference as string,
      subject,
      body,
      category,
      priority,
      status: "open",
      requester_id: user.id,
      department_id: user.departmentId,
    });
    if (error) throw new Error(error.message);
  } catch (error) {
    revalidatePath("/helpdesk");
    throw new Error(message(error));
  }
  revalidatePath("/helpdesk");
}

export async function setTicketStatusAction(formData: FormData) {
  try {
    const user = await requireUser();
    const ticketId = Number(formData.get("ticketId") ?? 0);
    const statusRaw = String(formData.get("status") ?? "");
    if (!ticketId) throw new Error("Missing ticket.");
    if (!(TICKET_STATUSES as readonly string[]).includes(statusRaw)) throw new Error("Unknown status.");
    const status = statusRaw as TicketStatus;

    const admin = createAdminClient();
    const { data: ticket, error } = await admin
      .from("helpdesk_tickets")
      .select("id, status, requester_id")
      .eq("id", ticketId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!ticket) throw new Error("Ticket not found.");

    const current = String(ticket.status) as TicketStatus;
    const isRequester = String(ticket.requester_id) === user.id;
    const isQueue = canManageQueue(user);

    // Requesters can cancel/reopen-not-queue items; queue staff can move workflow; requesters can close own resolved ticket.
    const requesterAllowed =
      isRequester &&
      (status === "closed" && current === "resolved") /* close own resolved */ ;
    if (!isQueue && !requesterAllowed) throw new Error("You cannot change this ticket's status.");

    const allowed = TRANSITIONS[current] ?? [];
    if (!allowed.includes(status)) throw new Error(`Cannot move from ${current} to ${status}.`);

    const { error: updateError } = await admin
      .from("helpdesk_tickets")
      .update({ status })
      .eq("id", ticketId);
    if (updateError) throw new Error(updateError.message);
  } catch (error) {
    revalidatePath("/helpdesk");
    throw new Error(message(error));
  }
  revalidatePath("/helpdesk");
}

export async function assignTicketAction(formData: FormData) {
  try {
    const user = await requireUser();
    if (!hasPermission(user, "helpdesk", "assign") && !hasPermission(user, "helpdesk", "manage")) {
      throw new Error("You cannot assign tickets.");
    }
    const ticketId = Number(formData.get("ticketId") ?? 0);
    const assignedTo = String(formData.get("assignedTo") ?? "").trim();
    if (!ticketId) throw new Error("Missing ticket.");

    const admin = createAdminClient();
    const { error } = await admin
      .from("helpdesk_tickets")
      .update({ assigned_to: assignedTo || null })
      .eq("id", ticketId);
    if (error) throw new Error(error.message);
  } catch (error) {
    revalidatePath("/helpdesk");
    throw new Error(message(error));
  }
  revalidatePath("/helpdesk");
}

export async function addTicketCommentAction(formData: FormData) {
  try {
    const user = await requireUser();
    const ticketId = Number(formData.get("ticketId") ?? 0);
    const body = String(formData.get("body") ?? "").trim();
    if (!ticketId) throw new Error("Missing ticket.");
    if (!body) throw new Error("Write a comment.");
    if (!hasPermission(user, "helpdesk", "create") && !hasPermission(user, "helpdesk", "update") && !hasPermission(user, "helpdesk", "manage")) {
      throw new Error("You cannot comment on tickets.");
    }
    const admin = createAdminClient();
    const { error } = await admin.from("helpdesk_comments").insert({ ticket_id: ticketId, author_id: user.id, body });
    if (error) throw new Error(error.message);
  } catch (error) {
    revalidatePath("/helpdesk");
    throw new Error(message(error));
  }
  revalidatePath("/helpdesk");
}
