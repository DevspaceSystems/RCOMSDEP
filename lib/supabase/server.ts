import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { supabaseEnv } from "./config";

/**
 * Cookie-bound Supabase client for Server Components, Server Actions and
 * Route Handlers. Returns null when the project has not been configured yet.
 */
export async function createSupabaseServerClient() {
  const { url, anonKey, configured } = supabaseEnv();
  if (!configured || !url || !anonKey) return null;

  const cookieStore = await cookies();

  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Called from a Server Component; the proxy refreshes the session.
        }
      },
    },
  });
}
