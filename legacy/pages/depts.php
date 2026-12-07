<?php
require_once __DIR__ . '/../inc/common.php';
$user = rcoms_user();
$h = function ($v) { return htmlspecialchars((string) ($v ?? '')); };

$r = rcoms_call('GET', '/api/departments/' . (int) ($user['department_id'] ?? 0) . '/team');
$users = $r['ok'] ? ($r['json'] ?? []) : [];
$teamRows = [];
foreach ($users as $u) {
  $teamRows[] = [
    $h($u['employee_no'] ?? ''),
    $h($u['name'] ?? ''),
    $h($u['job_title'] ?? ''),
    $h($u['manager_name'] ?? '—'),
    rcoms_status_pill($u['employment_status'] ?? 'active'),
  ];
}
$r2 = rcoms_call('GET', '/api/dashboard');
$dash = $r2['ok'] ? ($r2['json'] ?? []) : [];

$content = rcoms_page_head(
  'Operations · Department',
  $h($user['department_name'] ?? $user['department'] ?? 'Department'),
  'Department workspace: your team and your approvals.'
) . '<div class="stat-cards cols-2">
  <div class="stat-card"><div class="stat-top"><span class="stat-ico tone-blue">' . rcoms_icon('approvals', 16) . '</span></div><strong>' . (int) ($dash['tasks']['my_tasks'] ?? 0) . '</strong><span>My approvals</span></div>
  <div class="stat-card"><div class="stat-top"><span class="stat-ico tone-green">' . rcoms_icon('staff', 16) . '</span></div><strong>' . count($teamRows) . '</strong><span>Team members</span></div>
</div>
<h2 class="section-head"><div><h2>Team</h2><p>' . $h($user['department_name'] ?? '') . '</p></div></h2>' . rcoms_table(['Employee no', 'Name', 'Title', 'Manager', 'Status'], $teamRows, 'No users in this department.');

rcoms_layout("Department — " . $h($user['department_name'] ?? $user['department'] ?? ''), $content, $user);
