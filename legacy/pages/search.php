<?php
require_once __DIR__ . '/../inc/common.php';

$user = rcoms_user();
$h = function ($v) { return htmlspecialchars((string) ($v ?? '')); };

$error = '';
$icon = rcoms_icon('search', 17);
$q = trim((string) ($_GET['q'] ?? ''));
$results = [];
$counts = [];

if ($q) {
  $r = rcoms_call('GET', '/api/search?q=' . urlencode($q));
  if ($r['ok']) {
    $results = $r['json']['results'] ?? [];
    $counts = $r['json']['counts'] ?? [];
  }
  $error = $r['error'] ?? '';
}

$typeMeta = [
  'memo' => ['Memo', '/memos', 'memo'],
  'petty_cash' => ['Petty cash', '/petty-cash', 'finance'],
  'stores' => ['Stores', '/stores', 'inventory'],
  'helpdesk' => ['Helpdesk', '/helpdesk', 'helpdesk'],
  'leave' => ['Leave', '/leave', 'leave'],
  'correspondence' => ['Correspondence', '/correspondence', 'correspondence'],
  'document' => ['Document', '/documents', 'documents'],
  'staffhub' => ['Staff Hub', '/staff-hub', 'staff'],
  'procurement' => ['Procurement', '/procurement', 'procurement'],
  'user' => ['People', '/staff-hub', 'staff'],
];

$rows = [];
foreach ($results as $res) {
  $type = str_replace('-', '_', $res['type'] ?? '');
  if ($type === 'document') $type = 'document';
  $meta = $typeMeta[$type] ?? [ucfirst($type), '/search', 'dot'];
  $href = $meta[1] . ($res['id'] ?? 0 ? '?id=' . (int) $res['id'] : '');
  $label = $meta[0];
  if ($res['title'] ?? '') {
    $label .= ' · ' . $h($res['title']);
  }
  $when = $res['created_at'] ? rcoms_fmt_datetime($res['created_at']) : '';
  $rows[] = ['<a class="table-link" href="' . rcoms_url($href) . '">' . $label . '</a><span class="sub">' . $h($when) . '</span>', rcoms_icon($meta[2], 15)];
}

$countsHtml = '';
foreach ($counts as $t => $c) {
  $countsHtml .= '<span class="pill-count">' . $h($t) . ': ' . $h($c) . '</span>';
}

$content = rcoms_page_head(
  'Workspace · Search',
  'Search',
  'Search your workspace — memos, approvals, finance, stores, procurement, helpdesk, leave, correspondence and documents.'
) . '
<form method="get" action="' . rcoms_url('/search') . '" class="search-box" style="width:760px;">
  ' . $icon . '
  <input type="text" name="q" value="' . $h($q) . '" placeholder="Search the workspace…" autofocus style="width:100%;">
  <span class="search-kbd">Enter</span>
</form>
' . ($error ? rcoms_error_note($error) : '') . '
' . ($q ? ($rows ? rcoms_table(['Result', 'When'], $rows, 'Nothing found.') : rcoms_empty_state('search', 'Nothing found', 'Try different keywords, or a narrower term like a reference number or document name.', '<a class="btn btn-sm btn-soft" href="' . rcoms_url('/search') . '">Search everything</a>')) : rcoms_empty_state('search', 'Search the workspace', 'Enter a keyword to find records across every module you can see.'));

rcoms_layout('Search', $content, $user);
