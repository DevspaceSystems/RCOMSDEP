<?php
/**
 * RCOMSDEP PHP frontend — shared helpers.
 * Calls the RCOMSDEP Node API (http://127.0.0.1:3001) via cURL.
 */
const API_BASE = 'http://127.0.0.1:3001';

if (session_status() !== PHP_SESSION_ACTIVE) {
  session_start();
}

date_default_timezone_set('UTC');
require_once __DIR__ . '/icons.php';

function rcoms_path()
{
  if (isset($_GET['p']) && $_GET['p']) {
    return '/' . ltrim(trim($_GET['p'], '/'), '/');
  }
  $path = isset($_SERVER['PATH_INFO']) && $_SERVER['PATH_INFO']
    ? $_SERVER['PATH_INFO']
    : (isset($_SERVER['REQUEST_URI']) ? explode('?', $_SERVER['REQUEST_URI'])[0] : '/');
  $path = rtrim($path, '/');
  if (stripos($path, '/rcomsdep') === 0) {
    $path = substr($path, strlen('/rcomsdep'));
  }
  return $path === '' ? '/' : $path;
}

function rcoms_url($path)
{
  return '/rcomsdep' . ($path === '/' ? '/' : $path);
}

function rcoms_redirect($path)
{
  header('Location: ' . rcoms_url($path));
  exit;
}

function rcoms_cookie()
{
  return $_SESSION['rcoms_cookie'] ?? null;
}

function rcoms_save_cookie($cookie)
{
  if (!$cookie) {
    return;
  }
  $_SESSION['rcoms_cookie'] = trim(explode(';', $cookie)[0]);
}

function rcoms_forget()
{
  unset($_SESSION['rcoms_cookie']);
}

/** Call the RCOMSDEP backend API. Returns ['code','ok','data','json','error','set_cookie']. */
function rcoms_api($method, $path, $body = [], $cookie = null, &$setCookie = null)
{
  $setCookie = null;
  $ch = curl_init(API_BASE . $path);
  $headers = ['Content-Type: application/json', 'Accept: application/json'];
  if ($cookie) {
    $headers[] = 'Cookie: ' . $cookie;
  }
  curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_CUSTOMREQUEST => $method,
    CURLOPT_CONNECTTIMEOUT => 5,
    CURLOPT_TIMEOUT => 20,
    CURLOPT_USERAGENT => 'rcomsdep-php/0.2',
    CURLOPT_HTTPHEADER => $headers,
  ]);
  if ($method !== 'GET' && $method !== 'DELETE') {
    curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($body));
  }
  $setCookies = [];
  curl_setopt($ch, CURLOPT_HEADERFUNCTION, function ($ch, $line) use (&$setCookies) {
    if (preg_match('/^Set-Cookie:\s*(.+)$/i', trim($line), $m)) {
      $setCookies[] = trim($m[1]);
    }
    return strlen($line);
  });
  $raw = @curl_exec($ch);
  $code = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
  $err = curl_error($ch);
  curl_close($ch);
  $setCookie = $setCookies[0] ?? null;
  $json = ($raw === false || $raw === '') ? null : json_decode($raw, true);
  $ok = $code >= 200 && $code < 300 && is_array($json);
  if (!$ok && $code === 0) {
    $error = 'Cannot reach the RCOMSDEP API server at ' . API_BASE . '. Start the backend (cd backend && node server.mjs) and try again.';
  } else {
    $error = $ok ? null : ($json['error'] ?? ($err ?: "HTTP $code"));
  }
  return ['code' => $code, 'ok' => $ok, 'data' => $ok ? $json : null, 'json' => $json, 'error' => $error, 'set_cookie' => $setCookie];
}

/** API call using the current session cookie. */
function rcoms_call($method, $path, $body = [])
{
  return rcoms_api($method, $path, $body, rcoms_cookie());
}

/** Multipart upload through the current session cookie. */
function rcoms_upload($path, $fields, $fileField, $file)
{
  $ch = curl_init(API_BASE . $path);
  $post = $fields;
  $post[$fileField] = new CURLFile(
    $file['tmp_name'],
    $file['type'] ?: 'application/octet-stream',
    $file['name'] ?: 'upload.bin'
  );
  curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_POST => true,
    CURLOPT_POSTFIELDS => $post,
    CURLOPT_CONNECTTIMEOUT => 5,
    CURLOPT_TIMEOUT => 40,
    CURLOPT_HTTPHEADER => ['Accept: application/json', 'Cookie: ' . rcoms_cookie()],
  ]);
  $raw = @curl_exec($ch);
  $code = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
  curl_close($ch);
  $json = $raw === false ? null : json_decode($raw, true);
  return [
    'code' => $code,
    'ok' => $code >= 200 && $code < 300 && is_array($json),
    'json' => $json,
    'error' => $json['error'] ?? "HTTP $code",
  ];
}

/** Fetch a binary response (document download) through the session cookie. */
function rcoms_api_raw($path)
{
  $ch = curl_init(API_BASE . $path);
  curl_setopt_array($ch, [
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_CONNECTTIMEOUT => 5,
    CURLOPT_TIMEOUT => 60,
    CURLOPT_HTTPHEADER => ['Cookie: ' . rcoms_cookie()],
  ]);
  $headers = [];
  curl_setopt($ch, CURLOPT_HEADERFUNCTION, function ($ch, $line) use (&$headers) {
    if (strpos($line, ':') !== false) {
      [$k, $v] = explode(':', $line, 2);
      $headers[strtolower(trim($k))] = trim($v);
    }
    return strlen($line);
  });
  $raw = @curl_exec($ch);
  $code = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
  curl_close($ch);
  return [
    'ok' => $code >= 200 && $code < 300 && $raw !== false,
    'code' => $code,
    'body' => $raw,
    'content_type' => $headers['content-type'] ?? 'application/octet-stream',
    'filename' => $headers['content-disposition'] ?? '',
  ];
}

/** Current user (flattened: user + permissions + unread count) or null. */
function rcoms_user($fresh = false)
{
  static $cached = null;
  static $loaded = false;
  if ($loaded && !$fresh) {
    return $cached;
  }
  $loaded = true;
  $cached = null;
  $cookie = rcoms_cookie();
  if (!$cookie) {
    return null;
  }
  $r = rcoms_api('GET', '/api/auth/me', [], $cookie);
  if (!$r['ok']) {
    rcoms_forget();
    return null;
  }
  $me = $r['json'];
  $cached = array_merge($me['user'] ?? [], [
    'permissions' => $me['permissions'] ?? [],
    'scope' => $me['scope'] ?? [],
    'unread_notifications' => (int) ($me['unread_notifications'] ?? 0),
    '_cookie' => $cookie,
  ]);
  return $cached;
}

function rcoms_login($email, $password)
{
  $r = rcoms_api('POST', '/api/auth/login', ['email' => $email, 'password' => $password], null, $setCookie);
  if ($r['ok']) {
    rcoms_save_cookie($setCookie);
    return [true, null];
  }
  return [false, $r['error'] ?? 'Sign in failed'];
}

function has_perm($user, $resource, $action)
{
  if (!$user) {
    return false;
  }
  return in_array("$resource:$action", $user['permissions'] ?? [], true);
}

function has_any_perm($user, array $pairs)
{
  foreach ($pairs as $pair) {
    if (has_perm($user, $pair[0], $pair[1])) {
      return true;
    }
  }
  return false;
}

function rcoms_nav_groups($user)
{
  if (!$user) {
    return [];
  }
  $primary = [];
  $org = [];

  $primary[] = ['label' => 'Dashboard', 'href' => '/', 'icon' => 'dashboard', 'show' => true];
  $primary[] = ['label' => 'Memos', 'href' => '/memos', 'icon' => 'memo', 'show' => has_perm($user, 'memos', 'read')];
  $primary[] = ['label' => 'Approvals', 'href' => '/approvals', 'icon' => 'approvals', 'show' => has_perm($user, 'workflows', 'inbox')];
  $primary[] = ['label' => 'Finance', 'href' => '/petty-cash', 'icon' => 'finance', 'show' => has_any_perm($user, [['pettycash', 'read'], ['pettycash', 'create'], ['pettycash', 'approve'], ['pettycash', 'manage']])];
  $primary[] = ['label' => 'Inventory', 'href' => '/stores', 'icon' => 'inventory', 'show' => has_any_perm($user, [['stores', 'view'], ['stores', 'request'], ['stores', 'manage']])];
  $primary[] = ['label' => 'Procurement', 'href' => '/procurement', 'icon' => 'procurement', 'show' => has_perm($user, 'procurement', 'view')];
  $primary[] = ['label' => 'Helpdesk', 'href' => '/helpdesk', 'icon' => 'helpdesk', 'show' => has_any_perm($user, [['helpdesk', 'create'], ['helpdesk', 'read_own'], ['helpdesk', 'view_queue']])];
  $primary[] = ['label' => 'Leave', 'href' => '/leave', 'icon' => 'leave', 'show' => has_any_perm($user, [['leave', 'apply'], ['leave', 'read_own'], ['leave', 'view_queue']])];
  $primary[] = ['label' => 'Reports', 'href' => '/management', 'icon' => 'reports', 'show' => has_perm($user, 'management', 'view_reports')];
  $primary[] = ['label' => 'Projects', 'href' => '/projects', 'icon' => 'kanban', 'show' => has_perm($user, 'projects', 'view')];

  $org[] = ['label' => 'Documents', 'href' => '/documents', 'icon' => 'documents', 'show' => has_perm($user, 'documents', 'list')];
  $org[] = ['label' => 'Staff Hub', 'href' => '/staff-hub', 'icon' => 'staff', 'show' => has_perm($user, 'staffhub', 'read')];
  $org[] = ['label' => 'HRIS & Appraisal', 'href' => '/appraisals', 'icon' => 'appraisal', 'show' => has_any_perm($user, [['appraisal', 'self_assess'], ['appraisal', 'read_own'], ['appraisal', 'view_others']])];
  $org[] = ['label' => 'Correspondence', 'href' => '/correspondence', 'icon' => 'correspondence', 'show' => has_any_perm($user, [['correspondence', 'view'], ['correspondence', 'manage'], ['correspondence', 'register'], ['correspondence', 'create']])];
  $org[] = ['label' => 'Department Workspace', 'href' => '/departments/' . ($user['department'] ?? ''), 'icon' => 'building', 'show' => !empty($user['department_id']), 'match' => '/departments'];
  $org[] = ['label' => 'Administration', 'href' => '/admin', 'icon' => 'settings', 'show' => has_perm($user, 'admin', 'users_view')];

  $primary = array_values(array_filter($primary, fn($i) => $i['show']));
  $org = array_values(array_filter($org, fn($i) => $i['show']));

  $groups = [['label' => '', 'items' => $primary]];
  if ($org) {
    $groups[] = ['label' => 'Organization', 'items' => $org];
  }
  return $groups;
}

function rcoms_is_active($href, $match = null)
{
  $path = rcoms_path();
  $target = $match ?: parse_url($href, PHP_URL_PATH);
  $target = preg_replace('#^/rcomsdep#i', '', $target ?? '/');
  if ($target === '/' || $target === '') {
    return $path === '/';
  }
  return $path === $target || strpos($path, rtrim($target, '/') . '/') === 0;
}

/** Most meaningful role label for the top bar (prefers a functional role over the base Employee role). */
function rcoms_primary_role($user)
{
  $roles = $user['roles'] ?? [];
  foreach (['SystemAdministrator', 'Admin', 'Management', 'HR', 'Finance', 'HOD', 'Procurement', 'Stores', 'IT Support', 'Front Desk'] as $role) {
    if (in_array($role, $roles, true)) {
      return $role;
    }
  }
  return $roles[0] ?? ($user['job_title'] ?? 'Employee');
}

/** Turn stored enum/slug values into readable labels (annual_leave, AnnualLeave → Annual Leave). */
function rcoms_humanize($value)
{
  $s = (string) $value;
  $s = preg_replace('/([a-z0-9])([A-Z])/', '$1 $2', $s);
  $s = str_replace(['_', '-'], ' ', $s);
  $s = trim(preg_replace('/\s+/', ' ', $s));
  return $s === '' ? '' : ucfirst($s);
}

function rcoms_initials($name)
{
  $parts = preg_split('/\s+/', trim((string) $name));
  $first = $parts[0] ?? '';
  $last = count($parts) > 1 ? $parts[count($parts) - 1] : '';
  $initials = strtoupper(mb_substr($first, 0, 1) . mb_substr($last, 0, 1));
  return $initials !== '' ? $initials : 'RC';
}

function rcoms_time_ago($iso)
{
  if (!$iso) {
    return '';
  }
  try {
    $then = new DateTimeImmutable($iso);
    $now = new DateTimeImmutable('now');
    $diff = $now->getTimestamp() - $then->getTimestamp();
    if ($diff < 60) return 'just now';
    if ($diff < 3600) return floor($diff / 60) . 'm ago';
    if ($diff < 86400) return floor($diff / 3600) . 'h ago';
    if ($diff < 172800) return 'yesterday';
    if ($diff < 604800) return floor($diff / 86400) . 'd ago';
    return $then->format('M j');
  } catch (Throwable $e) {
    return (string) $iso;
  }
}

function rcoms_date_chip($iso)
{
  try {
    $d = new DateTimeImmutable($iso);
    return ['day' => $d->format('d'), 'mon' => strtoupper($d->format('M')), 'label' => $d->format('D, M j')];
  } catch (Throwable $e) {
    return ['day' => '--', 'mon' => '---', 'label' => (string) $iso];
  }
}

function rcoms_fmt_date($iso)
{
  if (!$iso) {
    return '—';
  }
  try {
    return (new DateTimeImmutable($iso))->format('M j, Y');
  } catch (Throwable $e) {
    return (string) $iso;
  }
}

function rcoms_fmt_datetime($iso)
{
  if (!$iso) {
    return '—';
  }
  try {
    return (new DateTimeImmutable($iso))->format('M j, Y · g:i A');
  } catch (Throwable $e) {
    return (string) $iso;
  }
}

function rcoms_num($value, $decimals = 2)
{
  return number_format((float) $value, $decimals);
}

function rcoms_money($cents)
{
  $cents = (int) round((float) $cents);
  $sign = $cents < 0 ? '-' : '';
  $abs = abs($cents);
  return sprintf('%s%s.%02d', $sign, number_format(intdiv($abs, 100)), $abs % 100);
}

function rcoms_status_pill($status)
{
  $raw = strtolower((string) $status);
  $key = preg_replace('/[^a-z0-9]+/', '-', $raw);
  $labels = [
    'in_progress' => 'In progress',
    'in-progress' => 'In progress',
    'submitted' => 'Submitted',
    'draft' => 'Draft',
    'returned' => 'Returned',
    'approved' => 'Approved',
    'rejected' => 'Rejected',
    'pending' => 'Pending',
    'reserved' => 'Reserved',
    'shortage' => 'Shortage',
    'fulfilled' => 'Fulfilled',
    'issued' => 'Issued',
    'ordered' => 'Ordered',
    'delivered' => 'Delivered',
    'quoted' => 'Quoted',
    'raised' => 'Raised',
    'closed' => 'Closed',
    'completed' => 'Completed',
    'new' => 'New',
    'assigned' => 'Assigned',
    'resolved' => 'Resolved',
    'active' => 'Active',
    'suspended' => 'Suspended',
    'deactivated' => 'Deactivated',
    'open' => 'Open',
    'calibrating' => 'Calibrating',
    'dispatched' => 'Dispatched',
    'registered' => 'Registered',
    'acknowledged' => 'Acknowledged',
    'public' => 'Public',
    'internal' => 'Internal',
    'confidential' => 'Confidential',
    'restricted' => 'Restricted',
    'high' => 'High',
    'normal' => 'Normal',
    'low' => 'Low',
    'urgent' => 'Urgent',
    'disbursed' => 'Disbursed',
  ];
  $label = $labels[$raw] ?? ucfirst(str_replace('_', ' ', $raw));
  return '<span class="status-pill status-' . htmlspecialchars($key) . '">' . htmlspecialchars($label) . '</span>';
}

function rcoms_table($headers, $rows, $empty = 'No records.', $class = '')
{
  $out = '<div class="table-card ' . htmlspecialchars($class) . '"><div class="table-scroll"><table class="data-table"><thead><tr>';
  foreach ($headers as $h) {
    $out .= '<th>' . $h . '</th>';
  }
  $out .= '</tr></thead><tbody>';
  if (empty($rows)) {
    $out .= '<tr><td colspan="' . count($headers) . '" class="empty">' . htmlspecialchars($empty) . '</td></tr>';
  }
  foreach ($rows as $row) {
    $out .= '<tr>';
    foreach ($row as $cell) {
      $out .= '<td>' . $cell . '</td>';
    }
    $out .= '</tr>';
  }
  return $out . '</tbody></table></div></div>';
}

function rcoms_page_head($eyebrow, $title, $subtitle = '', $actions = '')
{
  return '<div class="page-head">
    <div class="page-head-main">
      <p class="eyebrow">' . $eyebrow . '</p>
      <h1 class="page-title">' . $title . '</h1>
      ' . ($subtitle ? '<p class="page-sub">' . $subtitle . '</p>' : '') . '
    </div>
    ' . ($actions ? '<div class="page-head-actions">' . $actions . '</div>' : '') . '
  </div>';
}

function rcoms_empty_state($icon, $title, $text = '', $action = '')
{
  return '<div class="empty-state">' . rcoms_icon($icon, 30) . '<h3>' . $title . '</h3>' . ($text ? '<p>' . $text . '</p>' : '') . $action . '</div>';
}

function rcoms_error_note($message)
{
  return '<div class="notice notice-error">' . rcoms_icon('alert', 16) . '<span>' . htmlspecialchars((string) $message) . '</span></div>';
}

function rcoms_success_note($message)
{
  return '<div class="notice notice-success">' . rcoms_icon('check-circle', 16) . '<span>' . htmlspecialchars((string) $message) . '</span></div>';
}

function rcoms_flash_set($type, $message)
{
  $_SESSION['rcoms_flash'] = ['type' => $type, 'message' => $message];
}

function rcoms_flash_get()
{
  $flash = $_SESSION['rcoms_flash'] ?? null;
  unset($_SESSION['rcoms_flash']);
  return $flash;
}

function rcoms_notification_href($link)
{
  $link = (string) $link;
  $map = [
    '#^/memos/(\d+)#' => '/memos?id=$1',
    '#^/petty-cash/(\d+)#' => '/petty-cash?id=$1',
    '#^/stores/(\d+)#' => '/stores?id=$1',
    '#^/leave/(\d+)#' => '/leave?id=$1',
    '#^/helpdesk/(?:tickets/)?(\d+)#' => '/helpdesk?id=$1',
    '#^/documents/(\d+)#' => '/documents?id=$1',
    '#^/staff-hub/(\d+)#' => '/staff-hub?id=$1',
    '#^/correspondence/(\d+)#' => '/correspondence?id=$1',
    '#^/procurement/tasks/(\d+)#' => '/procurement?id=$1',
    '#^/procurement/(\d+)#' => '/procurement?id=$1',
    '#^/approvals/(\d+)#' => '/approvals?id=$1',
  ];
  foreach ($map as $pattern => $target) {
    if (preg_match($pattern, $link, $m)) {
      return '/rcomsdep' . str_replace('$1', $m[1], $target);
    }
  }
  return '/rcomsdep/notifications';
}

function rcoms_record_href($type, $id)
{
  $map = [
    'memo' => '/memos?id=',
    'petty_cash' => '/petty-cash?id=',
    'projects' => '/projects?id=',
    'stores' => '/stores?id=',
    'helpdesk' => '/helpdesk?id=',
    'leave' => '/leave?id=',
    'document' => '/documents?id=',
    'staffhub' => '/staff-hub?id=',
    'correspondence' => '/correspondence?id=',
    'procurement' => '/procurement?id=',
  ];
  if (!isset($map[$type])) {
    return '/rcomsdep/search';
  }
  return '/rcomsdep' . $map[$type] . (int) $id;
}

function rcoms_type_label($type)
{
  $labels = [
    'memo' => 'Memo',
    'petty_cash' => 'Petty cash',
    'projects' => 'Projects',
    'stores' => 'Stores',
    'helpdesk' => 'Helpdesk',
    'leave' => 'Leave',
    'document' => 'Document',
    'staffhub' => 'Staff Hub',
    'correspondence' => 'Correspondence',
    'procurement' => 'Procurement',
    'user' => 'People',
  ];
  return $labels[$type] ?? ucfirst(str_replace('_', ' ', (string) $type));
}

function rcoms_type_icon($type)
{
  $icons = [
    'memo' => 'memo',
    'petty_cash' => 'finance',
    'projects' => 'kanban',
    'stores' => 'inventory',
    'helpdesk' => 'helpdesk',
    'leave' => 'leave',
    'document' => 'documents',
    'staffhub' => 'staff',
    'correspondence' => 'correspondence',
    'procurement' => 'procurement',
    'user' => 'staff',
  ];
  return $icons[$type] ?? 'dot';
}
