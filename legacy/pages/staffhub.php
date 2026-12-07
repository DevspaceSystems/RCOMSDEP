<?php
require_once __DIR__ . '/../inc/common.php';

$user = rcoms_user();
$h = function ($v) { return htmlspecialchars((string) ($v ?? '')); };
$error = '';

/* Compose post */
$form = '';
if (has_perm($user, 'staffhub', 'post') || has_perm($user, 'staffhub', 'post_department')) {
  $orgWideEnabled = has_perm($user, 'staffhub', 'post');
  $form = '<details class="card card-pad" style="margin-bottom:18px;max-width:860px;">
    <summary style="cursor:pointer;font-size:12.5px;font-weight:750;display:flex;align-items:center;gap:8px;">' . rcoms_icon('sparkle', 16) . ' Compose post</summary>
    <form method="post" class="form-grid" style="margin-top:16px;">
      <div class="field"><label>Title</label><input name="title" required placeholder="e.g. Field safety programme reminder"></div>
      <div class="field"><label>Body</label><textarea name="body" rows="4" placeholder="Write your announcement or discussion." required></textarea></div>
      <div class="field"><label>Category</label><select name="category"><option value="announcement">Announcement</option><option value="discussion">Discussion</option><option value="training">Training</option></select></div>
      ' . ($orgWideEnabled ? '<div class="field-check"><input type="checkbox" id="ow" name="organization_wide" value="1"><label for="ow">Organization-wide post (appears for all departments)</label></div>' : '') . '
      <div class="full form-actions"><button class="btn btn-primary">Post ' . rcoms_icon('arrow-right', 14) . '</button></div>
    </form></details>';
}

if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['title'])) {
  $p = rcoms_call('POST', '/api/staffhub/posts', [
    'title' => $_POST['title'] ?? '',
    'body' => $_POST['body'] ?? '',
    'category' => $_POST['category'] ?? 'discussion',
    'organization_wide' => isset($_POST['organization_wide']),
  ]);
  if ($p['ok']) { rcoms_flash_set('success', 'Post published.'); rcoms_redirect('/staff-hub'); exit; }
  $error = rcoms_error_note($p['error'] ?? 'Post failed');
}

if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['body']) && $id) {
  $cc = rcoms_call('POST', "/api/staffhub/posts/$id/comments", ['body' => $_POST['body']]);
  if ($cc['ok']) { rcoms_flash_set('success', 'Comment posted.'); rcoms_redirect('/staff-hub?id=' . $id); exit; }
  $error .= ($error ? ' ' : '') . rcoms_error_note($cc['error'] ?? 'Comment failed');
}

/* Detail */
$id = (int) ($_GET['id'] ?? 0);
$detail = '';
if ($id) {
  $d = rcoms_call('GET', "/api/staffhub/posts/$id");
  if ($d['ok']) {
    $p = $d['json'];
    $comments = rcoms_call('GET', "/api/staffhub/posts/$id/comments");
    $crows = [];
    foreach (($comments['json'] ?? []) as $c) {
      $crows[] = [
        '<div class="cell-user">' . rcoms_icon('staff', 14) . '<span><strong>' . $h($c['author_name'] ?? '') . '</strong><span class="muted small">' . rcoms_fmt_datetime($c['created_at'] ?? '') . '</span></span></div>',
        '<div class="detail-body pre">' . $h($c['body']) . '</div>',
      ];
    }
    $composer = has_perm($user, 'staffhub', 'comment') ? '<form method="post" action="' . rcoms_url('/staff-hub?id=' . $id) . '">
        <div class="field"><label>Comment</label><textarea name="body" rows="2" placeholder="Add a comment…"></textarea></div>
        <div class="actions"><button class="btn btn-primary">Post comment</button></div>
      </form>' : '';

    $tag = ($p['is_pinned'] ? '📌 Pinned · ' : '') . ($p['organization_wide'] ? '[Org] ' : '') . ($p['is_official'] ? '[Official] ' : '');
    $detail = rcoms_page_head(
      'Staff · Hub',
      $h($p['title']),
      '<span class="muted">' . $h($p['author_name'] ?? '') . ' · ' . rcoms_fmt_datetime($p['created_at'] ?? '') . ' · ' . $h($p['category'] ?? '') . '</span><br><span class="muted">' . $h($tag) . '</span>'
    ) . $error . '
    <div class="detail-grid">
      <div class="stack">
        <div class="card card-pad">
          <div class="detail-body pre">' . $h($p['body'] ?? '') . '</div>
        </div>
        ' . rcoms_table(['Comment by', 'When', 'Text'], $crows, 'No comments yet.') . '
        ' . $composer . '
      </div>
      <div class="stack">
        <div class="card card-pad"><div class="card-title">' . rcoms_icon('memo', 16) . ' Tags &amp; visibility</div>
          <dl class="kv">
            <dt>Category</dt><dd>' . rcoms_status_pill($p['category'] ?? '') . '</dd>
            <dt>Scope</dt><dd>' . ($p['organization_wide'] ? 'Organization-wide' : ($p['department_scope_id'] ? $h($p['department_name'] ?? ('Department #' . $p['department_scope_id'])) : 'Owner only')) . '</dd>
            <dt>Pinned</dt><dd>' . ($p['is_pinned'] ? 'Yes' : 'No') . '</dd>
          </dl>
        </div>
        <div class="actions"><a class="btn" href="' . rcoms_url('/staff-hub') . '">' . rcoms_icon('chevron-left', 14) . ' Back</a></div>
      </div>
    </div>';
    rcoms_layout('Staff Hub — ' . $h($p['title']), $detail, $user);
    exit;
  }
}

/* List */
$r = rcoms_call('GET', '/api/staffhub/posts');
$rows = [];
foreach (($r['json'] ?? []) as $p) {
  $rows[] = [
    '<a class="table-link" href="' . rcoms_url('/staff-hub?id=' . (int) $p['id']) . '">' . ($p['is_pinned'] ? rcoms_icon('pin', 13) . ' ' : '') . $h($p['title']) . '</a>',
    $h($p['author_name'] ?? ''),
    rcoms_status_pill($p['category'] ?? ''),
    $h($p['organization_wide'] ? 'Org' : '—'),
    $h($p['department_name'] ?? '—'),
    '<span class="nowrap">' . rcoms_fmt_datetime($p['created_at'] ?? '') . '</span>',
  ];
}

$content = rcoms_page_head(
  'Staff · Hub',
  'Staff Hub',
  'Internal announcements, discussions and training updates.'
) . '
' . ($error ? rcoms_error_note($error) : '') . '
' . $form .
rcoms_table(['Post', 'Author', 'Category', 'Org', 'Dept', 'When'], $rows, 'No posts yet.') . '
<p class="page-footer">Official posts are marked by HR. Department posts reach your team only.</p>';

rcoms_layout('Staff Hub', $content, $user);
