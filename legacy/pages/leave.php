<?php
require_once __DIR__ . '/../inc/common.php';

$user = rcoms_user();
$h = function ($v) { return htmlspecialchars((string) ($v ?? '')); };
$role = in_array('HOD', $user['roles'] ?? [], true) ? 'manager' : 'employee';

$error = '';
$form = '';
$id = 0;

$b = rcoms_call('GET', '/api/leave/balances');
$balance = $b['ok'] ? ($b['json'] ?? []) : [];
$balanceNote = '';
if ($balance['available'] ?? false) {
  $balanceNote = '<div class="section-head"><div><h2>Balance: <strong>' . $h($balance['balance_days'] ?? 0) . ' days</strong> used</h2><p>Leave policy values are configurable per policy.</p></div></div>';
} else {
  $balanceNote = rcoms_empty_state('calendar-check', 'Leave balances not configured', $h($balance['note'] ?? 'Leave balances are configurable once the HR leave policy is supplied.'), '<a class="btn btn-sm btn-soft" href="' . rcoms_url('/') . '">Workspace</a>');
}

if (isset($_POST['leave_type']) && $_SERVER['REQUEST_METHOD'] === 'POST' && !isset($_GET['id'])) {
  $l = rcoms_call('POST', '/api/leave/requests', [
    'leave_type' => $_POST['leave_type'] ?? '',
    'start_date' => $_POST['start_date'] ?? '',
    'end_date' => $_POST['end_date'] ?? '',
    'reason' => $_POST['reason'] ?? '',
  ]);
  if ($l['ok']) { rcoms_flash_set('success', 'Leave request submitted for approval.'); rcoms_redirect('/leave'); exit; }
  $error = rcoms_error_note($l['error'] ?? 'Failed to apply');
}

if ($role === 'employee') {
  $form = '<details class="card card-pad" style="margin-bottom:18px;max-width:860px;">
    <summary style="cursor:pointer;font-size:12.5px;font-weight:750;display:flex;align-items:center;gap:8px;">' . rcoms_icon('leave', 16) . ' Apply for leave</summary>
    <form method="post" class="form-grid" style="margin-top:16px;">
      <div class="field"><label>Leave type</label><input name="leave_type" placeholder="Annual Leave" required></div>
      <div class="field"><label>Start date</label><input name="start_date" type="date"></div>
      <div class="field"><label>End date</label><input name="end_date" type="date"></div>
      <div class="field"><label>Reason</label><textarea name="reason" rows="2" placeholder="Why you need the leave."></textarea></div>
      <div class="full form-actions"><button class="btn btn-primary">Apply for leave ' . rcoms_icon('arrow-right', 14) . '</button></div>
    </form></details>';
}

/* Detail */
$id = (int) ($_GET['id'] ?? 0);
$detail = '';
if ($id) {
  if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $op = $_POST['decision'] ?? '';
    if (in_array($op, ['approve', 'reject'], true)) {
      $a = rcoms_call('POST', "/api/leave/requests/$id/actions", ['decision' => $op, 'comment' => (string) ($_POST['comment'] ?? '')]);
      if ($a['ok']) { rcoms_flash_set('success', 'Leave decision recorded.'); rcoms_redirect('/leave?id=' . $id); exit; }
      $error = rcoms_error_note($a['error'] ?? 'Action failed');
    }
  }
  $d = rcoms_call('GET', "/api/leave/requests/$id");
  if ($d['ok']) {
    $l = $d['json'];
    $instance = $l['instance'] ?? null;
    $pending = false;
    if ($instance) {
      foreach (($instance['actions'] ?? []) as $a) {
        if (($a['status'] ?? '') === 'pending' && (int) ($a['assigned_to_user_id'] ?? 0) === (int) $user['id']) { $pending = true; break; }
      }
    }
    $detail = rcoms_page_head(
      'HR · Leave',
      $h($l['reference_no'] ?? ''),
      $h(rcoms_humanize($l['leave_type'] ?? '')) . ' · ' . rcoms_fmt_date($l['start_date'] ?? '') . ' → ' . rcoms_fmt_date($l['end_date'] ?? '')
    ) . ($error ? rcoms_error_note($error) : '') . '
    <div class="detail-grid">
      <div class="stack">
        <div class="card card-pad">
          <dl class="kv">
            <dt>Status</dt><dd>' . rcoms_status_pill($l['status'] ?? '') . '</dd>
            <dt>Requester</dt><dd>' . $h($l['requester_name'] ?? '') . '</dd>
            <dt>Reason</dt><dd><span class="pre">' . $h($l['reason'] ?? '') . '</span></dd>
          </dl>
        </div>
        ' . ($pending ? '<div class="card card-pad">
          <div class="card-title">' . rcoms_icon('approvals', 16) . ' Your decision</div>
          <form method="post" action="' . rcoms_url('/leave?id=' . $id) . '">
            <div class="field"><label>Comment</label><input type="text" name="comment" placeholder="Optional note for the employee."></div>
            <div class="actions form-actions"><button class="btn btn-primary" name="decision" value="approve">' . rcoms_icon('check', 15) . ' Approve</button><button class="btn btn-danger" name="decision" value="reject">Reject</button></div>
          </form>
        </div>' : '') . '
      </div>
      <div class="stack"><a class="btn btn-sm" style="align-self:flex-start;margin-bottom:10px;" href="' . rcoms_url('/leave') . '">' . rcoms_icon('chevron-left', 14) . ' Back</a></div>
    </div>';
    rcoms_layout('Leave — ' . $h($l['reference_no'] ?? ''), $detail, $user);
    exit;
  }
}

$r = rcoms_call('GET', "/api/leave/requests?role=$role");
$rows = [];
foreach (($r['json'] ?? []) as $l) {
  $rows[] = [
    '<a class="table-link" href="' . rcoms_url('/leave?id=' . (int) $l['id']) . '">' . $h($l['reference_no']) . '</a>',
    $h(rcoms_humanize($l['leave_type'] ?? '')),
    rcoms_status_pill($l['status'] ?? ''),
    $h($l['requester_name'] ?? '—'),
    '<span class="nowrap">' . rcoms_fmt_date($l['start_date'] ?? '') . ' → ' . rcoms_fmt_date($l['end_date'] ?? '') . '</span>',
  ];
}

$content = rcoms_page_head(
  'HR · Leave',
  'Leave',
  'E-leave applications and approvals. Balances are configurable per policy.'
) . '
' . $balanceNote . '
' . ($error ? rcoms_error_note($error) : '') . '
' . $form .
rcoms_table(['Reference', 'Type', 'Status', 'Requester', 'Dates'], $rows, 'No leave requests.') . '
<p class="page-footer">Leave policy (types, entitlements, approver chains) is not yet configured — segments connect live data only.</p>';

rcoms_layout('Leave', $content, $user);
