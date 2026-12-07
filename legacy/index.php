<?php
/**
 * RCOMSDEP PHP frontend — router + application shell.
 * URLs: http://127.0.0.1/rcomsdep/  (clean URLs via .htaccess).
 */
require_once __DIR__ . '/inc/common.php';

function rcoms_document_head($title)
{
  return '<!doctype html><html lang="en"><head><meta charset="utf-8">
    <title>' . htmlspecialchars($title) . ' — RCOMSDEP</title>
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="theme-color" content="#0a1b33">
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet">
    <link rel="stylesheet" href="/rcomsdep/inc/style.css"></head>';
}

function rcoms_brand_mark()
{
  return '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect x="3" y="12" width="4.2" height="8.5" rx="1.2" fill="currentColor"/>
      <rect x="9.9" y="7" width="4.2" height="13.5" rx="1.2" fill="currentColor"/>
      <rect x="16.8" y="2.5" width="4.2" height="18" rx="1.2" fill="currentColor"/>
    </svg>';
}

function rcoms_layout($title, $content, $user)
{
  if (!$user) {
    echo rcoms_document_head($title) . '<body>' . $content . '</body></html>';
    return;
  }

  $groups = rcoms_nav_groups($user);
  $navHtml = '';
  foreach ($groups as $group) {
    $navHtml .= '<div class="side-group">';
    if ($group['label']) {
      $navHtml .= '<div class="side-label">' . htmlspecialchars($group['label']) . '</div>';
    }
    foreach ($group['items'] as $item) {
      $active = rcoms_is_active($item['href'], $item['match'] ?? null) ? ' active' : '';
      $navHtml .= '<a class="side-link' . $active . '" href="' . htmlspecialchars(rcoms_url($item['href'])) . '">'
        . rcoms_icon($item['icon'], 18) . '<span>' . htmlspecialchars($item['label']) . '</span></a>';
    }
    $navHtml .= '</div>';
  }

  $name = $user['name'] ?? 'Colleague';
  $role = rcoms_primary_role($user);
  $unread = (int) ($user['unread_notifications'] ?? 0);
  $q = isset($_GET['q']) ? trim($_GET['q']) : '';

  $flash = rcoms_flash_get();
  $flashHtml = '';
  if ($flash) {
    $flashHtml = $flash['type'] === 'success' ? rcoms_success_note($flash['message']) : rcoms_error_note($flash['message']);
  }

  echo rcoms_document_head($title) . '<body>
  <div class="app-shell">
    <aside class="sidebar">
      <a class="brand" href="/rcomsdep/">
        <span class="brand-mark">' . rcoms_brand_mark() . '</span>
        <span><span class="brand-name">RCOM<span>/SDP</span></span><span class="brand-sub">Digital Workspace</span></span>
      </a>
      ' . $navHtml . '
      <div class="sidebar-foot">
        <div class="support-card">
          <div class="support-top">
            <span class="support-icon">' . rcoms_icon('helpdesk', 17) . '</span>
            <span><strong>Need assistance?</strong><small>Contact support desk</small></span>
          </div>
          <a class="support-btn" href="/rcomsdep/helpdesk"><span>Chat with us</span>' . rcoms_icon('arrow-right', 13) . '</a>
        </div>
        <div class="version">v0.2.0 · MySQL edition</div>
      </div>
    </aside>

    <div class="app-body">
      <header class="topbar">
        <button class="menu-btn" type="button" aria-label="Toggle navigation" onclick="document.body.classList.toggle(\'nav-open\')">' . rcoms_icon('menu', 19) . '</button>
        <form class="search-box" action="/rcomsdep/search" method="get" role="search">
          ' . rcoms_icon('search', 17) . '
          <input type="text" name="q" value="' . htmlspecialchars($q) . '" placeholder="Search anything…" aria-label="Search">
          <span class="search-kbd">⌘ K</span>
        </form>
        <div class="topbar-right">
          <a class="icon-btn" href="/rcomsdep/notifications" title="Notifications" aria-label="Notifications">
            ' . rcoms_icon('bell', 19) . ($unread > 0 ? '<span class="dot">' . ($unread > 9 ? '9+' : $unread) . '</span>' : '') . '
          </a>
          <span class="topbar-divider"></span>
          <details class="user-chip">
            <summary>
              <span class="avatar">' . htmlspecialchars(rcoms_initials($name)) . '</span>
              <span class="user-meta"><strong>' . htmlspecialchars($name) . '</strong><span>' . htmlspecialchars($role) . '</span></span>
              ' . rcoms_icon('chevron-down', 15, 'chev') . '
            </summary>
            <div class="user-menu">
              <div class="menu-head"><strong>' . htmlspecialchars($name) . '</strong><span>' . htmlspecialchars($user['work_email'] ?? '') . '</span></div>
              <a href="/rcomsdep/staff-hub">' . rcoms_icon('staff', 15) . ' Staff Hub</a>
              <a href="/rcomsdep/notifications">' . rcoms_icon('bell', 15) . ' Notifications</a>
              <a class="danger" href="/rcomsdep/logout">' . rcoms_icon('logout', 15) . ' Sign out</a>
            </div>
          </details>
        </div>
      </header>
      <main class="app-main">' . $flashHtml . $content . '</main>
    </div>
  </div>
  <script>
    document.addEventListener("keydown", function (e) {
      if ((e.metaKey || e.ctrlKey) && String(e.key).toLowerCase() === "k") {
        var input = document.querySelector(".search-box input");
        if (input) { e.preventDefault(); input.focus(); }
      }
    });
    document.addEventListener("click", function (e) {
      if (!e.target.closest(".user-chip")) {
        document.querySelectorAll(".user-chip[open]").forEach(function (d) { d.removeAttribute("open"); });
      }
      if (e.target.closest(".side-link")) { document.body.classList.remove("nav-open"); }
    });
  </script>
  </body></html>';
}

$path = rcoms_path();

// Sign out.
if ($path === '/logout') {
  $cookie = rcoms_cookie();
  if ($cookie) {
    rcoms_api('POST', '/api/auth/logout', [], $cookie);
  }
  rcoms_forget();
  session_destroy();
  session_start();
  setcookie('PHPSESSID', '', 1, '/');
  header('Location: /rcomsdep/login');
  exit;
}

$user = rcoms_user();

if (!$user && $path !== '/login') {
  rcoms_redirect('/login');
}
if ($user && $path === '/login') {
  rcoms_redirect('/');
}
if (!$user && $path === '/login') {
  require __DIR__ . '/pages/login.php';
  exit;
}

$routes = [
  '/' => 'workspace.php',
  '/memos' => 'memos.php',
  '/memos/new' => 'memos.php',
  '/approvals' => 'approvals.php',
  '/petty-cash' => 'petc.php',
  '/stores' => 'stores.php',
  '/procurement' => 'procurement.php',
  '/projects' => 'projects.php',
  '/correspondence' => 'correspondence.php',
  '/correspondence/outgoing' => 'correspondence.php',
  '/helpdesk' => 'helpdesk.php',
  '/leave' => 'leave.php',
  '/documents' => 'documents.php',
  '/documents/download' => 'documents.php',
  '/staff-hub' => 'staffhub.php',
  '/appraisals' => 'appraisals.php',
  '/management' => 'reports.php',
  '/admin' => 'admin.php',
  '/search' => 'search.php',
  '/notifications' => 'notifications.php',
];

if (isset($routes[$path])) {
  require __DIR__ . '/pages/' . $routes[$path];
  exit;
}

if (strpos($path, '/departments/') === 0) {
  require __DIR__ . '/pages/depts.php';
  exit;
}

http_response_code(404);
require __DIR__ . '/pages/404.php';
