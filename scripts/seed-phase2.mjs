/**
 * Phase-2 synthetic seed. Run AFTER applying supabase/migrations/20261203000000_core.sql
 * AND supabase/migrations/20261203020000_phase2.sql, with NEXT_PUBLIC_SUPABASE_URL +
 * SUPABASE_SERVICE_ROLE_KEY in .env.local/.env. Synthetic data only.
 */
import { createClient } from "@supabase/supabase-js";

for (const file of [".env.local", ".env"]) {
  try {
    process.loadEnvFile?.(file);
  } catch {
    // optional
  }
}

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY;
if (!url || !serviceKey) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.");
  process.exit(1);
}

const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

async function ref(type) {
  const { data, error } = await admin.rpc("next_reference", { p_type: type });
  if (error) throw new Error(`next_reference ${type}: ${error.message}`);
  return data;
}

const TODAY = new Date().toISOString().slice(0, 10);
const plusDays = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

async function main() {
  const { data: people, error } = await admin.from("profiles").select("id, employee_no").eq("employment_status", "active");
  if (error) throw error;
  if (!people?.length) throw new Error("No profiles — run `npm run seed` first.");
  const byNo = Object.fromEntries(people.map((p) => [p.employee_no, p.id]));
  const anyUser = people[0].id;
  const itUser = byNo["ITO-01"] ?? anyUser;
  const hodMining = byNo["HOD-03"] ?? anyUser;
  const empMining = byNo["EMP-101"] ?? anyUser;
  const finance = byNo["FIN-01"] ?? anyUser;
  const frontDesk = byNo["FD-01"] ?? anyUser;

  // Helpdesk
  const { count: ticketCount } = await admin.from("helpdesk_tickets").select("id", { count: "exact", head: true });
  if (!ticketCount) {
    await admin.from("helpdesk_tickets").insert([
      { reference_no: await ref("helpdesk_ticket"), subject: "Laptop battery not charging", category: "Hardware", priority: "high", status: "open", requester_id: empMining, assigned_to: itUser, body: "Synthetic ticket." },
      { reference_no: await ref("helpdesk_ticket"), subject: "VPN access request", category: "Access", priority: "normal", status: "in_progress", requester_id: hodMining, assigned_to: itUser, body: "Synthetic ticket." },
      { reference_no: await ref("helpdesk_ticket"), subject: "Shared printer jam", category: "Facilities", priority: "low", status: "resolved", requester_id: frontDesk, body: "Synthetic ticket." },
    ]);
  }

  // Leave
  const { count: leaveCount } = await admin.from("leave_requests").select("id", { count: "exact", head: true });
  if (!leaveCount) {
    await admin.from("leave_requests").insert({
      reference_no: await ref("leave_request"),
      user_id: empMining, leave_type: "annual", start_date: plusDays(7), end_date: plusDays(9), days: 3,
      reason: "Synthetic leave request.", status: "pending", approver_id: hodMining,
    }).catch(() => {});
  }

  // Petty cash
  const { count: pcCount } = await admin.from("petty_cash_requests").select("id", { count: "exact", head: true });
  if (!pcCount) {
    await admin.from("petty_cash_requests").insert({
      reference_no: await ref("petty_cash_request"), requester_id: hodMining, purpose: "Site inspection refreshments",
      amount: 150.0, status: "submitted", approved_by: finance,
    }).catch(() => {});
  }

  // Stores
  const { count: itemCount } = await admin.from("store_items").select("id", { count: "exact", head: true });
  if (!itemCount) {
    await admin.from("store_items").insert([
      { sku: "SAFE-HELMET", name: "Safety helmet", category: "PPE", unit: "unit", quantity_on_hand: 40, reorder_level: 5, location: "Stores A1" },
      { sku: "GLOVE-NIT", name: "Nitrile gloves (box)", category: "PPE", unit: "box", quantity_on_hand: 24, reorder_level: 6, location: "Stores A2" },
    ]).catch(() => {});
  }

  // Correspondence
  const { count: corrCount } = await admin.from("correspondence").select("id", { count: "exact", head: true });
  if (!corrCount) {
    await admin.from("correspondence").insert({
      reference_no: await ref("correspondence"), subject: "Quarterly safety bulletin", direction: "outgoing",
      classification: "Internal", recipient: "All staff", created_by: anyUser, status: "draft", reference_date: TODAY,
    }).catch(() => {});
  }

  // Appraisals
  const { count: cycleCount } = await admin.from("appraisal_cycles").select("id", { count: "exact", head: true });
  if (!cycleCount) {
    const { data: cycle } = await admin.from("appraisal_cycles")
      .insert({ name: "2026 Annual Review", period_start: "2026-01-01", period_end: "2026-12-31", status: "open" })
      .select("id").single();
    if (cycle) {
      await admin.from("appraisals").insert({ cycle_id: cycle.id, user_id: empMining, manager_id: hodMining, status: "draft" }).catch(() => {});
    }
  }

  console.log("Phase-2 synthetic seed applied.");
}

main().catch((e) => { console.error(e); process.exit(1); });
