<?php
require_once __DIR__ . '/../inc/common.php';

$user = rcoms_user();
$id = (int) ($_GET['id'] ?? 0);
$error = '';
$canView = has_perm($user, 'procurement', 'view');

if (!$canView) {
  $content = rcoms_page_head('Workspace · Procurement', 'Procurement', 'Sourcing, supplier quotations and purchase orders.')
    . rcoms_empty_state('shield', 'Procurement is restricted', 'Your role does not include procurement access. Ask an administrator if you need it.', '<a class="btn btn-sm btn-soft" href="' . rcoms_url('/') . '">Back to workspace</a>');
  rcoms_layout('Procurement', $content, $user);
  exit;
}

$suppliersR = rcoms_call('GET', '/api/procurement/suppliers');
$suppliers = $suppliersR['ok'] ? ($suppliersR['json'] ?? []) : [];

/* ------------------------------------------------------------------ Actions */
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
  $op = $_POST['op'] ?? '';
  $taskId = (int) ($_POST['task_id'] ?? 0);
  $r = ['ok' => false, 'error' => 'Unknown action'];

  if ($op === 'create') {
    $r = rcoms_call('POST', '/api/procurement/tasks', [
      'task_type' => $_POST['task_type'] ?? 'sourcing',
      'item_or_service' => trim($_POST['item_or_service'] ?? ''),
      'quantity' => $_POST['quantity'] !== '' ? (float) $_POST['quantity'] : null,
      'specification' => trim($_POST['specification'] ?? ''),
      'supplier_id' => !empty($_POST['supplier_id']) ? (int) $_POST['supplier_id'] : null,
      'estimated_cost' => $_POST['estimated_cost'] !== '' ? (float) $_POST['estimated_cost'] : null,
    ]);
    if ($r['ok']) {
      rcoms_flash_set('success', 'Procurement requisition raised.');
      rcoms_redirect('/procurement?id=' . (int) ($r['json']['id'] ?? 0));
    }
  } elseif ($op === 'quotation' && $taskId) {
    $r = rcoms_call('POST', '/api/procurement/tasks/' . $taskId . '/quotations', [
      'supplierId' => (int) ($_POST['supplier_id'] ?? 0),
      'quotationReference' => trim($_POST['quotation_reference'] ?? ''),
      'quotedAmount' => $_POST['quoted_amount'] !== '' ? (float) $_POST['quoted_amount'] : null,
      'notes' => trim($_POST['notes'] ?? ''),
    ]);
    if ($r['ok']) {
      rcoms_flash_set('success', 'Quotation recorded.');
      rcoms_redirect('/procurement?id=' . $taskId);
    }
  } elseif (in_array($op, ['approve', 'order', 'delivered', 'notify-stores'], true) && $taskId) {
    $r = rcoms_call('POST', '/api/procurement/tasks/' . $taskId . '/' . $op);
    if ($r['ok']) {
      $msg = $op === 'approve' ? 'Requisition approved.' : ($op === 'order' ? 'Purchase order created.' : ($op === 'delivered' ? 'Delivery recorded.' : 'Stores notified.'));
      rcoms_flash_set('success', $msg);
      rcoms_redirect('/procurement?id=' . $taskId);
    }
  }
  $error = $r['error'] ?? 'Action failed';
}

/* ------------------------------------------------------------------- Detail */
if ($id) {
  $d = rcoms_call('GET', '/api/procurement/tasks/' . $id);
  if (!$d['ok']) {
    http_response_code(404);
    require __DIR__ . '/404.php';
    exit;
  }
  $t = $d['json'];
  $quotes = $t['quotations'] ?? [];
  $po = $t['purchase_order'] ?? null;
  $status = $t['procurement_status'] ?? 'raised';

  $quoteRows = [];
  foreach ($quotes as $q) {
    $supplier = '';
    foreach ($suppliers as $s) {
      if ((int) $s['id'] === (int) $q['supplier_id']) { $supplier = $s['name']; break; }
    }
    $quoteRows[] = [
      htmlspecialchars($q['quotation_reference'] ?: '—'),
      htmlspecialchars($supplier ?: 'Supplier #' . (int) $q['supplier_id']),
      '<span class="amount">' . ($q['quoted_amount'] !== null ? rcoms_money((float) $q['quoted_amount'] * 100) : '—') . '</span>',
      '<span class="nowrap">' . rcoms_fmt_date($q['received_at'] ?? '') . '</span>',
      htmlspecialchars($q['notes'] ?: '—'),
    ];
  }

  $quoteForm = '';
  if (in_array($status, ['raised', 'quoted'], true) && has_perm($user, 'procurement', 'review')) {
    $opts = '<option value="">Select supplier…</option>';
    foreach ($suppliers as $s) {
      $opts .= '<option value="' . (int) $s['id'] . '">' . htmlspecialchars($s['name']) . '</option>';
    }
    $quoteForm = '<div class="card card-pad">
        <div class="card-title" style="margin-bottom:12px;">' . rcoms_icon('finance', 16) . ' Record a quotation</div>
        <form method="post" action="' . rcoms_url('/procurement?id=' . $id) . '" class="form-grid">
          <input type="hidden" name="op" value="quotation">
          <input type="hidden" name="task_id" value="' . $id . '">
          <div class="field"><label for="q-supplier">Supplier</label><select id="q-supplier" name="supplier_id" required>' . $opts . '</select></div>
          <div class="field"><label for="q-ref">Quotation reference</label><input id="q-ref" type="text" name="quotation_reference" required placeholder="e.g. ALPHA-Q-1042"></div>
          <div class="field"><label for="q-amount">Quoted amount</label><input id="q-amount" type="number" step="0.01" min="0" name="quoted_amount" placeholder="0.00"></div>
          <div class="field"><label for="q-notes">Notes</label><input id="q-notes" type="text" name="notes" placeholder="Lead time, validity…"></div>
          <div class="full form-actions"><button class="btn btn-primary">' . rcoms_icon('plus', 15) . ' Add quotation</button></div>
        </form>
      </div>';
  }

  $actionBtns = '';
  if (in_array($status, ['raised', 'quoted', 'approved'], true) && has_perm($user, 'procurement', 'approve')) {
    $actionBtns .= '<form method="post" class="inline-form" action="' . rcoms_url('/procurement?id=' . $id) . '"><input type="hidden" name="task_id" value="' . $id . '"><button class="btn btn-primary" name="op" value="approve">' . rcoms_icon('check', 15) . ' Approve</button></form>';
  }
  if ($status === 'approved' && has_perm($user, 'procurement', 'order')) {
    $actionBtns .= '<form method="post" class="inline-form" action="' . rcoms_url('/procurement?id=' . $id) . '"><input type="hidden" name="task_id" value="' . $id . '"><button class="btn btn-primary" name="op" value="order">' . rcoms_icon('procurement', 15) . ' Create purchase order</button></form>';
  }
  if ($status === 'ordered' && has_perm($user, 'procurement', 'review')) {
    $actionBtns .= '<form method="post" class="inline-form" action="' . rcoms_url('/procurement?id=' . $id) . '"><input type="hidden" name="task_id" value="' . $id . '"><button class="btn" name="op" value="delivered">' . rcoms_icon('inventory', 15) . ' Mark delivered</button></form>';
  }
  if (has_perm($user, 'procurement', 'order')) {
    $actionBtns .= '<form method="post" class="inline-form" action="' . rcoms_url('/procurement?id=' . $id) . '"><input type="hidden" name="task_id" value="' . $id . '"><button class="btn" name="op" value="notify-stores">' . rcoms_icon('bell', 15) . ' Notify Stores</button></form>';
  }

  $poCard = '';
  if ($po) {
    $poCard = '<div class="card card-pad">
        <div class="card-title" style="margin-bottom:12px;">' . rcoms_icon('documents', 16) . ' Purchase order</div>
        <dl class="kv">
          <dt>Reference</dt><dd class="mono">' . htmlspecialchars($po['purchase_reference'] ?? '') . '</dd>
          <dt>Status</dt><dd>' . rcoms_status_pill($po['status'] ?? '') . '</dd>
          <dt>Amount</dt><dd class="amount">' . ($po['amount'] !== null ? rcoms_money((float) $po['amount'] * 100) : '—') . '</dd>
          <dt>Ordered</dt><dd>' . rcoms_fmt_datetime($po['ordered_at'] ?? '') . '</dd>
          <dt>Delivered</dt><dd>' . rcoms_fmt_datetime($po['delivered_at'] ?? '') . '</dd>
          <dt>Tracking</dt><dd>' . htmlspecialchars($po['delivery_tracking'] ?: '—') . '</dd>
        </dl>
      </div>';
  }

  $content = '<div class="page-head">
      <div class="page-head-main">
        <p class="eyebrow">Procurement · ' . htmlspecialchars($t['reference_no'] ?? '') . '</p>
        <h1 class="page-title">' . htmlspecialchars($t['item_or_service'] ?? '') . '</h1>
        <p class="page-sub">' . htmlspecialchars(ucfirst(str_replace('_', ' ', $t['task_type'] ?? 'sourcing'))) . ' · raised ' . rcoms_fmt_datetime($t['created_at'] ?? '') . '</p>
      </div>
      <div class="page-head-actions">' . rcoms_status_pill($status) . '<a class="btn" href="' . rcoms_url('/procurement') . '">' . rcoms_icon('chevron-left', 15) . ' Back</a></div>
    </div>
    ' . ($error ? rcoms_error_note($error) : '') . '
    <div class="detail-grid">
      <div class="stack">
        <div class="card card-pad">
          <dl class="kv">
            <dt>Quantity</dt><dd>' . ($t['quantity'] !== null ? rcoms_num($t['quantity']) : '—') . '</dd>
            <dt>Estimated cost</dt><dd class="amount">' . ($t['estimated_cost'] !== null ? rcoms_money((float) $t['estimated_cost'] * 100) : '—') . '</dd>
            <dt>Quoted amount</dt><dd class="amount">' . ($t['quoted_amount'] !== null ? rcoms_money((float) $t['quoted_amount'] * 100) : '—') . '</dd>
            <dt>Linked stores</dt><dd>' . ($t['linked_stores_request_id'] ? '<a href="' . rcoms_url('/stores?id=' . (int) $t['linked_stores_request_id']) . '">Stores request #' . (int) $t['linked_stores_request_id'] . '</a>' : '—') . '</dd>
            <dt>Linked memo</dt><dd>' . ($t['linked_memo_id'] ? '<a href="' . rcoms_url('/memos?id=' . (int) $t['linked_memo_id']) . '">Memo #' . (int) $t['linked_memo_id'] . '</a>' : '—') . '</dd>
            <dt>Delivery date</dt><dd>' . rcoms_fmt_date($t['delivery_date'] ?? '') . '</dd>
          </dl>
          ' . (!empty($t['specification']) ? '<div class="divider"></div><div class="card-title" style="font-size:11px;margin-bottom:6px;">Specification</div><div class="detail-body">' . htmlspecialchars($t['specification']) . '</div>' : '') . '
          ' . ($actionBtns ? '<div class="divider"></div><div class="actions">' . $actionBtns . '</div>' : '') . '
        </div>
        <div class="card card-pad">
          <div class="card-head"><div class="card-title">' . rcoms_icon('finance', 16) . ' Supplier quotations</div><span class="pill-count">' . count($quotes) . '</span></div>
          ' . rcoms_table(['Reference', 'Supplier', 'Amount', 'Received', 'Notes'], $quoteRows, 'No quotations recorded yet.') . '
        </div>
        ' . $quoteForm . '
      </div>
      <div class="stack">' . $poCard . '</div>
    </div>';

  rcoms_layout('Procurement — ' . ($t['reference_no'] ?? ''), $content, $user);
  exit;
}

/* --------------------------------------------------------------------- List */
$status = isset($_GET['status']) ? trim($_GET['status']) : '';
$q = '/api/procurement/tasks' . ($status ? '?status=' . urlencode($status) : '');
$listR = rcoms_call('GET', $q);
$tasks = $listR['ok'] ? ($listR['json'] ?? []) : [];

$dashR = rcoms_call('GET', '/api/procurement/dashboard');
$dash = $dashR['ok'] ? ($dashR['json'] ?? []) : ['raised' => 0, 'quoted' => 0, 'approved' => 0, 'ordered' => 0];

$supplierNames = [];
foreach ($suppliers as $s) {
  $supplierNames[(int) $s['id']] = $s['name'];
}

$rows = [];
foreach ($tasks as $t) {
  $rows[] = [
    '<a class="table-link" href="' . rcoms_url('/procurement?id=' . (int) $t['id']) . '">' . htmlspecialchars($t['reference_no'] ?? '') . '</a>',
    '<a class="table-link" href="' . rcoms_url('/procurement?id=' . (int) $t['id']) . '">' . htmlspecialchars($t['item_or_service'] ?? '') . '</a><span class="sub">' . htmlspecialchars(ucfirst(str_replace('_', ' ', $t['task_type'] ?? ''))) . '</span>',
    rcoms_status_pill($t['procurement_status'] ?? ''),
    '<span class="num">' . ((int) ($t['quotations_count'] ?? 0)) . '</span>',
    '<span class="amount">' . ($t['estimated_cost'] !== null ? rcoms_money((float) $t['estimated_cost'] * 100) : '—') . '</span>',
    htmlspecialchars($t['supplier_id'] ? ($supplierNames[(int) $t['supplier_id']] ?? '—') : '—'),
    '<span class="nowrap">' . rcoms_fmt_date($t['created_at'] ?? '') . '</span>',
  ];
}

$tabs = ['' => 'All', 'raised' => 'Raised', 'quoted' => 'Quoted', 'approved' => 'Approved', 'ordered' => 'Ordered', 'delivered' => 'Delivered', 'closed' => 'Closed'];
$filters = '';
foreach ($tabs as $key => $label) {
  $filters .= '<a class="chip' . ($status === $key ? ' active' : '') . '" href="' . rcoms_url('/procurement' . ($key ? '?status=' . $key : '')) . '">' . htmlspecialchars($label) . '</a>';
}

$stats = '<div class="stat-cards">
  <div class="stat-card"><div class="stat-top"><span class="stat-ico tone-blue">' . rcoms_icon('plus', 16) . '</span></div><strong>' . (int) $dash['raised'] . '</strong><span>Raised</span></div>
  <div class="stat-card"><div class="stat-top"><span class="stat-ico tone-amber">' . rcoms_icon('finance', 16) . '</span></div><strong>' . (int) $dash['quoted'] . '</strong><span>Quoted</span></div>
  <div class="stat-card"><div class="stat-top"><span class="stat-ico tone-green">' . rcoms_icon('check', 16) . '</span></div><strong>' . (int) $dash['approved'] . '</strong><span>Approved</span></div>
  <div class="stat-card"><div class="stat-top"><span class="stat-ico tone-violet">' . rcoms_icon('procurement', 16) . '</span></div><strong>' . (int) $dash['ordered'] . '</strong><span>Ordered / delivered</span></div>
</div>';

$newForm = '';
if (has_perm($user, 'procurement', 'create_task')) {
  $opts = '<option value="">Unassigned</option>';
  foreach ($suppliers as $s) {
    $opts .= '<option value="' . (int) $s['id'] . '">' . htmlspecialchars($s['name']) . '</option>';
  }
  $newForm = '<details class="card card-pad" style="margin-bottom:18px;max-width:860px;">
      <summary style="cursor:pointer;font-size:12.5px;font-weight:750;display:flex;align-items:center;gap:8px;">' . rcoms_icon('plus', 16) . ' Raise a procurement requisition</summary>
      <form method="post" action="' . rcoms_url('/procurement') . '" class="form-grid" style="margin-top:16px;">
        <input type="hidden" name="op" value="create">
        <div class="field"><label for="p-type">Task type</label><select id="p-type" name="task_type"><option value="sourcing">Sourcing</option><option value="purchase">Purchase</option><option value="stock_shortage">Stock shortage</option></select></div>
        <div class="field"><label for="p-supplier">Preferred supplier</label><select id="p-supplier" name="supplier_id">' . $opts . '</select></div>
        <div class="field full"><label for="p-item">Item or service</label><input id="p-item" type="text" name="item_or_service" required maxlength="300" placeholder="e.g. Replacement pump assembly"></div>
        <div class="field"><label for="p-qty">Quantity</label><input id="p-qty" type="number" step="0.01" min="0" name="quantity" placeholder="0"></div>
        <div class="field"><label for="p-cost">Estimated cost</label><input id="p-cost" type="number" step="0.01" min="0" name="estimated_cost" placeholder="0.00"></div>
        <div class="field full"><label for="p-spec">Specification</label><textarea id="p-spec" name="specification" rows="3" placeholder="Technical specification or scope of work…"></textarea></div>
        <div class="full form-actions"><button class="btn btn-primary">Raise requisition ' . rcoms_icon('arrow-right', 15) . '</button></div>
      </form>
    </details>';
}

$supplierCard = '';
if ($suppliers) {
  $srows = [];
  foreach ($suppliers as $s) {
    $srows[] = [
      htmlspecialchars($s['name']),
      htmlspecialchars($s['email'] ?: '—'),
      htmlspecialchars($s['phone'] ?: '—'),
      htmlspecialchars($s['notes'] ?: '—'),
    ];
  }
  $supplierCard = '<div class="section-head"><div><h2>Supplier register</h2><p>Approved suppliers available for quotations.</p></div></div>'
    . rcoms_table(['Supplier', 'Email', 'Phone', 'Notes'], $srows, 'No suppliers registered.');
}

$content = rcoms_page_head(
  'Operations · Procurement',
  'Procurement',
  'Requisitions, supplier quotations and purchase orders — sourced from Stores and memo demand.',
  '<span class="page-count"><strong>' . count($tasks) . '</strong> tasks</span>'
) . '
' . ($error ? rcoms_error_note($error) : '') . '
' . $stats . '
<div class="row" style="justify-content:space-between;margin-bottom:14px;">
  <div class="filters">' . $filters . '</div>
</div>
' . $newForm . '
' . rcoms_table(['Reference', 'Item / service', 'Status', 'Quotes', 'Estimated', 'Supplier', 'Created'], $rows, 'No procurement tasks match this view.') . '
' . $supplierCard . '
<p class="page-footer">Quotations are recorded against a requisition; approval precedes purchase order creation.</p>';

rcoms_layout('Procurement', $content, $user);
