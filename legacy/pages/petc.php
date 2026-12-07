<?php
require_once __DIR__ . '/../inc/common.php';

$user = rcoms_user();
$h = function ($v) { return htmlspecialchars((string) ($v ?? '')); };
$role = in_array('Finance', $user['roles'] ?? [], true) ? 'finance' : (in_array('HOD', $user['roles'] ?? [], true) ? 'hod' : 'employee');

$error = '';
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
  $lines = [];
  foreach (($_POST['lines'] ?? []) as $l) {
    $desc = trim($l['description'] ?? '');
    if ($desc === '') continue;
    $lines[] = [
      'description' => $desc,
      'quantity' => isset($l['quantity']) && $l['quantity'] !== '' ? (float) $l['quantity'] : 1,
      'unit_price' => isset($l['unit_price']) && $l['unit_price'] !== '' ? (float) $l['unit_price'] : 0.0,
    ];
  }
  $r = rcoms_call('POST', '/api/petty-cash', [
    'department_id' => (int) $user['department_id'],
    'title' => trim($_POST['title'] ?? ''),
    'purpose' => (string) ($_POST['purpose'] ?? ''),
    'details' => (string) ($_POST['details'] ?? ''),
    'required_by' => isset($_POST['required_by']) && $_POST['required_by'] !== '' ? $_POST['required_by'] : null,
    'line_items' => $lines,
  ]);
  if ($r['ok']) {
    $submit = rcoms_call('POST', '/api/petty-cash/' . (int) $r['json']['id'] . '/submit');
    if ($submit['ok']) { rcoms_redirect('/petty-cash'); exit; }
    $error = $submit['error'] ?? 'Failed to submit';
  } else {
    $error = $r['error'] ?? 'Failed to create';
  }
}

$r = rcoms_call('GET', '/api/petty-cash?role=' . $role);
$items = $r['ok'] ? ($r['json'] ?? []) : [];

$rows = [];
foreach ($items as $m) {
  $rows[] = [
    '<a class="table-link" href="' . rcoms_url('/petty-cash?id=' . (int) $m['id']) . '">' . $h($m['reference_no']) . '</a>',
    $h($m['title']) . ($m['purpose'] ? '<span class="sub">' . $h($m['purpose']) . '</span>' : ''),
    $h($m['requester_name'] ?: '—'),
    '<span class="amount">' . ($m['total_amount'] !== null ? rcoms_money((float) $m['total_amount'] * 100) : '—') . '</span>',
    rcoms_status_pill($m['status'] ?? 'draft'),
    $m['submitted_at'] ? rcoms_fmt_datetime($m['submitted_at']) : '—',
  ];
}

$form = '';
if ($role === 'employee') {
  $lineRows = '';
  for ($i = 0; $i < 3; $i++) {
    $lineRows .= '<tr>
      <td><input name="lines[' . $i . '][description]" placeholder="Description"></td>
      <td><input name="lines[' . $i . '][quantity]" value="1" style="width:70px;"></td>
      <td><input name="lines[' . $i . '][unit_price]" value="0.00" style="width:110px;"></td>
    </tr>';
  }
  $form = '<details class="card card-pad" style="margin-bottom:18px;max-width:860px;">
    <summary style="cursor:pointer;font-size:12.5px;font-weight:750;display:flex;align-items:center;gap:8px;">' . rcoms_icon('finance', 16) . ' Raise a petty cash request</summary>
    <form method="post" class="form-grid" style="margin-top:16px;">
      <div class="field"><label>Title</label><input type="text" name="title" required placeholder="e.g. Field transport reimbursement"></div>
      <div class="field"><label>Purpose</label><textarea name="purpose" rows="2" placeholder="Why the amount is needed."></textarea></div>
      <div class="field"><label>Details</label><textarea name="details" rows="2"></textarea></div>
      <div class="field"><label>Required by</label><input type="date" name="required_by"></div>
      <div class="field"><label>Line items</label>
        <table class="data-table"><thead><tr><th>Description</th><th style="width:80px;">Qty</th><th style="width:110px;">Unit price</th></tr></thead>
        <tbody>' . $lineRows . '</tbody></table>
      </div>
      <div class="full form-actions"><button class="btn btn-primary">Create &amp; submit ' . rcoms_icon('arrow-right', 15) . '</button></div>
    </form></details>';
}

$disburse = '';
if (isset($_GET['id']) && $role === 'finance' && $_SERVER['REQUEST_METHOD'] === 'POST') {
  $rd = rcoms_call('POST', '/api/petty-cash/' . (int) $_POST['id'] . '/disburse');
  if ($rd['ok']) { rcoms_redirect('/petty-cash'); exit; }
  $disburse = rcoms_error_note($rd['error'] ?? 'Disbursement failed');
} else {
  foreach ($items as $it) {
    if ((int) $it['id'] === (int) ($_GET['id'] ?? 0) && $it['status'] === 'approved' && $role === 'finance') {
      $disburse = '<form method="post" class="actions" style="margin-top:12px;">
        <input type="hidden" name="id" value="' . (int) $it['id'] . '">
        <button class="btn btn-primary">Record disbursement</button></form>';
    }
  }
}

$content = rcoms_page_head(
  'Finance · Petty cash',
  'Petty cash',
  'Requests submitted by staff, routed through approval. Balances are configurable per policy.'
) . '
' . ($role === 'hod' ? '<div class="section-head"><div><h2>Team queue</h2><p>Petty cash requests for your department.</p></div></div>' : '') .
($role === 'finance' ? '<div class="section-head"><div><h2>Finance queue</h2><p>Approved requests ready for disbursement.</p></div></div>' : '') .
($role === 'employee' ? '<div class="section-head"><div><h2>My requests</h2><p>Your submitted and draft prefrontal requests.</p></div></div>' : '') .
($error ? rcoms_error_note($error) : '') .
$form .
rcoms_table(['Reference', 'Title', 'Requester', 'Total', 'Status', 'Submitted'], $rows, 'No requests.') . '
' . ($disburse ?: '') . '
<p class="page-footer">Payment recorder role is configurable per policy.</p>';

rcoms_layout('Petty Cash', $content, $user);
