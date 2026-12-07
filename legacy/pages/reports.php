<?php
require_once __DIR__ . '/../inc/common.php';

$user = rcoms_user();
$h = function ($v) { return htmlspecialchars((string) ($v ?? '')); };

$r = rcoms_call('GET', '/api/management/reports');
$reports = $r['ok'] ? ($r['json'] ?? []) : [];
$corr = $reports['correspondence'] ?? [];

$pendingByDept = array_map(fn($d) => [$h($d['department'] ?? ''), (string) ($d['c'] ?? 0)], $reports['pending_by_department'] ?? []);
$memoVolumes = array_slice(array_map(fn($v) => [$h($v['department'] ?? '') . ' · ' . $h($v['status'] ?? ''), (string) ($v['c'] ?? 0)], $reports['memo_volumes'] ?? []), 0, 10);
$memoVolumesByStatus = [];
foreach (($reports['memo_volumes'] ?? []) as $v) {
  $memoVolumesByStatus[strtolower($v['status'] ?? '')] = (int) ($memoVolumesByStatus[strtolower($v['status'] ?? '')] ?? 0) + (int) ($v['c'] ?? 0);
}

$content = rcoms_page_head(
  'Reports',
  'Management reports',
  'Organization overview — aggregates from authorized data only. Deeper segments and exports come from the management module as they are configured.'
) . '
<div class="stat-cards cols-5">
  <div class="stat-card"><div class="stat-top"><span class="stat-ico tone-blue">' . rcoms_icon('memo', 16) . '</span></div><strong>' . (int) ($reports['pending_approvals'] ?? 0) . '</strong><span>Pending approvals</span></div>
  <div class="stat-card"><div class="stat-top"><span class="stat-ico tone-violet">' . rcoms_icon('alert', 16) . '</span></div><strong>' . (int) ($reports['helpdesk_backlog'] ?? 0) . '</strong><span>Helpdesk backlog</span></div>
  <div class="stat-card"><div class="stat-top"><span class="stat-ico tone-red">' . rcoms_icon('inventory', 16) . '</span></div><strong>' . (int) ($reports['stores_fulfilment']['shortages'] ?? 0) . '</strong><span>Stores shortages</span></div>
  <div class="stat-card"><div class="stat-top"><span class="stat-ico tone-green">' . rcoms_icon('memo', 16) . '</span></div><strong>' . rcoms_num($reports['turnaround']['average_hours_open'] ?? 0, 1) . '</strong><span>Avg hours open (memos)</span></div>
  <div class="stat-card"><div class="stat-top"><span class="stat-ico tone-amber">' . rcoms_icon('correspondence', 16) . '</span></div><strong>' . (int) ($corr['incoming_registered'] ?? 0) . '</strong><span>Incoming registered</span></div>
</div>
' . '<h2 class="section-head"><div><h2>Pending approvals by department</h2></div></h2>' . rcoms_table(['Department', 'Pending'], $pendingByDept, 'None.') .
'<h2 class="section-head"><div><h2>Correspondence ageing (incoming)</h2></div></h2>' .
rcoms_table(['Registered', 'Assigned', 'Dispatched', 'Closed', 'Overdue >3d'], [[(string) ($corr['incoming_registered'] ?? 0), (string) ($corr['incoming_assigned'] ?? 0), (string) ($corr['incoming_dispatched'] ?? 0), (string) ($corr['incoming_closed'] ?? 0), (string) ($corr['overdue_3d'] ?? 0)]], 'N/A') .
'<h2 class="section-head"><div><h2>Helpdesk backlog &amp; membr volumes</h2></div></h2>' .
'<div class="grid-2">' .
'<div class="stack">' . rcoms_table(['Department · Status', 'Count'], $memoVolumes, 'No data.') . '</div>' .
'<div class="stack">' . rcoms_table(['Status', 'Memos'], array_map(fn($k) => [ucfirst($k), (string) ($memoVolumesByStatus[$k] ?? 0)], array_keys($memoVolumesByStatus)), 'No data.') . '</div>' .
'</div>' .
'<h2 class="section-head"><div><h2>Stores fulfilment</h2></div></h2>' .
rcoms_table(['Fulfilled', 'Active', 'Shortages'], [[(string) ($reports['stores_fulfilment']['fulfilled'] ?? 0), (string) ($reports['stores_fulfilment']['active'] ?? 0), (string) ($reports['stores_fulfilment']['shortages'] ?? 0)]], 'N/A') .
'<h2 class="section-head"><div><h2>Petty cash (recorded)</h2></div></h2>' .
rcoms_table(['Approved', 'Disbursed / closed'], [[(string) ($reports['petty_cash']['approved'] ?? 0), $h(rcoms_money(($reports['petty_cash']['disbursed_or_closed'] ?? 0) * 100))]], 'N/A');

rcoms_layout('Reports', $content, $user);
