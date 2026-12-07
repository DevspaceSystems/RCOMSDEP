<?php
require_once __DIR__ . '/../inc/common.php';

$user = rcoms_user();
$h = function ($v) { return htmlspecialchars((string) ($v ?? '')); };
$error = '';

/* New ticket form */
$form = '';
if (has_perm($user, 'helpdesk', 'create')) {
  $form = '<details class="card card-pad" style="margin-bottom:18px;max-width:860px;">
    <summary style="cursor:pointer;font-size:12.5px;font-weight:750;display:flex;align-items:center;gap:8px;">' . rcoms_icon('helpdesk', 16) . ' Raise an IT ticket</summary>
    <form method="post" class="form-grid" style="margin-top:16px;">
      <div class="field"><label>Category</label><select name="category"><option value="Software">Software</option><option value="Hardware">Hardware</option><option value="Network">Network</option><option value="Access">Access</option><option value="General" selected>General</option><option value="Facilities">Facilities</option></select></div>
      <div class="field"><label>Subject</label><input type="text" name="subject" required placeholder="e.g. VPN access for field assignment"></div>
      <div class="field"><label>Description</label><textarea name="description" rows="3" placeholder="Details of the issue: steps, screenshots notes, environment…" required></textarea></div>
      <div class="field"><label>Impact</label><select name="impact"><option value="" selected>Normal — operations</option><option value="high">High — blocked today</option></select></div>
      <div class="field"><label>Urgency</label><select name="urgency"><option value="normal" selected>Normal</option><option value="urgent">Urgent</option></select></div>
      <div class="full form-actions"><button class="btn btn-primary">Submit ticket ' . rcoms_icon('arrow-right', 14) . '</button></div>
    </form></details>';
}

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
  $r2 = rcoms_call('POST', '/api/helpdesk/tickets', [
    'category' => $_POST['category'] ?? '',
    'subject' => $_POST['subject'] ?? '',
    'description' => $_POST['description'] ?? '',
    'impact' => $_POST['impact'] ?? '',
    'urgency' => $_POST['urgency'] ?? '',
  ]);
  if ($r2['ok']) { rcoms_flash_set('success', 'Ticket ' . $h($r2['json']['ticket_no'] ?? '') . ' created. IT will respond soon.'); rcoms_redirect('/helpdesk'); exit; }
  $error = rcoms_error_note($r2['error'] ?? 'Ticket creation failed');
}

/* Detail */
$id = (int) ($_GET['id'] ?? 0);
$detail = '';
if ($id) {
  $d = rcoms_call('GET', "/api/helpdesk/tickets/$id");
  if ($d['ok']) {
    $t = $d['json'];
    $status = $t['status'] ?? 'new';

    // Status updates via /api/helpdesk/tickets/:id/update
    if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['helpdesk_action'])) {
      $a = rcoms_call('POST', "/api/helpdesk/tickets/$id/update", [
        'status' => $_POST['helpdesk_action'] === 'closed' ? 'closed' : ('resolved' === $_POST['helpdesk_action'] ? 'resolved' : ($_POST['helpdesk_action'] === 'reopen' ? 'reopened' : $status)),
        'resolution' => $_POST['resolution'] ?? '',
        'notes' => $_POST['notes'] ?? '',
      ]);
      if ($a['ok']) { rcoms_flash_set('success', 'Ticket status updated.'); rcoms_redirect('/helpdesk?id=' . $id); exit; }
      $error = rcoms_error_note($a['error'] ?? 'Update failed');
    }

    $detail = rcoms_page_head(
      'IT · Helpdesk',
      $h($t['ticket_no'] ?? ''),
      $h($t['subject']) . ' · ' . rcoms_status_pill($status)
    ) . $error . '
    <div class="detail-grid">
      <div class="stack">
        <div class="card card-pad">
          <div class="detail-body pre">' . $h($t['description'] ?? '') . '</div>
          ' . ($t['impact'] ? '<div class="detail-meta" style="margin-top:10px;"><span>' . rcoms_icon('alert', 12) . ' Impact: ' . $h($t['impact']) . '</span></div>' : '') . '
        </div>
        ' . ($t['internal_notes'] ? '<div class="card card-pad">
          <div class="card-title">' . rcoms_icon('alert', 16) . ' Internal notes (IT only)</div>
          <div class="detail-body pre">' . $h($t['internal_notes']) . '</div>
        </div>' : '') . '
        ' . ($t['resolution'] ? '<div class="card card-pad">
          <div class="card-title">' . rcoms_icon('check', 16) . ' Resolution</div>
          <div class="detail-body pre">' . $h($t['resolution']) . '</div>
        </div>' : '') . '
      </div>
      <div class="stack">
        ' . ($status !== 'closed' && (has_perm($user, 'helpdesk', 'update') || has_perm($user, 'helpdesk', 'view_queue')) ? '<div class="card card-pad">
          <div class="card-title">' . rcoms_icon('refresh', 16) . ' Status actions</div>
          <form method="post" action="' . rcoms_url('/helpdesk?id=' . $id) . '">
            <div class="field"><label>Update status</label><select name="helpdesk_action"><option value="assigned">In progress</option><option value="waiting_for_user">Waiting for user</option><option value="resolved" ' . ($status === 'resolved' ? 'selected' : '') . '>Resolved</option><option value="reopened">Reopen</option><option value="closed" ' . ($status === 'closed' ? 'selected' : '') . '>Close ticket</option></select></div>
            <div class="field"><label>Resolution / note</label><textarea name="resolution" rows="2" placeholder="What was done — visible to requester."></textarea></div>
            <div class="actions form-actions"><button class="btn btn-primary">Save status</button></div>
          </form>
        </div>' : '') . '
        <div class="actions" style="margin-top:8px;"><a class="btn" href="' . rcoms_url('/helpdesk') . '">' . rcoms_icon('chevron-left', 14) . ' Back</a></div>
      </div>
    </div>';
    rcoms_layout('Helpdesk — ' . $h($t['ticket_no'] ?? ''), $detail, $user);
    exit;
  }
}

/* List */
$r = rcoms_call('GET', '/api/helpdesk/tickets?role=employee');
$tickets = $r['ok'] ? ($r['json'] ?? []) : [];
$rows = [];
foreach ($tickets as $t) {
  $rows[] = [
    '<a class="table-link" href="' . rcoms_url('/helpdesk?id=' . (int) $t['id']) . '">' . $h($t['ticket_no']) . '</a>',
    $h($t['subject']),
    rcoms_status_pill($t['status'] ?? ''),
    $h($t['assignee_name'] ?? '—'),
    rcoms_status_pill($t['priority'] ?? 'normal'),
    '<span class="nowrap">' . rcoms_fmt_datetime($t['created_at'] ?? '') . '</span>',
  ];
}

$assigned = 0;
if (in_array('IT Support', $user['roles'] ?? [], true) || has_any_perm($user, [['helpdesk', 'assign'], ['helpdesk', 'view_queue']])) {
  $ra = rcoms_call('GET', '/api/helpdesk/tickets?role=it');
  $assigned = count($ra['json'] ?? []);
}

$stats = '<div class="stat-cards cols-2">
  <div class="stat-card"><div class="stat-top"><span class="stat-ico tone-violet">' . rcoms_icon('helpdesk', 16) . '</span></div><strong>' . count($tickets) . '</strong><span>My tickets</span></div>
  ' . ($assigned ? '<div class="stat-card"><div class="stat-top"><span class="stat-ico tone-blue">' . rcoms_icon('memo', 16) . '</span></div><strong>' . $assigned . '</strong><span>Queued for me</span></div>' : '') . '
  <div class="stat-card"><div class="stat-top"><span class="stat-ico tone-green">' . rcoms_icon('check', 16) . '</span></div><strong>' . rcoms_count($tickets, ['resolved', 'closed']) . '</strong><span>Recently resolved</span></div>
</div>';

$content = rcoms_page_head(
  'IT · Helpdesk',
  'Helpdesk',
  'Raise issues and track your tickets. Tickets are visible to requesters and assignees only.'
) . '
' . $stats . '
' . ($error ? rcoms_error_note($error) : '') . '
' . $form .
rcoms_table(['Ticket', 'Subject', 'Status', 'Assignee', 'Priority', 'Created'], $rows, 'No tickets.') . '
<p class="page-footer">Internal IT notes stay private until a resolution is shared.</p>';

rcoms_layout('Helpdesk', $content, $user);

function rcoms_count($items, $statuses)
{
  $n = 0;
  foreach ($items as $i) {
    if (in_array($i['status'] ?? '', $statuses, true)) $n++;
  }
  return $n;
}
