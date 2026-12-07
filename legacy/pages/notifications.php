<?php
require_once __DIR__ . '/../inc/common.php';

$user = rcoms_user();
$h = function ($v) { return htmlspecialchars((string) ($v ?? '')); };
$error = '';
$marked = 0;

$action = $_GET['a'] ?? '';
if ($action === 'read-all' && has_perm($user, 'notifications', 'manage')) {
  $r = rcoms_call('POST', '/api/notifications/read-all');
  if ($r['ok']) { rcoms_flash_set('success', 'All notifications marked read.'); rcoms_redirect('/notifications'); exit; }
  $error = rcoms_error_note($r['error'] ?? 'Failed to mark read.');
}

$ids = $_POST['ids'] ?? [];
if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['id'])) {
  $ids = [$_POST['id']];
}
if ($_SERVER['REQUEST_METHOD'] === 'POST' && !empty($ids)) {
  $r = rcoms_call('POST', '/api/notifications/read', ['ids' => array_map('intval', $ids)]);
  if ($r['ok']) { rcoms_flash_set('success', 'Marked as read.'); rcoms_redirect('/notifications'); exit; }
  $error = rcoms_error_note($r['error'] ?? 'Failed to mark read.');
}

$r = rcoms_call('GET', '/api/notifications?limit=100');
$notifications = $r['ok'] ? ($r['json'] ?? []) : [];

$r2 = rcoms_call('GET', '/api/notifications/unread-count');
$unreadCount = $r2['ok'] ? (int) ($r2['json']['unread'] ?? 0) : 0;

$typeIcons = [
  'memo_drafted' => 'memo', 'memo_submitted' => 'memo', 'memo_approved' => 'memo', 'memo_returned' => 'arrow-up-right', 'memo_rejected' => 'memo',
  'pettycash_approved' => 'finance', 'pettycash_returned' => 'arrow-up-right', 'pettycash_rejected' => 'finance',
  'stores_approved' => 'inventory', 'stores_rejected' => 'inventory', 'stores_issued' => 'inventory', 'stores_shortage' => 'inventory',
  'leave_approved' => 'leave', 'leave_rejected' => 'leave', 'leave_returned' => 'arrow-up-right', 'leave_submitted' => 'leave',
  'helpdesk_assigned' => 'helpdesk', 'helpdesk_status_change' => 'helpdesk',
  'correspondence_registered' => 'correspondence', 'correspondence_acknowledged' => 'correspondence', 'correspondence_dispatched' => 'correspondence',
  'procurement_ordered' => 'procurement', 'procurement_delivered' => 'procurement', 'procurement_notified' => 'procurement',
  'staffhub_comment' => 'staff', 'staffhub_post' => 'sparkle', 'staffhub_official' => 'sparkle',
  'leave_submitted' => 'leave', 'leave_requested' => 'leave',
  'helpdesk_assigned' => 'helpdesk',
];

$list = '';
foreach ($notifications as $n) {
  $type = $n['type'] ?? '';
  $href = rcoms_notification_href($n['link'] ?? '');
  $readClass = ($n['read_at'] ?? null) ? 'read' : '';
  $dot = ($n['read_at'] ?? null) ? '' : '<span class="dot"></span>';
  $unreadClass = ($n['read_at'] ?? null) ? '' : ' unread';
  $list .= '<a class="notif-item' . $unreadClass . $readClass . '" href="' . $href . '">
      <span class="notif-ico">' . rcoms_icon($typeIcons[$type] ?? 'dot', 16) . '</span>
      <span class="notif-body">
        <span class="notif-title">' . $h($n['title'] ?? '') . '</span>
        <span class="notif-sub">' . rcoms_time_ago($n['created_at'] ?? '') . ($n['body'] ? ' · ' . $h($n['body']) : '') . '</span>
      </span>
      ' . ($n['id'] && !$n['read_at'] ? '<form method="post" class="notif-read"><input type="hidden" name="id" value="' . (int) $n['id'] . '"><button type="submit" class="notif-read-btn" title="Mark read"></button></form>' : '') . '
    </a>';
}
if (!$notifications) {
  $list = rcoms_empty_state('message', 'No notifications yet', 'Notifications arrive as memos move through approval, requests get updates and messages come in.', '<a class="btn btn-sm btn-soft" href="' . rcoms_url('/memos') . '">Open memos</a>');
}

$content = rcoms_page_head(
  'Workspace · Notifications',
  'Notifications',
  'Updates from memos, finance, stores, procurement, helpdesk and leave — routed to the records they belong to.',
  '<form method="post" action="' . rcoms_url('/notifications') . '"><button class="btn btn-sm">Mark all read</button></form>'
) . '
' . $error . '
' . $list . '
<div class="page-footer">' . count($notifications) . ' total · ' . $unreadCount . ' unread</div>';

rcoms_layout('Notifications', $content, $user);
