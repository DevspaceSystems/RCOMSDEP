<?php
require_once __DIR__ . '/../inc/common.php';

$user = rcoms_user();
$h = function ($v) { return htmlspecialchars((string) ($v ?? '')); };
$error = '';
$id = 0;

/* Download endpoint */
if (rcoms_path() === '/documents/download' && isset($_GET['id']) && $user) {
  $d = rcoms_api_raw('/api/documents/' . (int) $_GET['id'] . '/download');
  if ($d['ok']) {
    header('Content-Type: ' . ($d['content_type'] ?? 'application/octet-stream'));
    header('Content-Disposition: attachment; filename="' . $h($d['filename'] ? basename($d['filename']) : 'document') . '"');
    echo (string) $d['body'];
    exit;
  }
  http_response_code(404);
  exit('Access denied or document not found');
}

/* Upload */
if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_FILES['file']) && $_FILES['file']['size'] > 0) {
  $r = rcoms_upload('/api/documents', [
    'title' => trim((string) ($_POST['title'] ?? '')),
    'classification' => (string) ($_POST['classification'] ?? 'internal'),
  ], 'file', $_FILES['file']);
  if ($r['ok']) { rcoms_flash_set('success', 'Document uploaded: ' . $h($r['json']['title'] ?? 'document')); rcoms_redirect('/documents'); exit; }
  $error = rcoms_error_note($r['error'] ?? 'Upload failed');
}

/* List */
$d = rcoms_call('GET', '/api/documents');
$items = $d['ok'] ? ($d['json']['items'] ?? []) : [];
$rows = [];
foreach ($items as $doc) {
  $rows[] = [
    '<a class="table-link" href="' . rcoms_url('/documents?id=' . (int) $doc['id']) . '">' . $h($doc['title'] ?? '') . '</a>',
    $h($doc['filename'] ?? ''),
    '<span class="muted">' . (int) (($doc['size_bytes'] ?? 0) / 1024) . ' KB</span>',
    rcoms_status_pill($doc['classification'] ?? 'internal'),
    'v' . (int) ($doc['version_number'] ?? 1),
    '<span class="nowrap">' . rcoms_fmt_datetime($doc['updated_at'] ?? $doc['created_at'] ?? '') . '</span>',
  ];
}

/* Detail */
$id = (int) ($_GET['id'] ?? 0);
$detail = '';
if ($id) {
  $d = rcoms_call('GET', "/api/documents/$id");
  if ($d['ok']) {
    $doc = $d['json'];
    $versions = rcoms_call('GET', "/api/documents/$id/versions");
    $vrows = [];
    foreach (($versions['json'] ?? []) as $v) {
      $vrows[] = [
        (string) ($v['version_number'] ?? 0),
        $h($v['created_by_name'] ?? '—'),
        rcoms_fmt_datetime($v['created_at'] ?? ''),
        '<a href="' . rcoms_url('/documents/download?id=' . $id) . '">' . $h($v['filename'] ?? '') . '</a>',
      ];
    }
    $detail = rcoms_page_head(
      'Org · Documents',
      $h($doc['title'] ?? ''),
      $h($doc['filename'] ?? '') . ' · ' . rcoms_status_pill($doc['classification'] ?? 'internal') . ' · v' . (int) ($doc['version_number'] ?? 1) . ' · ' . rcoms_fmt_datetime($doc['updated_at'] ?? $doc['created_at'] ?? '')
    ) . ($error ? rcoms_error_note($error) : '') . '
    <div class="detail-grid">
      <div class="stack">
        <div class="card card-pad">
          <dl class="kv">
            <dt>Department</dt><dd>' . $h($doc['department_id'] ? 'ID ' . $doc['department_id'] : '—') . '</dd>
            <dt>Size</dt><dd>' . (int) (($doc['size_bytes'] ?? 0) / 1024) . ' KB</dd>
          </dl>
        </div>
        ' . rcoms_table(['Version', 'Author', 'When', 'File'], $vrows, 'No version history.') . '
      </div>
      <div class="stack">
        <a class="btn btn-primary btn-block" href="' . rcoms_url('/documents/download?id=' . $id) . '">' . rcoms_icon('download', 15) . ' Download</a>
        <a class="btn btn-sm" style="margin-top:8px;" href="' . rcoms_url('/documents') . '">' . rcoms_icon('chevron-left', 14) . ' Back</a>
      </div>
    </div>';
    rcoms_layout('Documents — ' . $h($doc['title'] ?? ''), $detail, $user);
    exit;
  }
}

$uploadForm = '';
if (has_perm($user, 'documents', 'upload')) {
  $uploadForm = '<details class="card card-pad" style="margin-bottom:18px;max-width:860px;">
    <summary style="cursor:pointer;font-size:12.5px;font-weight:750;display:flex;align-items:center;gap:8px;">' . rcoms_icon('upload', 16) . ' Upload document</summary>
    <form method="post" enctype="multipart/form-data" class="form-grid" style="margin-top:16px;">
      <div class="field"><label>Title</label><input name="title" placeholder="e.g. Q3 budget proposal" required></div>
      <div class="field"><label>Classification</label><select name="classification"><option value="public" selected>Public</option><option value="internal">Internal</option><option value="confidential">Confidential</option></select></div>
      <div class="field"><label>File</label><input name="file" type="file" required></div>
      <div class="full form-actions"><button class="btn btn-primary">Upload</button></div>
    </form></details>';
}

$folders = rcoms_call('GET', '/api/documents/folders');
$folderOpts = '';
foreach (($folders['json'] ?? []) as $f) {
  $folderOpts .= '<option value="' . (int) $f['id'] . '">' . $h($f['name']) . '</option>';
}
$folderFilter = '';
$activeFolder = isset($_GET['folder']) ? (int) $_GET['folder'] : 0;
foreach (($folders['json'] ?? []) as $f) {
  $folderFilter .= '<a class="chip' . ($f['id'] === $activeFolder ? ' active' : '') . '" href="' . rcoms_url('/documents?folder=' . $f['id']) . '">' . $h($f['name']) . '</a>';
}

$search = trim((string) ($_GET['q'] ?? ''));
$q = '/api/documents?limit=100' . ($activeFolder ? '&folder_id=' . $activeFolder : '') . ($search ? '&q=' . urlencode($search) : '');
$d2 = rcoms_call('GET', $q);
$items2 = $d2['ok'] ? ($d2['json']['items'] ?? []) : [];

$rows2 = [];
foreach ($items2 as $doc) {
  $rows2[] = [
    '<a class="table-link" href="' . rcoms_url('/documents?id=' . (int) $doc['id']) . '">' . $h($doc['title'] ?? '') . '</a>',
    $h($doc['filename'] ?? ''),
    '<span class="muted">' . (int) (($doc['size_bytes'] ?? 0) / 1024) . ' KB</span>',
    rcoms_status_pill($doc['classification'] ?? 'internal'),
    'v' . (int) ($doc['version_number'] ?? 1),
    '<span class="nowrap">' . rcoms_fmt_datetime($doc['updated_at'] ?? $doc['created_at'] ?? '') . '</span>',
  ];
}

$content = rcoms_page_head(
  'Org · Documents',
  'Documents',
  'Personal and department document spaces — files are private by default. Downloads require authorization.',
  '<a class="btn btn-sm" href="' . rcoms_url('/documents') . '">Reset view</a>'
) . '
' . ($error ? rcoms_error_note($error) : '') . '
' . $uploadForm . '
<div class="row" style="justify-content:space-between;margin-bottom:14px;flex-wrap:wrap;">
  <div class="filters">' . $folderFilter . '</div>
  <form method="get" action="' . rcoms_url('/documents') . '" class="row" style="gap:6px;">
    <input class="input-sm" style="width:220px;border:1px solid var(--line-2);background:#fff;" type="text" name="q" value="' . $h($search) . '" placeholder="Search documents…">
    <button class="btn btn-sm">' . rcoms_icon('search', 14) . '</button>
  </form>
</div>
' . rcoms_table(['Title', 'Filename', 'Size', 'Classification', 'Version', 'Updated'], $rows2, 'No documents.') . '
<p class="page-footer">Total matching: ' . count($items2) . ' · Confidential items are masked unless you are the owner or an authorized party.</p>';

rcoms_layout('Documents', $content, $user);
