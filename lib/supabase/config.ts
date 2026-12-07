/**
 * Supabase environment resolution.
 *
 * Supabase now issues either legacy JWT keys (`anon`, `service_role`) or the
 * newer publishable/secret keys (`sb_publishable_…`, `sb_secret_…`). Both work
 * with supabase-js, so the publishable key is accepted wherever the anon key is.
 */
export function supabaseEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  return {
    url,
    anonKey,
    configured: Boolean(url && anonKey),
  };
}

export function supabaseServiceKey() {
  return process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY;
}

export function requireSupabaseEnv() {
  const env = supabaseEnv();
  if (!env.url || !env.anonKey) {
    throw new Error(
      "Supabase is not configured. Copy .env.example to .env.local and add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY (or NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY).",
    );
  }
  return env as { url: string; anonKey: string; configured: true };
}
