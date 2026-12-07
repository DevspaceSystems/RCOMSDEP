import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { supabaseEnv, supabaseServiceKey } from "@/lib/supabase/config";
import { Icon } from "@/components/icon";
import { LoginForm } from "@/components/login-form";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) redirect("/");

  const { configured } = supabaseEnv();
  const serviceConfigured = Boolean(supabaseServiceKey());

  let signedInWithoutProfile = false;
  if (configured) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const {
        data: { user: authUser },
      } = await supabase.auth.getUser();
      signedInWithoutProfile = Boolean(authUser);
    }
  }

  return (
    <div className="auth-shell">
      <section className="auth-brand">
        <a className="brand" href="/">
          <span className="brand-mark">
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <rect x="3" y="12" width="4.2" height="8.5" rx="1.2" fill="currentColor" />
              <rect x="9.9" y="7" width="4.2" height="13.5" rx="1.2" fill="currentColor" />
              <rect x="16.8" y="2.5" width="4.2" height="18" rx="1.2" fill="currentColor" />
            </svg>
          </span>
          <span>
            <span className="brand-name">
              RCOM<span>/SDP</span>
            </span>
            <span className="brand-sub">Digital Workspace</span>
          </span>
        </a>
        <div className="auth-hero">
          <p className="eyebrow" style={{ color: "#7fa6d6" }}>
            Records · Communications · Operations
          </p>
          <h1 style={{ marginTop: 12 }}>
            One workspace.
            <br />
            <span>Every department.</span>
          </h1>
          <p>
            Memos, approvals, projects and people — connected in a single, auditable digital
            workplace.
          </p>
          <div className="auth-features">
            <div className="auth-feature">
              <span className="fi">
                <Icon name="approvals" size={16} />
              </span>
              <span>Data-driven approval workflows</span>
            </div>
            <div className="auth-feature">
              <span className="fi">
                <Icon name="shield" size={16} />
              </span>
              <span>Role-based access and department scope</span>
            </div>
            <div className="auth-feature">
              <span className="fi">
                <Icon name="reports" size={16} />
              </span>
              <span>Live dashboards and management reports</span>
            </div>
          </div>
        </div>
        <div className="auth-foot">RCOMSDEP v0.3 · Next.js + Supabase · Synthetic demonstration data</div>
      </section>

      <section className="auth-panel">
        <div className="auth-card">
          <h2>Welcome back</h2>
          <p>Sign in with your employee credentials to continue.</p>

          {!configured ? (
            <div className="auth-setup">
              <strong>Supabase is not configured</strong>
              Copy <code>.env.example</code> to <code>.env.local</code> and add your project URL and
              anon key. Then run the migration and seed script.
            </div>
          ) : !serviceConfigured ? (
            <div className="auth-setup">
              <strong>Service role key missing</strong>
              Add <code>SUPABASE_SERVICE_ROLE_KEY</code> to <code>.env.local</code> so the app can
              resolve roles and permissions.
            </div>
          ) : signedInWithoutProfile ? (
            <div className="auth-setup">
              <strong>Signed in, but no active staff profile was found</strong>
              Run <code>npm run seed</code> to create the synthetic profiles, check that the
              database migration has been applied, or ask an administrator to activate your profile.
              <form method="post" action="/auth/signout" style={{ marginTop: 10 }}>
                <button className="btn btn-sm" type="submit">
                  Sign out
                </button>
              </form>
            </div>
          ) : (
            <LoginForm />
          )}

          <div className="auth-demo">
            <strong>Demo accounts</strong>
            <code>employee_mining_01@rcs.example</code>
            <code>hod_mining@rcs.example · finance_officer@rcs.example</code>
            <span>
              All synthetic accounts use the password <strong>Password123!</strong> after seeding.
            </span>
          </div>
          <p className="auth-turnstile-note">
            Supabase email/password authentication. SSO / federation is not enabled on this
            deployment.
          </p>
        </div>
      </section>
    </div>
  );
}
