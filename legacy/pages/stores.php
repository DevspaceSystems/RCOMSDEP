<?php
require_once __DIR__ . '/../inc/common.php';

$user = rcoms_user();
$h = function ($v) { return htmlspecialchars((string) ($v ?? '')); };
$canView = has_any_perm($user, [['stores', 'view'], ['stores', 'request'], ['stores', 'manage']]);

if (!$canView) {
  $content = rcoms_page_head('Operations · Stores', 'Stores', 'Item inventory, stock availability and request intake.')
    . rcoms_empty_state('inventory', 'Stores is restricted', 'Your role does not include inventory access. Ask an administrator if you need it.', '<a class="btn btn-sm btn-soft" href="' . rcoms_url('/') . '">Back to workspace</a>');
  rcoms_layout('Stores', $content, $user);
  exit;
}

$canRequest = has_perm($user, 'stores', 'request');
$canManage = has_perm($user, 'stores', 'manage');
$canViewStaff = has_perm($user, 'stores', 'view');

/* ------------------------------------------------------------------ Actions */
$error = '';
$r = rcoms_call('GET', '/api/stores/dashboard');
$dash = $r['ok'] ? ($r['json'] ?? []) : [];

if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_GET['id'])) {
  $id = (int) $_GET['id'];
  $action = $_POST['action'] ?? '';
  if ($action === 'issue') {
    $a = rcoms_call('POST', "/api/stores/requests/$id/issue", []);
  } elseif ($action === 'receive') {
    $a = rcoms_call('POST', "/api/stores/requests/$id/receive", ['quantity' => (float) ($_POST['quantity'] ?? 0), 'reason' => (string) ($_POST['reason'] ?? '')]);
  } elseif ($action === 'shortage') {
    $a = rcoms_call('POST', "/api/stores/requests/$id/shortage");
  } elseif ($action === 'reserve') {
    $a = rcoms_call('POST', "/api/stores/requests/$id/reserve");
  } else {
    $a = ['ok' => false, 'error' => 'Unknown action'];
  }
  if ($a['ok']) {
    rcoms_flash_set('success', 'Action recorded on the stores request.');
    rcoms_redirect('/stores?id=' . $id);
  }
  $error = $a['error'] ?? 'Action failed';
}

if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['item_id']) && !isset($_GET['id'])) {
  $rq2 = rcoms_call('POST', '/api/stores/requests', [
    'item_id' => (int) $_POST['item_id'],
    'quantity' => (int) ($_POST['quantity'] ?? 1),
    'purpose' => (string) ($_POST['purpose'] ?? ''),
    'required_by' => $_POST['required_by'] ?: null,
  ]);
  if ($rq2['ok']) {
    $rs = rcoms_call('POST', '/api/stores/requests/' . (int) $rq2['json']['id'] . '/submit');
    if ($rs['ok']) { rcoms_redirect('/stores'); exit; }
    $error = $rq2['error'] ?: ($rs['error'] ?? 'Failed to submit request');
  } else {
    $error = $rq2['error'] ?? 'Failed to create request';
  }
}

/* ------------------------------------------------------------------- Detail */
$id = (int) ($_GET['id'] ?? 0);
if ($id) {
  $d = rcoms_call('GET', "/api/stores/requests/$id");
  if ($d['ok']) {
    $req = $d['json'];
    $status = $req['status'] ?? '';
    $actionBtns = '';
    $canAct = in_array($status, ['approved', 'reserved'], true);
    if ($canAct && $canManage) {
      if ($status === 'approved') {
        $actionBtns .= '<form method="post" class="inline-form" action="' . rcoms_url("/stores?id=$id") . '"><input type="hidden" name="action" value="issue"><button class="btn btn-primary">Issue to requester ' . rcoms_icon('arrow-right', 14) . '</button></form>';
      }
      $actionBtns .= '<form method="post" class="inline-form" action="' . rcoms_url("/stores?id=$id") . '"><input type="hidden" name="action" value="receive"><button class="btn">Receive quantity</button></form>';
      $actionBtns .= '<form method="post" class="inline-form" action="' . rcoms_url("/stores?id=$id") . '"><input type="hidden" name="action" value="shortage"><button class="btn btn-danger">Mark shortage</button></form>';
    }
    $actionBtns = trim($actionBtns);

    $detail = rcoms_page_head(
      'Operations · Stores',
      $h($req['reference_no']),
      'Request · Quantity: ' . $h($req['quantity'] ?? 0) . ' · Stock balance: ' . $h($req['stock_balance'] ?? '—')
    ) . ($error ? rcoms_error_note($error) : '') . '
    <div class="detail-grid">
      <div class="stack">
        <div class="card card-pad">
          <dl class="kv">
            <dt>Purpose</dt><dd>' . $h($req['purpose'] ?? '') . '</dd>
            <dt>Requester</dt><dd>' . $h($req['requester_name'] ?? '') . '</dd>
            <dt>Item</dt><dd>' . $h($req['item_description'] ?: ($req['item_code'] ?: '—')) . '</dd>
            <dt>Required by</dt><dd>' . rcoms_fmt_date($req['required_by'] ?? '') . '</dd>
            <dt>Submitted</dt><dd>' . rcoms_fmt_datetime($req['submitted_at'] ?? $req['created_at'] ?? '') . '</dd>
            <dt>Fulfilled</dt><dd>' . $h($req['fulfilled_quantity'] ?? 0) . ' of ' . $h($req['quantity'] ?? 0) . '</dd>
          </dl>
          <div class="actions">' . $actionBtns . '</div>
        </div>
        ' . ($canAct && !$canManage ? '<div class="card card-pad">
          <div class="card-title">' . rcoms_icon('inventory', 16) . ' ' . $h($status) . '</div>
          <p class="card-sub">Waiting for Stores action.</p>
        </div>' : ($canAct ? '<div class="card card-pad">
          <div class="card-title">' . rcoms_icon('inventory', 16) . ' Issue &amp; receive</div>
          <form method="post" class="form-grid" action="' . rcoms_url("/stores?id=$id") . '">
            <input type="hidden" name="action" value="receive">
            <div class="field"><label>Quantity received</label><input type="number" name="quantity" min="0" required></div>
            <div class="field"><label>Reason</label><input type="text" name="reason" placeholder="Received from requester, pending inspection…"></div>
            <div class="full form-actions"><button class="btn btn-primary">Record receive</button></div>
          </form>
        </div>' : '')) . '
      </div>
      <div class="stack">
        <div class="card card-pad">
          <div class="card-head"><div class="card-title">' . rcoms_icon('procurement', 16) . ' Raise procurement</div></div>
          <p class="card-sub">Item is scarce in stock. Trigger a procurement requisition from this request.</p>
          <form method="post" action="' . rcoms_url('/procurement') . '" class="form-grid">
            <input type="hidden" name="op" value="create">
            <input type="hidden" name="task_type" value="stock_shortage">
            <input type="hidden" name="item_or_service" value="' . $h($req['item_description'] ?: ($req['item_code'] ?: '')) . '">
            <input type="hidden" name="quantity" value="' . $h($req['quantity'] ?? 0) . '">
            <input type="hidden" name="linked_stores_request_id" value="' . $id . '">
            <div class="full form-actions"><button class="btn btn-primary">Open procurement requisition</button></div>
          </form>
        </div>
      </div>
    </div>
    <div class="page-footer">Stores approval uses the configured workflow; stock movements are audited.</div>';

    rcoms_layout('Stores — ' . $h($req['reference_no']), $detail, $user);
    exit;
  }
}

/* ---------------------------------------------------------------------- Form */
$form = '';
if ($canRequest) {
  $itemsR = rcoms_call('GET', '/api/stores/items');
  $opts = '<option value="">Select…</option>';
  $items = $itemsR['ok'] && is_array($itemsR['json']) ? $itemsR['json'] : [];
  foreach ($items as $i) {
    if (!is_array($i)) continue;
    $onHand = $i['balance'] ?? $i['reorder_level'] ?? 0;
    $opts .= '<option value="' . (int) $i['id'] . '">' . $h($i['item_code'] . ' — ' . $i['description'] . ($onHand ? " (on hand: $onHand)" : '')) . '</option>';
  }
  if (count($items) === 0) {
    $opts = '<option value="">No items available</option>';
  }
  $form = '<details class="card card-pad" style="margin-bottom:18px;max-width:860px;">
    <summary style="cursor:pointer;font-size:12.5px;font-weight:750;display:flex;align-items:center;gap:8px;">' . rcoms_icon('inventory', 16) . ' Request from stores</summary>
    <form method="post" class="form-grid" style="margin-top:16px;">
      <div class="field"><label>Item</label><select name="item_id">' . $opts . '</select></div>
      <div class="field"><label>Quantity</label><input name="quantity" type="number" min="1" value="1" required></div>
      <div class="field"><label>Purpose</label><input name="purpose" placeholder="Why you need the item." required></div>
      <div class="field"><label>Required by</label><input name="required_by" type="date"></div>
      <div class="full form-actions"><button class="btn btn-primary">Create &amp; submit ' . rcoms_icon('arrow-right', 15) . '</button></div>
    </form></details>';
}

/* ---------------------------------------------------------------------- List */
$reqs = rcoms_call('GET', '/api/stores/requests');
$rows = [];
foreach (($reqs['json'] ?? []) as $rq2) {
  $rows[] = [
    '<a class="table-link" href="' . rcoms_url('/stores?id=' . (int) $rq2['id']) . '">' . $h($rq2['reference_no']) . '</a>',
    $h($rq2['purpose']),
    $h($rq2['requester_name'] ?: '—'),
    $h($rq2['item_description'] ?: ($rq2['item_code'] ?: '—')),
    rcoms_status_pill($rq2['status'] ?? ''),
    '<span class="nowrap">' . rcoms_fmt_date($rq2['required_by'] ?? '') . '</span>',
  ];
}

$stats = '<div class="stat-cards cols-3">
  <div class="stat-card"><div class="stat-top"><span class="stat-ico tone-blue">' . rcoms_icon('inventory', 16) . '</span></div><strong>' . (int) ($dash['total_items'] ?? 0) . '</strong><span>Active items</span></div>
  <div class="stat-card"><div class="stat-top"><span class="stat-ico tone-violet">' . rcoms_icon('dot', 16) . '</span></div><strong>' . (int) ($dash['low_stock_items'] ?? 0) . '</strong><span>Low stock</span></div>
  <div class="stat-card"><div class="stat-top"><span class="stat-ico tone-green">' . rcoms_icon('memo', 16) . '</span></div><strong>' . (int) ($dash['active_requests'] ?? 0) . '</strong><span>Active requests</span></div>
</div>';

$stock = rcoms_call('GET', '/api/stores/stock');
$stockRows = [];
foreach (($stock['json'] ?? []) as $st) {
  $stockRows[] = [
    $h($st['item_code'] ?? ''),
    $h($st['description'] ?? ''),
    $h($st['unit'] ?? ''),
    '<span class="num">' . $h($st['balance'] ?? 0) . '</span>',
    '<span class="num">' . $h($st['reorder_level'] ?? '—') . '</span>',
  ];
}

$content = rcoms_page_head(
  'Operations · Stores',
  'Stores',
  'Item inventory, stock availability and request intake.'
) . '
' . ($stats) . '
<h2 class="section-head"><div class="card-title">' . rcoms_icon('inventory', 15) . ' Stock availability</div></h2>' . rcoms_table(['Item', 'Description', 'Unit', 'On hand', 'Reorder at'], $stockRows, 'No stock records.') . '
' . $form . '
<h2 class="section-head"><div class="card-title">' . rcoms_icon('file', 15) . ' Requests</div></h2>' . rcoms_table(['Reference', 'Purpose', 'Requester', 'Item', 'Status', 'Required by'], $rows, 'No requests.') . '
<p class="page-footer">Stores approval uses the configured workflow; stock movements are audited.</p>';

rcoms_layout('Stores', $content, $user);
