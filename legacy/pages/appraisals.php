<?php
require_once __DIR__ . '/../inc/common.php';

$user = rcoms_user();
$h = function ($v) { return htmlspecialchars((string) ($v ?? '')); };
$canViewOthers = has_perm($user, 'appraisal', 'view_others');
$error = '';

/* ------------------------------ Open cycle */
$openForm = '';
if (has_perm($user, 'appraisal', 'open_cycle')) {
  $openForm = '<details class="card card-pad" style="margin-bottom:18px;max-width:860px;">
    <summary style="cursor:pointer;font-size:12.5px;font-weight:750;display:flex;align-items:center;gap:8px;">' . rcoms_icon('sparkle', 16) . ' Open appraisal cycle</summary>
    <form method="post" class="form-grid" style="margin-top:16px;">
      <div class="field"><label>Name</label><input name="name" required placeholder="H1 FY 2027 — Mining"></div>
      <div class="field"><label>Department</label><input name="department_id" type="text" value="' . $h($user['department_id'] ?? '') . '" disabled placeholder="' . $h($user['department_name'] ?? '') . '"></div>
      <div class="field"><label>Opens at</label><input name="opens_at" type="datetime-local" required></div>
      <div class="field"><label>Closes at</label><input name="closes_at" type="datetime-local" required></div>
      <div class="full form-actions"><button class="btn btn-primary">Open cycle</button></div>
    </form></details>';
  if (isset($_POST['name']) && has_perm($user, 'appraisal', 'open_cycle')) {
    $c = rcoms_call('POST', '/api/appraisals/cycles', [
      'name' => $_POST['name'], 'department_id' => $user['department_id'],
      'opens_at' => $_POST['opens_at'], 'closes_at' => $_POST['closes_at'],
    ]);
    if ($c['ok']) { rcoms_flash_set('success', 'Cycle opened: ' . $h($c['json']['name'] ?? '')); rcoms_redirect('/appraisals?id=' . (int) $c['json']['id']); exit; }
    $error = rcoms_error_note($c['error'] ?? 'Open cycle failed');
  }
}

$id = (int) ($_GET['id'] ?? 0);

/* ------------------------------ Close cycle */
if (isset($_POST['close_cycle']) && $id) {
  $cc = rcoms_call('POST', "/api/appraisals/cycles/$id/close");
  if ($cc['ok']) { rcoms_flash_set('success', 'Cycle closed.'); rcoms_redirect('/appraisals?id=' . $id); exit; }
  $error = rcoms_error_note($cc['error'] ?? 'Close failed');
}

function appraisals_mine($user, $cycleId)
{
  $out = [];
  foreach (['self', 'manager'] as $type) {
    $a = rcoms_call('GET', "/api/appraisals/cycles/$cycleId/assessments/" . (int) $user['id'] . "/$type");
    if ($a['ok']) $out[$type] = $a['json'];
  }
  return $out;
}

if ($id) {
  $d = rcoms_call('GET', "/api/appraisals/cycles/$id");
  if (!$d['ok']) { http_response_code(404); require __DIR__ . '/404.php'; exit; }
  $cycle = $d['json'];
  $emp = rcoms_call('GET', "/api/appraisals/cycles/$id/employees");
  $employees = $emp['ok'] ? ($emp['json'] ?? []) : [];

  if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['submit_assessment']) && in_array($_POST['submit_assessment'], ['self', 'manager'], true)) {
    $type = $_POST['submit_assessment'];
    $vals = [];
    foreach (($_POST['kpis'] ?? []) as $v) {
      $label = trim((string) ($v['label'] ?? ''));
      if ($label !== '') $vals[$label] = trim((string) ($v['value'] ?? ''));
    }
    $s = rcoms_call('POST', "/api/appraisals/cycles/$id/assessments", [
      'employee_id' => (int) $user['id'],
      'assessment_type' => $type,
      'assessments' => $vals,
      'comments' => trim((string) ($_POST['comments'] ?? '')),
    ]);
    if ($s['ok']) { rcoms_flash_set('success', ucfirst($type) . ' assessment submitted.'); rcoms_redirect('/appraisals?id=' . $id); exit; }
    $error = rcoms_error_note($s['error'] ?? 'Submit failed');
  }

  $isOpen = in_array($cycle['status'], ['open', 'calibrating'], true);
  $my = appraisals_mine($user, $id);
  $hasSelf = isset($my['self']);
  $hasManager = isset($my['manager']);

  $myForms = '';
  if ($isOpen) {
    $tableRows = str_repeat('<tr><td><input name="kpis[][label]" style="width:100%;" placeholder="KPI or competency"></td><td><input name="kpis[][value]" style="width:110px;"></td></tr>', 3);
    $selfForm = !$hasSelf ? '<details class="card card-pad" style="margin-bottom:12px;"><summary style="cursor:pointer;font-size:12px;font-weight:650;">Submit self assessment</summary>
        <form method="post" class="form-grid" style="margin-top:14px;">
          <input type="hidden" name="submit_assessment" value="self">
          <div class="field"><label>Overall rating</label><input name="rating" required placeholder="e.g. Meets expectations"></div>
          <div class="field"><label>Comments</label><textarea name="comments" rows="2" placeholder="Impact, behaviours, gaps."></textarea></div>
          <div class="field"><label>Optional KPIs / competencies</label>
            <table class="data-table"><thead><tr><th>Item</th><th style="width:110px;">Rating</th></tr></thead>
              <tbody>' . $tableRows . '</tbody></table>
          </div>
          <div class="full form-actions"><button class="btn btn-primary">Submit self assessment</button></div>
        </form></details>' : '';
    $managerForm = ($user['manager_id'] && !$hasManager) ? '<details class="card card-pad" style="margin-bottom:12px;"><summary style="cursor:pointer;font-size:12px;font-weight:650;">Submit manager assessment</summary>
        <form method="post" class="form-grid" style="margin-top:14px;">
          <input type="hidden" name="submit_assessment" value="manager">
          <div class="field"><label>Overall rating</label><input name="rating" required placeholder="e.g. Meets expectations"></div>
          <div class="field"><label>Comments</label><textarea name="comments" rows="2"></textarea></div>
          <div class="field"><label>Optional KPIs / competencies</label>
            <table class="data-table"><thead><tr><th>Item</th><th style="width:110px;">Rating</th></tr></thead>
              <tbody>' . $tableRows . '</tbody></table>
          </div>
          <div class="full form-actions"><button class="btn btn-primary">Submit manager assessment</button></div>
        </form></details>' : '';
    $myForms = $selfForm . $managerForm;
  }

  $closeForm = $canViewOthers && $isOpen ? '<form method="post" class="actions" style="margin-top:12px;"><button class="btn btn-danger" name="close_cycle" value="1">Close cycle</button></form>' : '';

  $empRows = [];
  foreach ($employees as $e) {
    $empRows[] = [
      $h($e['name'] ?? ''),
      $h($e['manager_name'] ?? ''),
      $h($e['department_name'] ?? ''),
    ];
  }

  $content = rcoms_page_head(
    'HR · Appraisals',
    $h($cycle['name'] ?? 'Cycle'),
    'Status: ' . rcoms_status_pill($cycle['status'] ?? 'open') . ' · opens ' . rcoms_fmt_datetime($cycle['opens_at'] ?? '') . ' · closes ' . rcoms_fmt_datetime($cycle['closes_at'] ?? '')
  ) . $error . '
    <div class="stack">' . $myForms . $closeForm . '</div>
    <div class="section-head"><div><h2>Employees in cycle</h2><p>' . count($employees) . ' employees.</p></div></div>' .
    rcoms_table(['Employee', 'Manager', 'Department'], $empRows, 'No employees listed for this cycle.');

  rcoms_layout('Appraisals — ' . $h($cycle['name'] ?? ''), $content, $user);
  exit;
}

/* -------------------------------------------------------------- Cycle list */
$r = rcoms_call('GET', '/api/appraisals/cycles');
$cycles = $r['ok'] ? ($r['json'] ?? []) : [];
$rows = [];
foreach ($cycles as $c) {
  $rows[] = [
    '<a class="table-link" href="' . rcoms_url('/appraisals?id=' . (int) $c['id']) . '">' . $h($c['name'] ?? '') . '</a>',
    rcoms_status_pill($c['status'] ?? 'open'),
    '<span class="nowrap">' . rcoms_fmt_datetime($c['opens_at'] ?? '') . '</span>',
    '<span class="nowrap">' . rcoms_fmt_datetime($c['closes_at'] ?? '') . '</span>',
  ];
}

$content = rcoms_page_head(
  'HR · Appraisals',
  'Performance appraisals',
  'Performance appraisal cycles. HR opens a cycle; employees submit self and manager ratings; reconciliation happens before closure. Rating scales and KPIs are configured per policy.'
) . '
' . ($error ? rcoms_error_note($error) : '') . '
' . $openForm . '
' . rcoms_table(['Cycle', 'Status', 'Opens', 'Closes'], $rows, 'No appraisal cycles.');

rcoms_layout('Appraisals', $content, $user);
