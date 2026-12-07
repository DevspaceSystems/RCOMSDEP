<?php
require_once __DIR__ . '/../inc/common.php';

$user = rcoms_user();
$id = (int) ($_GET['id'] ?? 0);
$isNew = rcoms_path() === '/memos/new';
$error = '';

/* ---------------------------------------------------------------- New memo */
if ($isNew) {
  if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $payload = [
      'department_id' => (int) $user['department_id'],
      'type' => trim($_POST['type'] ?? 'General'),
      'subject' => trim($_POST['subject'] ?? ''),
      'body' => (string) ($_POST['body'] ?? ''),
    ];
    $r = rcoms_call('POST', '/api/memos', $payload);
    if ($r['ok']) {
      $newId = (int) ($r['json']['id'] ?? 0);
      if (isset($_POST['submit_now'])) {
        $s = rcoms_call('POST', '/api/memos/' . $newId . '/submit');
        if (!$s['ok']) {
          rcoms_flash_set('error', $s['error'] ?? 'Draft created but submission failed');
          rcoms_redirect('/memos?id=' . $newId);
        }
        rcoms_flash_set('success', 'Memo submitted for approval.');
      } else {
        rcoms_flash_set('success', 'Draft memo created.');
      }
      rcoms_redirect('/memos?id=' . $newId);
    }
    $error = $r['error'] ?? 'Could not create memo';
  }

  $typesR = rcoms_call('GET', '/api/memos/types');
  $types = $typesR['ok'] ? ($typesR['json'] ?? []) : [];
  $options = '';
  foreach ($types as $t) {
    $options .= '<option value="' . htmlspecialchars($t['name']) . '">' . htmlspecialchars($t['name']) . '</option>';
  }
  if (!$options) {
    foreach (['General', 'Announcement', 'Petty cash', 'Purchase', 'Technical'] as $t) {
      $options .= '<option value="' . $t . '">' . $t . '</option>';
    }
  }

  $content = '<div class="page-head">
      <div class="page-head-main">
        <p class="eyebrow">Memos · New</p>
        <h1 class="page-title">Create a memo</h1>
        <p class="page-sub">Draft a circular or request. Submitting routes it through the configured approval stages.</p>
      </div>
      <div class="page-head-actions"><a class="btn" href="' . rcoms_url('/memos') . '">' . rcoms_icon('chevron-left', 15) . ' Back to memos</a></div>
    </div>
    ' . ($error ? rcoms_error_note($error) : '') . '
    <div class="card card-pad" style="max-width:860px;">
      <form method="post" action="' . rcoms_url('/memos/new') . '" class="form-grid">
        <div class="field">
          <label for="type">Memo type</label>
          <select id="type" name="type">' . $options . '</select>
        </div>
        <div class="field">
          <label>Department</label>
          <input type="text" value="' . htmlspecialchars($user['department_name'] ?? '') . '" disabled>
        </div>
        <div class="field full">
          <label for="subject">Subject</label>
          <input id="subject" type="text" name="subject" required maxlength="300" placeholder="e.g. Request for field transport support" value="' . htmlspecialchars($_POST['subject'] ?? '') . '">
        </div>
        <div class="field full">
          <label for="body">Memo body</label>
          <textarea id="body" name="body" rows="9" required placeholder="Write the full memo…">' . htmlspecialchars($_POST['body'] ?? '') . '</textarea>
          <span class="hint">Memos are visible to the requester, approvers and the department within your authorized scope.</span>
        </div>
        <div class="full form-actions">
          <a class="btn" href="' . rcoms_url('/memos') . '">Cancel</a>
          <button class="btn" type="submit" name="save_draft" value="1">Save draft</button>
          <button class="btn btn-primary" type="submit" name="submit_now" value="1">Create &amp; submit ' . rcoms_icon('arrow-right', 15) . '</button>
        </div>
      </form>
    </div>';
  rcoms_layout('New memo', $content, $user);
  exit;
}

/* ------------------------------------------------------------- Memo detail */
if ($id) {
  if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $op = $_POST['op'] ?? '';
    if ($op === 'submit') {
      $r = rcoms_call('POST', '/api/memos/' . $id . '/submit');
    } elseif (in_array($op, ['approve', 'return', 'reject'], true)) {
      $r = rcoms_call('POST', '/api/memos/' . $id . '/actions', ['decision' => $op, 'comment' => trim($_POST['comment'] ?? '')]);
    } else {
      $r = ['ok' => false, 'error' => 'Unknown action'];
    }
    if ($r['ok']) {
      rcoms_flash_set('success', $op === 'submit' ? 'Memo submitted for approval.' : 'Decision recorded.');
      rcoms_redirect('/memos?id=' . $id);
    }
    $error = $r['error'] ?? 'Action failed';
  }

  $d = rcoms_call('GET', '/api/memos/' . $id);
  if (!$d['ok']) {
    http_response_code(404);
    require __DIR__ . '/404.php';
    exit;
  }
  $m = $d['json'];
  $instance = $m['instance'] ?? null;
  $actions = $instance['actions'] ?? [];
  $stages = $instance['definition']['stages'] ?? [];
  $pendingAction = null;
  foreach ($actions as $a) {
    if (($a['status'] ?? '') === 'pending' && (int) ($a['assigned_to_user_id'] ?? 0) === (int) $user['id']) {
      $pendingAction = $a;
      break;
    }
  }

  $timeline = '';
  foreach ($actions as $a) {
    $stage = $stages[(int) ($a['stage'] ?? 0)]['label'] ?? ('Stage ' . ((int) ($a['stage'] ?? 0) + 1));
    $isDone = ($a['status'] ?? '') !== 'pending';
    $cls = $isDone ? (($a['decision'] ?? '') === 'reject' ? 'rejected' : 'done') : '';
    $actor = $a['actor'] ?? null;
    $who = $actor ? trim(($actor['first_name'] ?? '') . ' ' . ($actor['last_name'] ?? '')) : '';
    $timeline .= '<div class="tl-item ' . $cls . '">
        <div class="tl-title">' . htmlspecialchars($stage) . ' · ' . htmlspecialchars($isDone ? ucfirst((string) ($a['decision'] ?? $a['status'] ?? '')) : 'Pending') . '</div>
        <div class="tl-meta">' . ($who ? htmlspecialchars($who) . ' · ' : '') . ($a['acted_at'] ? rcoms_fmt_datetime($a['acted_at']) : 'Awaiting decision') . '</div>
        ' . (!empty($a['comment']) ? '<div class="tl-comment">' . htmlspecialchars($a['comment']) . '</div>' : '') . '
      </div>';
  }

  $attachments = '';
  foreach (($m['attachments'] ?? []) as $att) {
    $attachments .= '<div class="row" style="padding:8px 0;border-bottom:1px solid var(--line);">
        <span style="color:var(--muted);">' . rcoms_icon('documents', 15) . '</span>
        <span style="font-size:11px;font-weight:600;">' . htmlspecialchars($att['original_name'] ?? $att['filename'] ?? 'Attachment') . '</span>
        <span class="muted small" style="margin-left:auto;">' . (int) round(((int) ($att['size_bytes'] ?? 0)) / 1024) . ' KB</span>
      </div>';
  }

  $decisionForm = '';
  if ($pendingAction) {
    $decisionForm = '<div class="card card-pad">
        <div class="card-title" style="margin-bottom:10px;">' . rcoms_icon('approvals', 16) . ' Your decision</div>
        <form method="post" action="' . rcoms_url('/memos?id=' . $id) . '">
          <div class="field"><label for="comment">Comment</label><textarea id="comment" name="comment" rows="3" placeholder="Optional, or required when returning a memo."></textarea></div>
          <div class="form-actions" style="justify-content:flex-start;margin-top:12px;">
            <button class="btn btn-primary" name="op" value="approve">' . rcoms_icon('check', 15) . ' Approve</button>
            <button class="btn" name="op" value="return">Return for changes</button>
            <button class="btn btn-danger" name="op" value="reject">Reject</button>
          </div>
        </form>
      </div>';
  } elseif (in_array($m['status'] ?? '', ['draft', 'returned'], true) && (int) ($m['requester_id'] ?? 0) === (int) $user['id']) {
    $decisionForm = '<div class="card card-pad">
        <div class="card-title" style="margin-bottom:6px;">' . rcoms_icon('send', 16) . ' Ready to submit</div>
        <p class="muted small" style="margin-bottom:12px;">Submitting starts the configured approval workflow for this memo type.</p>
        <form method="post" action="' . rcoms_url('/memos?id=' . $id) . '">
          <button class="btn btn-primary" name="op" value="submit">Submit for approval ' . rcoms_icon('arrow-right', 15) . '</button>
        </form>
      </div>';
  }

  $content = '<div class="page-head">
      <div class="page-head-main">
        <p class="eyebrow">' . htmlspecialchars($m['memo_reference_no'] ?? 'Memo') . '</p>
        <h1 class="page-title">' . htmlspecialchars($m['subject'] ?? '') . '</h1>
        <p class="page-sub">' . htmlspecialchars(rcoms_humanize($m['type'] ?? '')) . ' · ' . htmlspecialchars($m['department_name'] ?? '') . ' · created ' . rcoms_fmt_datetime($m['created_at'] ?? '') . '</p>
      </div>
      <div class="page-head-actions">' . rcoms_status_pill($m['status'] ?? '') . '<a class="btn" href="' . rcoms_url('/memos') . '">' . rcoms_icon('chevron-left', 15) . ' Back</a></div>
    </div>
    ' . ($error ? rcoms_error_note($error) : '') . '
    <div class="detail-grid">
      <div class="stack">
        <div class="card card-pad">
          <div class="detail-meta" style="margin-top:0;">
            <span>Requested by <strong>' . htmlspecialchars($m['requester_name'] ?? '') . '</strong></span>
            <span>' . rcoms_icon('clock', 12) . ' ' . rcoms_fmt_datetime($m['submitted_at'] ?? $m['created_at'] ?? '') . '</span>
            <span>' . rcoms_icon('building', 12) . ' ' . htmlspecialchars($m['department_name'] ?? '') . '</span>
          </div>
          <div class="divider"></div>
          <div class="detail-body">' . htmlspecialchars($m['body'] ?? '') . '</div>
          ' . ($attachments ? '<div class="divider"></div><div class="card-title" style="font-size:11px;margin-bottom:4px;">Attachments</div>' . $attachments : '') . '
        </div>
        ' . $decisionForm . '
      </div>
      <div class="stack">
        <div class="card card-pad">
          <div class="card-head"><div class="card-title">' . rcoms_icon('clock', 16) . ' Approval trail</div></div>
          ' . ($timeline ? '<div class="timeline">' . $timeline . '</div>' : rcoms_empty_state('approvals', 'No workflow yet', 'Submit the memo to start the approval trail.')) . '
        </div>
      </div>
    </div>';
  rcoms_layout('Memo — ' . ($m['memo_reference_no'] ?? ''), $content, $user);
  exit;
}

/* ---------------------------------------------------------------- Memo list */
$status = isset($_GET['status']) ? trim($_GET['status']) : '';
$search = isset($_GET['q']) ? trim($_GET['q']) : '';
$query = '/api/memos?limit=100';
if ($status) $query .= '&status=' . urlencode($status);
if ($search) $query .= '&search=' . urlencode($search);
$r = rcoms_call('GET', $query);
$items = $r['ok'] ? ($r['json']['items'] ?? []) : [];

$rows = [];
foreach ($items as $m) {
  $rows[] = [
    '<a class="table-link" href="' . rcoms_url('/memos?id=' . (int) $m['id']) . '">' . htmlspecialchars($m['memo_reference_no'] ?? '') . '</a>',
    '<a class="table-link" href="' . rcoms_url('/memos?id=' . (int) $m['id']) . '">' . htmlspecialchars($m['subject'] ?? '') . '</a><span class="sub">' . htmlspecialchars(rcoms_humanize($m['type'] ?? '')) . '</span>',
    rcoms_status_pill($m['status'] ?? ''),
    htmlspecialchars($m['requester_name'] ?? ''),
    htmlspecialchars($m['department_name'] ?? ''),
    '<span class="nowrap">' . rcoms_fmt_date($m['created_at'] ?? '') . '</span>',
  ];
}

$tabs = ['' => 'All', 'draft' => 'Drafts', 'submitted' => 'Submitted', 'returned' => 'Returned', 'approved' => 'Approved', 'rejected' => 'Rejected'];
$filters = '';
foreach ($tabs as $key => $label) {
  $href = '/memos' . ($key ? '?status=' . $key : '') . ($search ? ($key ? '&' : '?') . 'q=' . urlencode($search) : '');
  $filters .= '<a class="chip' . ($status === $key ? ' active' : '') . '" href="' . rcoms_url($href) . '">' . htmlspecialchars($label) . '</a>';
}

$content = rcoms_page_head(
  'Workspace · Memos',
  'Memos',
  'Drafts, submissions and approval trails — routed by memo type and department.',
  (has_perm($user, 'memos', 'create') ? '<a class="btn btn-primary" href="' . rcoms_url('/memos/new') . '">' . rcoms_icon('plus', 15) . ' New memo</a>' : '')
) . '
<div class="row" style="justify-content:space-between;margin-bottom:14px;">
  <div class="filters">' . $filters . '</div>
  <form method="get" action="' . rcoms_url('/memos') . '" class="row" style="gap:6px;">
    ' . ($status ? '<input type="hidden" name="status" value="' . htmlspecialchars($status) . '">' : '') . '
    <input class="input-sm" style="width:220px;border:1px solid var(--line-2);background:#fff;" type="text" name="q" value="' . htmlspecialchars($search) . '" placeholder="Search memos…">
    <button class="btn btn-sm">' . rcoms_icon('search', 14) . '</button>
  </form>
</div>
' . rcoms_table(['Reference', 'Subject', 'Status', 'Owner', 'Department', 'Created'], $rows, 'No memos match this view.') . '
<p class="page-footer">Memos are scoped to your role and department. Approval routes are data-driven.</p>';

rcoms_layout('Memos', $content, $user);
