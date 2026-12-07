<?php
require_once __DIR__ . '/../inc/common.php';

$user = rcoms_user();
$name = $user['name'] ?? 'Colleague';
$firstName = explode(' ', trim($name))[0];
$hour = (int) date('G');
$greeting = $hour < 12 ? 'Good morning' : ($hour < 17 ? 'Good afternoon' : 'Good evening');
$today = strtoupper(date('l, F j, Y'));

$dashR = rcoms_call('GET', '/api/dashboard');
$dash = $dashR['ok'] ? $dashR['json'] : [];

$apprR = rcoms_call('GET', '/api/approvals');
$approvals = $apprR['ok'] ? ($apprR['json']['tasks'] ?? []) : [];

$memoR = rcoms_call('GET', '/api/memos?limit=100');
$memos = $memoR['ok'] ? ($memoR['json']['items'] ?? []) : [];

$petcR = rcoms_call('GET', '/api/petty-cash?role=employee');
$petc = $petcR['ok'] ? ($petcR['json'] ?? []) : [];

$stores = [];
if (has_any_perm($user, [['stores', 'view'], ['stores', 'request'], ['stores', 'manage']])) {
  $storesR = rcoms_call('GET', '/api/stores/requests');
  $stores = $storesR['ok'] ? ($storesR['json'] ?? []) : [];
}

$leaveR = rcoms_call('GET', '/api/leave/requests?role=employee');
$leave = $leaveR['ok'] ? ($leaveR['json'] ?? []) : [];

$helpR = rcoms_call('GET', '/api/helpdesk/tickets?role=employee');
$helpdesk = $helpR['ok'] ? ($helpR['json'] ?? []) : [];

$postsR = rcoms_call('GET', '/api/staffhub/posts');
$posts = $postsR['ok'] ? ($postsR['json'] ?? []) : [];

$cycles = [];
if (has_any_perm($user, [['appraisal', 'self_assess'], ['appraisal', 'read_own'], ['appraisal', 'view_others']])) {
  $cyclesR = rcoms_call('GET', '/api/appraisals/cycles');
  $cycles = $cyclesR['ok'] ? ($cyclesR['json'] ?? []) : [];
}

$proc = [];
if (has_perm($user, 'procurement', 'view')) {
  $procR = rcoms_call('GET', '/api/procurement/tasks');
  $proc = $procR['ok'] ? ($procR['json'] ?? []) : [];
}

$records = array_merge($memos, $petc, $stores, $leave, $helpdesk, $proc);
$inProgressStatuses = ['submitted', 'pending', 'in_progress', 'assigned', 'new', 'returned', 'reserved', 'raised', 'quoted', 'shortage', 'open'];
$completedStatuses = ['approved', 'issued', 'fulfilled', 'closed', 'completed', 'disbursed', 'resolved', 'delivered'];
$inProgress = 0;
$completed = 0;
foreach ($records as $record) {
  $status = strtolower((string) ($record['status'] ?? $record['procurement_status'] ?? ''));
  if (in_array($status, $inProgressStatuses, true)) $inProgress++;
  if (in_array($status, $completedStatuses, true)) $completed++;
}
foreach ($cycles as $cycle) {
  if (($cycle['status'] ?? '') === 'open') $inProgress++;
}
$pending = count($approvals);

// Activity chart: volume by module (real records).
$chart = [
  ['label' => 'Memos', 'value' => count($memos)],
  ['label' => 'Finance', 'value' => count($petc)],
  ['label' => 'Stores', 'value' => count($stores)],
  ['label' => 'Leave', 'value' => count($leave)],
  ['label' => 'Helpdesk', 'value' => count($helpdesk)],
  ['label' => 'Procurement', 'value' => count($proc)],
  ['label' => 'Appraisals', 'value' => count($cycles)],
  ['label' => 'Staff Hub', 'value' => count($posts)],
];
$maxChart = max(1, max(array_column($chart, 'value')));
$barsHtml = '';
foreach ($chart as $i => $bar) {
  $h = 8 + (int) round(($bar['value'] / $maxChart) * 62);
  $barsHtml .= '<span class="bar' . ($i % 2 ? ' dim' : '') . '" style="height:' . $h . 'px" title="' . htmlspecialchars($bar['label'] . ': ' . $bar['value']) . '"></span>';
}

// Quick actions.
$quick = [];
if (has_perm($user, 'memos', 'create')) $quick[] = ['Create Memo', 'Send a circular', '/memos/new', 'memo', 'tone-blue'];
if (has_perm($user, 'pettycash', 'create')) $quick[] = ['Request Cash', 'Submit a request', '/petty-cash', 'finance', 'tone-green'];
if (has_perm($user, 'leave', 'apply')) $quick[] = ['Apply for Leave', 'View leave balance', '/leave', 'leave', 'tone-violet'];
if (has_perm($user, 'helpdesk', 'create')) $quick[] = ['Raise IT Ticket', 'Get technical support', '/helpdesk', 'helpdesk', 'tone-orange'];
if (has_perm($user, 'stores', 'request')) $quick[] = ['Request from Store', 'Access available items', '/stores', 'inventory', 'tone-blue'];
if (has_perm($user, 'documents', 'list')) $quick[] = ['Browse Documents', 'Find shared files', '/documents', 'documents', 'tone-blue'];
$quickHtml = '';
foreach ($quick as $tile) {
  $quickHtml .= '<a class="quick-tile" href="' . rcoms_url($tile[2]) . '">
      <span class="quick-ico ' . $tile[4] . '">' . rcoms_icon($tile[3], 18) . '</span>
      <span><strong>' . htmlspecialchars($tile[0]) . '</strong><span>' . htmlspecialchars($tile[1]) . '</span></span>
    </a>';
}

// Upcoming events from real records.
$events = [];
$todayIso = date('Y-m-d');
foreach ($leave as $l) {
  $start = substr((string) ($l['start_date'] ?? ''), 0, 10);
  if ($start && $start >= $todayIso && !in_array($l['status'] ?? '', ['rejected', 'cancelled'], true)) {
    $events[] = ['date' => $start, 'title' => 'Leave — ' . ($l['leave_type'] ?? 'Request'), 'meta1' => 'All day', 'meta2' => $l['reference_no'] ?? '', 'href' => '/leave?id=' . (int) $l['id']];
  }
}
foreach ($stores as $s) {
  $required = substr((string) ($s['required_by'] ?? ''), 0, 10);
  if ($required && $required >= $todayIso && !in_array($s['status'] ?? '', ['fulfilled', 'rejected'], true)) {
    $events[] = ['date' => $required, 'title' => 'Stores — ' . ($s['purpose'] ?: ($s['item_description'] ?? 'Request')), 'meta1' => 'Required by', 'meta2' => $s['reference_no'] ?? '', 'href' => '/stores?id=' . (int) $s['id']];
  }
}
foreach ($cycles as $c) {
  $closes = substr((string) ($c['closes_at'] ?? ''), 0, 10);
  if ($closes && $closes >= $todayIso && ($c['status'] ?? '') === 'open') {
    $events[] = ['date' => $closes, 'title' => 'Appraisal closes — ' . ($c['name'] ?? 'Cycle'), 'meta1' => 'Closes', 'meta2' => 'HRIS & Appraisal', 'href' => '/appraisals?id=' . (int) $c['id']];
  }
}
usort($events, fn($a, $b) => strcmp($a['date'], $b['date']));
$events = array_slice($events, 0, 3);

$calHtml = '';
foreach ($events as $event) {
  $chip = rcoms_date_chip($event['date']);
  $calHtml .= '<a class="cal-item" href="' . rcoms_url($event['href']) . '">
      <span class="cal-date"><small>' . $chip['mon'] . '</small><strong>' . $chip['day'] . '</strong><em>' . substr($chip['label'], 0, 3) . '</em></span>
      <span class="cal-main"><strong>' . htmlspecialchars($event['title']) . '</strong>
        <span class="cal-meta"><span>' . rcoms_icon('clock', 11) . htmlspecialchars($event['meta1']) . '</span><span>' . rcoms_icon('map-pin', 11) . htmlspecialchars($event['meta2']) . '</span></span>
      </span>
    </a>';
}
if (!$calHtml) {
  $calHtml = rcoms_empty_state('calendar-check', 'Nothing scheduled', 'Upcoming leave, stores deadlines and appraisal dates will appear here.', '<a class="btn btn-sm btn-soft" href="' . rcoms_url('/leave') . '">Plan leave</a>');
}

// News & updates.
$newsHtml = '';
if ($posts) {
  $post = $posts[0];
  $excerpt = trim(preg_replace('/\s+/', ' ', (string) ($post['body'] ?? '')));
  if (mb_strlen($excerpt) > 150) $excerpt = mb_substr($excerpt, 0, 150) . '…';
  $newsHtml = '<div class="news-body">
      <div class="news-media">' . rcoms_icon('staff', 46) . '</div>
      <div class="news-main">
        <span class="news-tag">' . htmlspecialchars(ucfirst($post['category'] ?? 'Update')) . '<span class="sep">·</span><span class="news-date">' . rcoms_fmt_date($post['created_at'] ?? '') . '</span></span>
        <a class="news-title" href="' . rcoms_url('/staff-hub?id=' . (int) $post['id']) . '">' . htmlspecialchars($post['title'] ?? '') . '</a>
        <p class="news-excerpt">' . htmlspecialchars($excerpt) . '</p>
        <div class="news-foot">
          <a class="card-link" href="' . rcoms_url('/staff-hub?id=' . (int) $post['id']) . '">Read more ' . rcoms_icon('arrow-right', 13) . '</a>
          <span class="news-nav"><span>' . rcoms_icon('chevron-left', 12) . '</span><span>' . rcoms_icon('chevron-right', 12) . '</span></span>
        </div>
      </div>
    </div>';
} else {
  $newsHtml = rcoms_empty_state('message', 'No updates yet', 'Share the first announcement with your team.', '<a class="btn btn-sm btn-soft" href="' . rcoms_url('/staff-hub') . '">Open Staff Hub</a>');
}

$deptHref = rcoms_url('/departments/' . ($user['department'] ?? ''));
$freq = [
  ['Staff Information', 'Update your profile', '/staff-hub', 'staff'],
  ['Department Workspace', 'Access your department', '/departments/' . ($user['department'] ?? ''), 'building'],
  ['PMS & Appraisal', 'Performance management', '/appraisals', 'appraisal'],
  has_perm($user, 'procurement', 'view')
    ? ['Procurement', 'Procurement portal', '/procurement', 'procurement']
    : ['Helpdesk', 'Get support', '/helpdesk', 'helpdesk'],
];
$freqHtml = '';
foreach ($freq as $tile) {
  $freqHtml .= '<a class="freq-tile" href="' . rcoms_url($tile[2]) . '">
      <span class="freq-ico">' . rcoms_icon($tile[3], 16) . '</span>
      <span><strong>' . htmlspecialchars($tile[0]) . '</strong><span>' . htmlspecialchars($tile[1]) . '</span></span>
    </a>';
}

$tips = [
  ['Staff Handbook', 'Helpful guidelines', '/staff-hub', 'book', 'tip-blue'],
  ['Internal Forms', '24/7 access', '/documents', 'memo', 'tip-green'],
  ['Department Guidelines', 'Policies & procedures', '/departments/' . ($user['department'] ?? ''), 'shield', 'tip-violet'],
  ['Important Contacts', 'Key contacts', '/staff-hub', 'phone', 'tip-orange'],
];
$tipsHtml = '';
foreach ($tips as $tip) {
  $tipsHtml .= '<a class="tip-tile ' . $tip[4] . '" href="' . rcoms_url($tip[2]) . '">
      <span class="tip-ico">' . rcoms_icon($tip[3], 15) . '</span>
      <span><strong>' . htmlspecialchars($tip[0]) . '</strong><span>' . htmlspecialchars($tip[1]) . '</span></span>
    </a>';
}

$heroArt = '<svg viewBox="0 0 420 230" fill="none" aria-hidden="true">
  <rect x="30" y="96" width="92" height="134" rx="5" fill="#e2ecfa"/>
  <rect x="52" y="116" width="16" height="12" rx="2" fill="#c9dcf5"/><rect x="80" y="116" width="16" height="12" rx="2" fill="#c9dcf5"/>
  <rect x="52" y="140" width="16" height="12" rx="2" fill="#c9dcf5"/><rect x="80" y="140" width="16" height="12" rx="2" fill="#c9dcf5"/>
  <rect x="52" y="164" width="16" height="12" rx="2" fill="#c9dcf5"/><rect x="80" y="164" width="16" height="12" rx="2" fill="#c9dcf5"/>
  <rect x="136" y="62" width="112" height="168" rx="5" fill="#d7e6fa"/>
  <rect x="158" y="84" width="20" height="14" rx="2" fill="#b7d1f1"/><rect x="190" y="84" width="20" height="14" rx="2" fill="#b7d1f1"/><rect x="222" y="84" width="20" height="14" rx="2" fill="#b7d1f1"/>
  <rect x="158" y="112" width="20" height="14" rx="2" fill="#b7d1f1"/><rect x="190" y="112" width="20" height="14" rx="2" fill="#b7d1f1"/><rect x="222" y="112" width="20" height="14" rx="2" fill="#b7d1f1"/>
  <rect x="158" y="140" width="20" height="14" rx="2" fill="#b7d1f1"/><rect x="190" y="140" width="20" height="14" rx="2" fill="#b7d1f1"/><rect x="222" y="140" width="20" height="14" rx="2" fill="#b7d1f1"/>
  <rect x="158" y="168" width="20" height="14" rx="2" fill="#b7d1f1"/><rect x="190" y="168" width="20" height="14" rx="2" fill="#b7d1f1"/><rect x="222" y="168" width="20" height="14" rx="2" fill="#b7d1f1"/>
  <rect x="262" y="108" width="96" height="122" rx="5" fill="#cfe0f7"/>
  <rect x="282" y="128" width="18" height="12" rx="2" fill="#aecdf0"/><rect x="312" y="128" width="18" height="12" rx="2" fill="#aecdf0"/>
  <rect x="282" y="152" width="18" height="12" rx="2" fill="#aecdf0"/><rect x="312" y="152" width="18" height="12" rx="2" fill="#aecdf0"/>
  <rect x="282" y="176" width="18" height="12" rx="2" fill="#aecdf0"/><rect x="312" y="176" width="18" height="12" rx="2" fill="#aecdf0"/>
  <circle cx="384" cy="196" r="26" fill="#dcebf7"/><rect x="378" y="196" width="12" height="34" rx="4" fill="#c3d9ee"/>
  <circle cx="22" cy="208" r="18" fill="#e3eef8"/><rect x="17" y="208" width="10" height="22" rx="3" fill="#cfdfef"/>
</svg>';

$content = '
<div class="hero">
  <div class="hero-art">' . $heroArt . '</div>
  <div class="hero-content">
    <p class="hero-date">' . $today . '</p>
    <h1>' . htmlspecialchars($greeting) . ', <span class="accent">' . htmlspecialchars($firstName) . '.</span></h1>
    <p>Your workspace is ready. Here’s what’s happening across ' . htmlspecialchars($user['department_name'] ?? 'the organization') . ' today.</p>
  </div>
</div>

<div class="card quick-card">
  <div class="card-head">
    <div class="card-title">' . rcoms_icon('bolt', 17) . ' Quick Actions</div>
    <a class="card-link" href="' . rcoms_url('/search') . '">View all ' . rcoms_icon('arrow-right', 13) . '</a>
  </div>
  <div class="quick-grid">' . $quickHtml . '</div>
</div>

<div class="dash-grid">
  <div class="dash-col">
    <div class="activity-card">
      <div class="card-head">
        <div class="card-title">' . rcoms_icon('bolt', 16) . ' Your Activity</div>
        <span class="month-pill">This month ' . rcoms_icon('chevron-down', 12) . '</span>
      </div>
      <div class="activity-body">
        <div class="activity-stats">
          <div class="activity-stat"><span class="ico blue">' . rcoms_icon('clock', 13) . ' Pending</span><strong>' . $pending . '</strong><span>Actions</span></div>
          <div class="activity-stat"><span class="ico green">' . rcoms_icon('refresh', 13) . ' In progress</span><strong>' . $inProgress . '</strong><span>Requests</span></div>
          <div class="activity-stat"><span class="ico violet">' . rcoms_icon('check', 13) . ' Completed</span><strong>' . $completed . '</strong><span>Records</span></div>
        </div>
        <div class="activity-chart">' . $barsHtml . '</div>
      </div>
    </div>

    <div class="card card-pad">
      <div class="card-head">
        <div class="card-title">' . rcoms_icon('leave', 16) . ' Upcoming Calendar</div>
        <a class="card-link" href="' . rcoms_url('/leave') . '">View calendar ' . rcoms_icon('arrow-right', 13) . '</a>
      </div>
      <div class="cal-list">' . $calHtml . '</div>
    </div>

    <div class="card card-pad">
      <div class="card-head">
        <div class="card-title">' . rcoms_icon('dashboard', 16) . ' Frequently Accessed</div>
        <a class="card-link" href="' . rcoms_url('/search') . '">Browse all ' . rcoms_icon('arrow-right', 13) . '</a>
      </div>
      <div class="freq-grid">' . $freqHtml . '</div>
    </div>
  </div>

  <div class="dash-col">
    <div class="card card-pad">
      <div class="card-head">
        <div class="card-title">' . rcoms_icon('message', 16) . ' News &amp; Updates</div>
        <a class="card-link" href="' . rcoms_url('/staff-hub') . '">View all ' . rcoms_icon('arrow-right', 13) . '</a>
      </div>
      ' . $newsHtml . '
    </div>

    <div class="card card-pad">
      <div class="card-head">
        <div class="card-title">' . rcoms_icon('sparkle', 16) . ' Your quick links</div>
        <a class="card-link" href="' . rcoms_url('/documents') . '">Resource center ' . rcoms_icon('arrow-right', 13) . '</a>
      </div>
      <div class="tips-grid">' . $tipsHtml . '</div>
    </div>

    <div class="promo-card">
      <div>
        <h3>Empowering<br>Productivity.</h3>
        <p>Every record, request and approval in one connected workspace.</p>
      </div>
      <a class="promo-arrow" href="' . $deptHref . '" aria-label="Open department workspace">' . rcoms_icon('arrow-right', 16) . '</a>
    </div>
  </div>
</div>';

rcoms_layout('Workspace', $content, $user);
