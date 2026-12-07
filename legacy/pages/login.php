<?php
require_once __DIR__ . '/../inc/common.php';

$error = '';
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
  $email = trim($_POST['email'] ?? '');
  $password = (string) ($_POST['password'] ?? '');
  [$ok, $err] = rcoms_login($email, $password);
  if ($ok) {
    rcoms_redirect('/');
  }
  $error = $err ?: 'Sign in failed';
}

$content = '
<div class="auth-shell">
  <section class="auth-brand">
    <a class="brand" href="/rcomsdep/">
      <span class="brand-mark">' . rcoms_brand_mark() . '</span>
      <span><span class="brand-name">RCOM<span>/SDP</span></span><span class="brand-sub">Digital Workspace</span></span>
    </a>
    <div class="auth-hero">
      <p class="eyebrow" style="color:#7fa6d6;">Records · Communications · Operations</p>
      <h1 style="margin-top:12px;">One workspace.<br><span>Every department.</span></h1>
      <p>Memos, approvals, finance, stores, procurement and people — connected in a single, auditable digital workplace.</p>
      <div class="auth-features">
        <div class="auth-feature"><span class="fi">' . rcoms_icon('approvals', 16) . '</span><span>Data-driven approval workflows</span></div>
        <div class="auth-feature"><span class="fi">' . rcoms_icon('shield', 16) . '</span><span>Role-based access and department scope</span></div>
        <div class="auth-feature"><span class="fi">' . rcoms_icon('reports', 16) . '</span><span>Live dashboards and management reports</span></div>
      </div>
    </div>
    <div class="auth-foot">RCOMSDEP v0.2 · MySQL edition · Synthetic demonstration data</div>
  </section>

  <section class="auth-panel">
    <div class="auth-card">
      <h2>Welcome back</h2>
      <p>Sign in with your employee credentials to continue.</p>
      ' . ($error ? rcoms_error_note($error) : '') . '
      <form class="auth-form" method="post" action="/rcomsdep/login">
        <div class="field">
          <label for="email">Work email</label>
          <input id="email" type="email" name="email" placeholder="you@rcs.example" required autofocus value="' . htmlspecialchars($_POST['email'] ?? '') . '">
        </div>
        <div class="field">
          <label for="password">Password</label>
          <input id="password" type="password" name="password" placeholder="••••••••••" required autocomplete="current-password">
        </div>
        <label class="auth-toggle"><input type="checkbox" id="show-password">Show password</label>
        <button type="submit" class="btn btn-primary btn-block btn-lg">Sign in ' . rcoms_icon('arrow-right', 16) . '</button>
      </form>
      <div class="auth-demo">
        <strong>Demo accounts</strong>
        <code>employee_mining_01@rcs.example</code>
        <code>hod_mining@rcs.example · finance_officer@rcs.example</code>
        <span>All synthetic accounts use the password <strong>Password123!</strong></span>
      </div>
      <p class="auth-turnstile-note">Local session authentication. SSO / federation not enabled on this deployment — ask your administrator about joining the federation.</p>
      <script>document.addEventListener("DOMContentLoaded", function(){ var t = document.getElementById("show-password"); if (t) { t.addEventListener("change", function(){ document.getElementById("password").type = t.checked ? "text" : "password"; }); } });</script>
    </div>
  </section>
</div>';

  rcoms_layout('Sign in', $content, null);
