<?php
require_once __DIR__ . '/../inc/common.php';
$user = rcoms_user();
$h = function ($v) { return htmlspecialchars((string) ($v ?? '')); };

$r = rcoms_call('GET', '/api/users');
$users = $r['ok'] ? ($r['json'] ?? []) : [];
$urows = [];
foreach ($users as $u) {
  $urows[] = [$h($u['employee_no'] ?? ''), $h($u['name'] ?? ''), $h($u['work_email'] ?? ''), $h($u['department_name'] ?? ''), $h($u['manager_name'] ?? '—'), rcoms_status_pill($u['employment_status'] ?? 'active')];
}

$r = rcoms_call('GET', '/api/departments');
$depts = $r['ok'] ? ($r['json'] ?? []) : [];
$drows = [];
foreach ($depts as $d) {
  $drows[] = [$h($d['code'] ?? ''), $h($d['name'] ?? ''), $h($d['head_name'] ?? '-'), rcoms_status_pill($d['department_type'] ?? ''), (int) ($d['id'] ?? 0)];
}

$r = rcoms_call('GET', '/api/roles');
$roles = $r['ok'] ? ($r['json'] ?? []) : [];
$rrows = [];
foreach ($roles as $role) {
  $rrows[] = [$h($role['name'] ?? ''), $h($role['category'] ?? ''), (string) count($role['permissions'] ?? [])];
}

$content = rcoms_page_head('Admin', 'Administration console', 'Users, departments and role administration.')
  . '<h2 class="section-head"><div><h2>Users</h2><p>' . count($users) . ' employees.</p></div></h2>' . rcoms_table(['Employee no', 'Name', 'Email', 'Department', 'Manager', 'Status'], $urows, 'No users.')
  . '<h2 class="section-head"><div><h2>Departments</h2><p>' . count($depts) . ' departments.</p></div></h2>' . rcoms_table(['Code', 'Name', 'Head', 'Type', 'ID'], $drows, 'No departments.')
  . '<h2 class="section-head"><div><h2>Roles</h2><p>' . count($roles) . ' roles with permissions.</p></div></h2>' . rcoms_table(['Role', 'Category', 'Permissions'], $rrows, 'No roles.');

rcoms_layout('Admin', $content, $user);
