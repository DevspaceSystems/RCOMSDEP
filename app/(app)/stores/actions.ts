"use server";

import { revalidatePath } from "next/cache";
import { hasPermission, requireUser } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";

function message(error: unknown) { return error instanceof Error ? error.message : "Something went wrong."; }

export async function createReservationAction(formData: FormData) {
  try {
    const user = await requireUser();
    if (!hasPermission(user, "stores", "request") && !hasPermission(user, "stores", "manage")) throw new Error("Not permitted.");
    const itemId = Number(formData.get("item_id") ?? 0);
    const quantity = Number(formData.get("quantity") ?? 1);
    if (!itemId) throw new Error("Choose an item.");
    if (!Number.isFinite(quantity) || quantity <= 0) throw new Error("Quantity must be positive.");
    const admin = createAdminClient();
    const { data: reference, error: refError } = await admin.rpc("next_reference", { p_type: "stores_request" });
    if (refError) throw new Error(refError.message);
    const { error } = await admin.from("store_reservations").insert({
      reference_no: reference as string, item_id: itemId, requester_id: user.id, quantity, status: "requested",
    });
    if (error) throw new Error(error.message);
  } catch (error) { revalidatePath("/stores"); throw new Error(message(error)); }
  revalidatePath("/stores");
}

export async function setReservationStatusAction(formData: FormData) {
  try {
    const user = await requireUser();
    const id = Number(formData.get("id") ?? 0);
    const status = String(formData.get("status") ?? "");
    if (!id) throw new Error("Missing reservation.");
    if (!["requested", "approved", "issued", "returned", "cancelled"].includes(status)) throw new Error("Unknown status.");
    const admin = createAdminClient();
    const { data: row, error } = await admin.from("store_reservations").select("id, status, requester_id, item_id, quantity").eq("id", id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) throw new Error("Not found.");
    const current = String(row.status);
    const canApprove = hasPermission(user, "stores", "approve") || hasPermission(user, "stores", "manage");
    const canIssue = hasPermission(user, "stores", "issue") || hasPermission(user, "stores", "manage");
    const canReceive = hasPermission(user, "stores", "receive") || hasPermission(user, "stores", "manage");
    const isOwner = String(row.requester_id) === user.id;

    let permitted = false;
    if (isOwner && current === "requested" && status === "cancelled") permitted = true;
    if (current === "requested" && status === "approved" && canApprove) permitted = true;
    if (current === "requested" && status === "cancelled" && canApprove) permitted = true;
    if (current === "approved" && status === "issued" && canIssue) permitted = true;
    if (current === "issued" && status === "returned" && canReceive) permitted = true;
    if (!permitted) throw new Error("Not permitted to set that status.");

    const { error: updateError } = await admin.from("store_reservations").update({ status }).eq("id", id);
    if (updateError) throw new Error(updateError.message);

    // Stock movements: issue removes from hand; return adds back.
    if (status === "issued") {
      await admin.from("stock_movements").insert({ item_id: row.item_id, movement_type: "out", quantity: row.quantity, reference: `reservation ${id}`, created_by: user.id });
      const { data: item } = await admin.from("store_items").select("quantity_on_hand").eq("id", row.item_id).maybeSingle();
      if (item) await admin.from("store_items").update({ quantity_on_hand: Number(item.quantity_on_hand) - Number(row.quantity) }).eq("id", row.item_id);
    } else if (status === "returned") {
      await admin.from("stock_movements").insert({ item_id: row.item_id, movement_type: "in", quantity: row.quantity, reference: `reservation ${id} return`, created_by: user.id });
      const { data: item } = await admin.from("store_items").select("quantity_on_hand").eq("id", row.item_id).maybeSingle();
      if (item) await admin.from("store_items").update({ quantity_on_hand: Number(item.quantity_on_hand) + Number(row.quantity) }).eq("id", row.item_id);
    }
  } catch (error) { revalidatePath("/stores"); throw new Error(message(error)); }
  revalidatePath("/stores");
}
