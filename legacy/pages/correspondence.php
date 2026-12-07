<?php
require_once __DIR__ . '/../inc/common.php';

$user = rcoms_user();
$h = function ($v) { return htmlspecialchars((string) ($v ?? '')); };
$scope_all = has_perm($user, 'correspondence', 'manage');
$error = '';

/* Register incoming correspondence */
$register_form = '';
if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['sender_organization'])) {
  $r = rcoms_call('POST', '/api/correspondence/incoming', [
    'sender_organization' => $_POST['sender_organization'],
    'sender_contact' => $_POST['sender_contact'] ?? '',
    'subject' => $_POST['subject'] ?? '',
    'description' => $_POST['description'] ?? '',
    'priority' => $_POST['priority'] ?? 'normal',
    'classification' => $_POST['classification'] ?? 'internal',
  ]);
  if ($r['ok']) { rcoms_flash_set('success', 'Correspondence ' . $h($r['json']['reference_no'] ?? '') . ' registered.'); rcoms_redirect('/correspondence'); exit; }
  $register_form .= rcoms_error_note($r['error'] ?? 'Registration failed');
}
$register_form .= '<details class="card card-pad" style="max-width:860px;margin-bottom:18px;">
  <summary style="cursor:pointer;font-size:12.5px;font-weight:750;display:flex;align-items:center;gap:8px;">' . rcoms_icon('correspondence', 16) . ' Register incoming correspondence</summary>
  <form method="post" class="form-grid" style="margin-top:16px;">
    <div class="field"><label>Sender organization</label><input name="sender_organization" required placeholder="City Engineering Board"></div>
    <div class="field"><label>Contact</label><input name="sender_contact" placeholder="Name or email"></div>
    <div class="field"><label>Subject</label><input name="subject" placeholder="e.g. Infrastructure grants application"></div>
    <div class="field"><label>Description</label><textarea name="description" rows="2"></textarea></div>
    <div class="field"><label>Priority</label><select name="priority"><option value="normal" selected>Normal</option><option value="high">High</option><option value="low">Low</option></select></div>
    <div class="field"><label>Classification</label><select name="classification"><option value="public" selected>Public</option><option value="internal">Internal</option><option value="confidential">Confidential</option></select></div>
    <div class="full form-actions"><button class="btn btn-primary">Register</button></div>
  </form></details>';

/* Detail */
$id = (int) ($_GET['id'] ?? 0);
if ($id) {
  if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_GET['dispatch'])) {
    $dd = rcoms_call('POST', "/api/correspondence/$id/dispatch");
    if ($dd['ok']) { rcoms_flash_set('success', 'Dispatched.'); rcoms_redirect("/correspondence?id=$id"); exit; }
    $error = rcoms_error_note($dd['error'] ?? 'Dispatch failed');
  }
  if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_GET['assign'])) {
    $a = rcoms_call('POST', "/api/correspondence/$id/assign", ['destination_department_id' => (int) ($_POST['destination_department_id'] ?? 0), 'assigned_to_user_id' => isset($_POST['assigned_to_user_id']) && $_POST['assigned_to_user_id'] !== '' ? (int) $_POST['assigned_to_user_id'] : null]);
    if ($a['ok']) { rcoms_flash_set('success', 'Correspondence assigned.'); rcoms_redirect("/correspondence?id=$id"); exit; }
    $error = rcoms_error_note($a['error'] ?? 'Assignment failed');
  }

  $d = rcoms_call('GET', "/api/correspondence/$id");
  if ($d['ok']) {
    $c = $d['json'];
    $isOut = ($c['direction'] ?? '') === 'outgoing';
    $actions = '<a class="btn" href="' . rcoms_url('/correspondence') . '">' . rcoms_icon('chevron-left', 14) . ' Back</a>';
    if ($scope_all && !$isOut) {
      $deptOpts = '';
      if (has_perm($user, 'correspondence', 'view')) {
        foreach (rcoms_user()['scope']['departments'] ?? [] as $depId) {
          $deptOpts .= '<option value="' . (int) $depId . '">Dept #' . (int) $depId . '</option>';
        }
      }
      $actions .= ' <form method="post" class="inline-form" action="' . rcoms_url("/correspondence?id=$id&assign=1") . '"><input type="hidden" name="destination_department_id" value="' . $c['destination_department_id'] ?? '' . '"><select name="assigned_to_user_id" style="width:180px;">' . $deptOpts . '</select><button class="btn">Route &amp; assign</button></form>';
    }
    if ($isOut && $scope_all) {
      $actions .= ' <form method="post" class="inline-form" action="' . rcoms_url("/correspondence?id=$id&dispatch=1") . '"><button class="btn">Mark dispatched</button></form>';
    }

    $detail = rcoms_page_head(
      'Comms · Correspondence',
      $h($c['reference_no']),
      $h($c['subject']) . ' · ' . rcoms_status_pill($c['status'] ?? '')
    ) . ($error ? rcoms_error_note($error) : '') . '
    <div class="detail-grid">
      <div class="stack">
        <div class="card card-pad">
          <dl class="kv">
            <dt>Direction</dt><dd>' . ($isOut ? 'Outgoing' : 'Incoming') . '</dd>
            <dt>From</dt><dd>' . $h($c['sender_organization']) . '</dd>
            <dt>To</dt><dd>' . $h($c['recipient_organization'] ?: '—') . '</dd>
            <dt>Priority</dt><dd>' . rcoms_status_pill($c['priority'] ?? '') . '</dd>
            <dt>Classification</dt><dd>' . rcoms_status_pill($c['classification'] ?? '') . '</dd>
            <dt>Status</dt><dd>' . rcoms_status_pill($c['status'] ?? '') . '</dd>
            <dt>Received / sent</dt><dd>' . rcoms_fmt_datetime($c['received_at'] ?? $c['dispatched_at'] ?? $c['created_at'] ?? '') . '</dd>
            <dt>Parent ref</dt><dd>' . $h($c['parent_reference_no'] ?: '—') . '</dd>
          </dl>
          ' . ($c['scanned_storage_key'] ? '<div class="divider"></div><div class="card-title" style="font-size:11px;">Scanned document</div><div class="detail-meta"><span>' . $h($c['scanned_filename'] ?: 'Scanned copy') . '</span></div>' : '') . '
        </div>
        <div class="card card-pad">
          <div class="card-title">' . rcoms_icon('correspondence', 16) . ' Description</div>
          <div class="detail-body">' . $h($c['description']) . '</div>
        </div>
      </div>
      <div class="stack"><div class="actions">' . $actions . '</div></div>
    </div>';
    rcoms_layout('Correspondence — ' . $h($c['reference_no']), $detail, $user);
    exit;
  }
}

/* Tables */
$inc = rcoms_call('GET', '/api/correspondence/incoming');
$incRows = [];
foreach (($inc['json']['items'] ?? []) as $c) {
  $incRows[] = [
    '<a class="table-link" href="' . rcoms_url('/correspondence?id=' . (int) $c['id']) . '">' . $h($c['reference_no']) . '</a>',
    $h($c['subject']),
    $h($c['sender_organization']),
    $h($c['sender_contact'] ?: '—'),
    rcoms_status_pill($c['priority'] ?? ''),
    rcoms_status_pill($c['classification'] ?? ''),
    rcoms_status_pill($c['status'] ?? ''),
    $h($c['assigned_to_user_id'] ? 'Assigned' : 'Intake'),
    $h($c['destination_department_id'] ?? ''),
    '<span class="nowrap">' . rcoms_fmt_datetime($c['received_at'] ?? $c['created_at'] ?? '') . '</span>',
  ];
}

$out = rcoms_call('GET', '/api/correspondence/outgoing');
$outRows = [];
foreach (($out['json'] ?? []) as $c) {
  $outRows[] = [
    '<a class="table-link" href="' . rcoms_url('/correspondence?id=' . (int) $c['id']) . '">' . $h($c['reference_no']) . '</a>',
    $h($c['subject']),
    $h($c['recipient_organization']),
    rcoms_status_pill($c['status'] ?? ''),
    $h($c['classification'] ?? ''),
    '<span class="nowrap">' . rcoms_fmt_datetime($c['dispatched_at'] ?? $c['created_at'] ?? '') . '</span>',
  ];
}

$content = rcoms_page_head(
  'Comms · Correspondence',
  'Correspondence',
  'Incoming (Front Desk intake) and outgoing official letters.',
  '<a class="btn btn-primary" href="' . rcoms_url('/correspondence/outgoing') . '">View outgoing</a>'
) . '
' . $register_form .
'<h2 class="section-head"><div class="card-title">' . rcoms_icon('correspondence', 15) . ' Incoming register</div></h2>' . rcoms_table(['Reference', 'Subject', 'From', 'Contact', 'Priority', 'Classification', 'Status', 'Visibility', 'Dept', 'Received'], $incRows, 'No incoming correspondence.') . '
' . '<h2 class="section-head"><div class="card-title">' . rcoms_icon('send', 15) . ' Outgoing register</div></h2>' . rcoms_table(['Reference', 'Subject', 'To', 'Status', 'Classification', 'Sent'], $outRows, 'No outgoing correspondence.') .
'<p class="page-footer">Confidential records are masked for unauthorized viewers.</p>';

rcoms_layout('Correspondence', $content, $user);
