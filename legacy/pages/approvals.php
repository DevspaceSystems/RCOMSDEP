<?php
require_once __DIR__ . '/../inc/common.php';

$user = rcoms_user();
$error = '';

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
  $actionId = (int) ($_POST['action_id'] ?? 0);
  $op = $_POST['op'] ?? '';
  if ($actionId && in_array($op, ['approve', 'return', 'reject'], true)) {
    $r = rcoms_call('POST', '/api/approvals/' . $actionId . '/actions', [
      'decision' => $op,
      'comment' => trim($_POST['comment'] ?? ''),
    ]);
    if ($r['ok']) {
      rcoms_flash_set('success', 'Decision recorded — the request has moved to the next stage.');
      rcoms_redirect('/approvals');
    }
    $error = $r['error'] ?? 'Action failed';
  } else {
    $error = 'Choose a decision before submitting.';
  }
}

$r = rcoms_call('GET', '/api/approvals');
$tasks = $r['ok'] ? ($r['json']['tasks'] ?? []) : [];
$count = count($tasks);

$list = '';
foreach ($tasks as $task) {
  $href = rcoms_notification_href($task['link'] ?? '');
  $module = ucfirst(str_replace('_', ' ', (string) ($task['module'] ?? 'workflow')));
  $list .= '<div class="card card-pad" style="margin-bottom:12px;">
      <div class="row" style="justify-content:space-between;align-items:flex-start;">
        <div style="min-width:0;">
          <p class="eyebrow">' . htmlspecialchars($module) . ' · ' . htmlspecialchars($task['stage_label'] ?: 'Approval') . '</p>
          <a class="table-link" style="font-size:15px;display:block;margin-top:5px;" href="' . $href . '">' . htmlspecialchars($task['title'] ?: 'Untitled request') . '</a>
          <div class="detail-meta" style="margin-top:5px;">
            <span>' . rcoms_icon('clock', 12) . ' ' . rcoms_fmt_datetime($task['created_at'] ?? '') . '</span>
            <span>' . rcoms_icon('approvals', 12) . ' Action #' . (int) $task['action_id'] . '</span>
          </div>
        </div>
        <span class="status-pill status-pending">Pending</span>
      </div>
      <form method="post" action="' . rcoms_url('/approvals') . '" class="row" style="margin-top:14px;gap:8px;flex-wrap:wrap;">
        <input type="hidden" name="action_id" value="' . (int) $task['action_id'] . '">
        <input type="text" name="comment" placeholder="Comment (required when returning)" style="flex:1;min-width:220px;border:1px solid var(--line-2);border-radius:8px;padding:8px 11px;font-size:11px;background:#fbfcfe;">
        <button class="btn btn-primary" name="op" value="approve">' . rcoms_icon('check', 14) . ' Approve</button>
        <button class="btn" name="op" value="return">Return</button>
        <button class="btn btn-danger" name="op" value="reject">Reject</button>
      </form>
    </div>';
}

$content = rcoms_page_head(
  'Workflow · Inbox',
  'Approvals',
  'Requests assigned to you. Routing is data-driven and decisions are recorded in the audit trail.',
  '<span class="page-count"><strong>' . $count . '</strong> pending</span>'
) . '
' . ($error ? rcoms_error_note($error) : '') . '
' . ($list ?: rcoms_empty_state('check-circle', 'You’re all caught up', 'No approval tasks are waiting on you right now.', '<a class="btn btn-sm btn-soft" href="' . rcoms_url('/memos') . '">Browse memos</a>')) . '
<p class="page-footer">Delegated approvals appear here for the active delegation period.</p>';

rcoms_layout('Approvals', $content, $user);
