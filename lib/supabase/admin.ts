import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { supabaseEnv, supabaseServiceKey } from "./config";

/**
 * Service-role client. Server-only. Every caller must authorise the current
 * user before using this client to read or mutate data.
 */
export function createAdminClient(): SupabaseClient {
  const { url } = supabaseEnv();
  const serviceKey = supabaseServiceKey();

  if (!url || !serviceKey) {
    throw new Error(
      "Supabase admin is not configured. Add NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to .env.local.",
    );
  }

  return createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
