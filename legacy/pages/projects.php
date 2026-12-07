<?php
require_once __DIR__ . '/../inc/common.php';

$user = rcoms_user();
$h = function ($v) { return htmlspecialchars((string) ($v ?? '')); };
$id = isset($_GET['id']) ? (int) $_GET['id'] : 0;

$error = '';

/* -- Create project -- */
if ($_SERVER['REQUEST_METHOD'] === 'POST' && !$id && isset($_POST['name']) && has_perm($user, 'projects', 'create')) {
  $r = rcoms_call('POST', '/api/projects', [
    'name' => (string) ($_POST['name'] ?? ''),
    'status' => (string) ($_POST['status'] ?? 'planning'),
    'start_date' => $_POST['start_date'] ?: null,
    'end_date' => $_POST['end_date'] ?: null,
    'description' => (string) ($_POST['description'] ?? ''),
  ]);
  if ($r['ok']) { rcoms_flash_set('success', 'Project created.'); rcoms_redirect('/projects?id=' . (int) ($r['json']['id'] ?? 0)); exit; }
  $error = rcoms_error_note($r['error'] ?? 'Failed to create project');
}

/* ---------------------------------------------------------------- Board view */
if ($id) {
  $p = rcoms_call('GET', "/api/projects/$id");
  if (!$p['ok']) { http_response_code(404); require __DIR__ . '/404.php'; exit; }
  $proj = $p['json'];

  /* -- Task moves: POST back through Apache (instant optimistic move) -- */
  if (isset($_POST['move_task_id']) && has_perm($user, 'projects', 'edit')) {
    $r = rcoms_call('POST', '/api/projects/tasks/move', [
      'task_id' => (int) $_POST['move_task_id'],
      'status' => (string) ($_POST['move_status'] ?? 'todo'),
      'index' => isset($_POST['move_index']) ? (int) $_POST['move_index'] : null,
    ]);
    if ($r['ok']) { rcoms_redirect("/projects?id=$id"); exit; }
    $error = rcoms_error_note($r['error'] ?? 'Move failed');
  }

  /* -- Project settings save -- */
  if (isset($_POST['name']) && $_SERVER['REQUEST_METHOD'] === 'POST' && has_perm($user, 'projects', 'edit')) {
    $r = rcoms_call('PATCH', "/api/projects/$id", [
      'name' => (string) ($_POST['name'] ?? ''),
      'description' => (string) ($_POST['description'] ?? ''),
      'status' => (string) ($_POST['status'] ?? ''),
      'start_date' => $_POST['start_date'] ?: null,
      'end_date' => $_POST['end_date'] ?: null,
    ]);
    if ($r['ok']) { rcoms_flash_set('success', 'Project updated.'); rcoms_redirect("/projects?id=$id"); exit; }
    $error = rcoms_error_note($r['error'] ?? 'Failed to update project');
  }

  /* -- Duplicate card -- */
  if (isset($_POST['duplicate_task_id']) && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $r = rcoms_call('POST', '/api/projects/tasks/' . (int) $_POST['duplicate_task_id'] . '/duplicate');
    if ($r['ok']) { rcoms_flash_set('success', 'Task duplicated.'); rcoms_redirect("/projects?id=$id"); exit; }
    $error = rcoms_error_note($r['error'] ?? 'Duplicate failed');
  }

  /* -- Delete card -- */
  if (isset($_POST['delete_task_id']) && $_SERVER['REQUEST_METHOD'] === 'POST') {
    $r = rcoms_call('POST', '/api/projects/tasks/' . (int) $_POST['delete_task_id'] . '/delete');
    if ($r['ok']) { rcoms_flash_set('success', 'Task deleted.'); rcoms_redirect("/projects?id=$id"); exit; }
    $error = rcoms_error_note($r['error'] ?? 'Delete failed');
  }

  /* -- Edit card view -- */
  $editTaskId = isset($_GET['edit_task']) ? (int) $_GET['edit_task'] : 0;
  if ($editTaskId) {
    $etask = rcoms_call('GET', "/api/projects/$id/tasks/$editTaskId");
    if (!$etask['ok']) { http_response_code(404); require __DIR__ . '/404.php'; exit; }
    $et = $etask['json'];
    if (isset($_POST['save_card']) && $_SERVER['REQUEST_METHOD'] === 'POST') {
      $r = rcoms_call('PATCH', "/api/projects/$id/tasks/$editTaskId", [
        'title' => (string) ($_POST['title'] ?? ''),
        'description' => (string) ($_POST['description'] ?? ''),
        'priority' => (string) ($_POST['priority'] ?? 'normal'),
        'due_date' => $_POST['due_date'] ?: null,
      ]);
      if ($r['ok']) { rcoms_flash_set('success', 'Task updated.'); rcoms_redirect("/projects?id=$id&edit_task=$editTaskId"); exit; }
      $error = rcoms_error_note($r['error'] ?? 'Update failed');
    }
    $prioOpts = '';
    foreach (['normal' => 'Normal', 'low' => 'Low', 'high' => 'High', 'urgent' => 'Urgent'] as $k => $v) {
      $prioOpts .= '<option value="' . $k . '"' . ($k === ($et['priority'] ?? 'normal') ? ' selected' : '') . '>' . $v . '</option>';
    }
    $editView = rcoms_page_head('Projects', 'Edit card - ' . $h($et['title'] ?? ''), 'Move cards between columns with drag & drop.')
      . '<a class="btn" href="' . rcoms_url("/projects?id=$id") . '">' . rcoms_icon('chevron-left', 14) . ' Back to board</a>'
      . '<div class="card card-pad" style="max-width:640px;margin-top:10px;">'
      . '<form method="post" class="form-grid">'
      . '<div class="field"><label>Title</label><input type="text" name="title" required value="' . $h($et['title'] ?? '') . '" style="width:100%;"></div>'
      . '<div class="field"><label>Description</label><textarea name="description" rows="3" style="width:100%;">' . $h($et['description'] ?? '') . '</textarea></div>'
      . '<div class="field"><label>Priority</label><select name="priority">' . $prioOpts . '</select></div>'
      . '<div class="field"><label>Due date</label><input type="date" name="due_date" value="' . $h($et['due_date'] ?? '') . '"></div>'
      . '<div class="full form-actions"><button class="btn btn-primary">Save</button></div>'
      . '</form></div>';
    rcoms_layout('Projects — ' . $h($proj['name'] ?? ''), $editView, $user);
    exit;
  }

  /* -- Board render -- */
  $columnIcons = ['todo' => 'dot', 'in_progress' => 'refresh', 'in_review' => 'eye', 'done' => 'check-circle', 'cancelled' => 'x'];
  $columnLabels = ['todo' => 'To Do', 'in_progress' => 'In Progress', 'in_review' => 'In Review', 'done' => 'Done', 'cancelled' => 'Cancelled'];

  $board = '';
  $total = 0;
  $done = 0;
  foreach ($proj['tasks'] ?? [] as $col => $cards) {
    $colCards = '';
    foreach ($cards as $t) {
      $desc = trim((string) ($t['description'] ?? ''));
      if (mb_strlen($desc) > 110) $desc = mb_substr($desc, 0, 110) . '…';
      $total++;
      if ($col === 'done') $done++;
      $ownerHtml = $t['owner_name']
        ? '<span class="cell-user"><span class="avatar avatar-lg" style="width:28px;height:28px;font-size:9px;">' . htmlspecialchars(rcoms_initials($t['owner_name'])) . '</span>' . $h($t['owner_name']) . '</span>'
        : rcoms_icon('staff', 14) . ' Unassigned';
      $menuHtml = '';
      if (has_perm($user, 'projects', 'edit') || has_perm($user, 'projects', 'create')) {
        $menuHtml = '<span class="card-menu-btn" data-menu-btn="' . (int) $t['id'] . '" title="Options">' . rcoms_icon('ellipsis', 16) . '</span>'
          . '<div class="card-menu-panel" id="menu-' . (int) $t['id'] . '">'
          . '<a href="' . rcoms_url("/projects?id=$id&edit_task=" . (int) $t['id']) . '">' . rcoms_icon('pencil', 15) . ' Edit</a>'
          . '<form method="post" action="' . rcoms_url("/projects?id=$id") . '" class="card-menu-form"><input type="hidden" name="duplicate_task_id" value="' . (int) $t['id'] . '"><button type="submit" class="card-menu-link">' . rcoms_icon('copy', 15) . ' Duplicate</button></form>'
          . '<form method="post" action="' . rcoms_url("/projects?id=$id") . '" class="card-menu-form"><input type="hidden" name="delete_task_id" value="' . (int) $t['id'] . '"><button type="submit" class="card-menu-link danger">' . rcoms_icon('trash', 15) . ' Delete</button></form>'
          . '</div>';
      }
      $colCards .= '<div class="project-card" draggable="true" data-task-id="' . (int) $t['id'] . '" data-priority="' . $h($t['priority'] ?? 'normal') . '" data-edit-href="' . htmlspecialchars(rcoms_url("/projects?id=$id&edit_task=" . (int) $t['id'])) . '">'
          . $menuHtml
          . '<h4>' . $h($t['title']) . '</h4>'
          . '<div class="pc-tags">' . rcoms_status_pill($t['priority']) . ' ' . $ownerHtml . ($t['due_date'] ? ' <span class="muted small">' . rcoms_fmt_date($t['due_date']) . '</span>' : '') . '</div>'
          . ($desc ? '<div class="pc-desc">' . $h($desc) . '</div>' : '')
          . '</div>';
    }
    $addAnother = $colCards ? '' : '<div class="add-another-ph" onclick="openBoardNewTask()"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 5v14M5 12h14"/></svg>Add a card</div>';
    $board .= '<div class="project-column' . ($colCards ? '' : ' empty') . '" data-board-column="' . $h($col) . '" data-col="' . $h($col) . '">'
        . '<div class="column-head"><h3>' . rcoms_icon($columnIcons[$col] ?? 'dot', 14) . ' ' . $h($columnLabels[$col] ?? $col) . '</h3><span class="col-count">' . count($cards) . '</span></div>'
        . '<div class="column-cards">' . ($colCards ?: $addAnother) . '</div>'
        . '</div>';
  }

  $statusOpts = '';
  foreach (['planning' => 'Planning', 'active' => 'Active', 'on_hold' => 'On hold', 'completed' => 'Completed', 'cancelled' => 'Cancelled'] as $k => $v) {
    $statusOpts .= '<option value="' . $k . '"' . ($k === ($proj['status'] ?? '') ? ' selected' : '') . '>' . $v . '</option>';
  }

  $headSub = 'Created ' . rcoms_fmt_date($proj['created_at'] ?? '') . ($proj['end_date'] ? ' · due ' . rcoms_fmt_date($proj['end_date']) : '') . ' · ' . ($done . '/' . $total . ' done');

  $newTask = has_perm($user, 'projects', 'create') ? '<details class="board-new-task">
      <summary style="cursor:pointer;font-size:11.5px;font-weight:650;">+ New task</summary>
      <form method="post" action="' . rcoms_url("/projects?id=$id") . '" class="form-grid">
        <div class="field"><label>Title</label><input name="title" required placeholder="What needs doing?" style="width:100%;"></div>
        <div class="board-new-task-grid">
          <div class="field"><label>Priority</label><select name="priority"><option value="normal" selected>Normal</option><option value="low">Low</option><option value="high">High</option><option value="urgent">Urgent</option></select></div>
          <div class="field"><label>Due date</label><input type="date" name="due_date"></div>
        </div>
        <div class="field full"><label>Description</label><textarea name="description" rows="2" placeholder="Context, steps, links…" style="width:100%;"></textarea></div>
        <div class="full form-actions"><button class="btn btn-primary btn-sm">Add task</button></div>
      </form></details>' : '';

  $editPanel = has_perm($user, 'projects', 'edit') ? '<details class="card card-pad" style="margin-bottom:12px;">
      <summary style="cursor:pointer;font-size:12px;font-weight:650;">Settings</summary>
      <form method="post" action="' . rcoms_url("/projects?id=$id") . '" class="form-grid" style="margin-top:12px;">
        <div class="field"><label>Name</label><input type="text" name="name" required value="' . $h($proj['name'] ?? '') . '" style="width:100%;"></div>
        <div class="field"><label>Status</label><select name="status">' . $statusOpts . '</select></div>
        <div class="field"><label>End date</label><input type="date" name="end_date" value="' . $h($proj['end_date'] ?? '') . '"></div>
        <div class="field full"><label>Description</label><textarea name="description" rows="2" style="width:100%;"></textarea></div>
        <div class="full form-actions"><button class="btn btn-primary btn-sm">Save changes</button></div>
      </form></details>' : '';

  $content = rcoms_page_head('Projects', $h($proj['name'] ?? ''), $headSub) . '
    <a class="btn" href="' . rcoms_url('/projects') . '">' . rcoms_icon('chevron-left', 14) . ' Projects</a>
    ' . rcoms_status_pill($proj['status'] ?? '') . '
    <span class="muted small" style="margin-left:8px;">' . ($proj['owner_name'] ?: $h($user['name'] ?? '')) . '</span>
    <div class="kanban-tip">' . rcoms_icon('eye', 15) . ' Drag cards between columns to move them. Drops reorder the column they land in.</div>
    ' . ($error ? rcoms_error_note($error) : '') . '
    ' . $newTask . $editPanel . '
    <div class="project-board">' . $board . '</div>';

  rcoms_layout("Projects — " . $h($proj['name'] ?? ''), $content . board_js(), $user);
  exit;
}

/* ---------------------------------------------------------------- List view */
$r = rcoms_call('GET', '/api/projects');
$projects = $r['ok'] ? ($r['json'] ?? []) : [];
$rows = [];
foreach ($projects as $p) {
  $openTasks = (int) ($p['open_tasks'] ?? 0);
  $totalTasks = (int) ($p['total_tasks'] ?? 0);
  $activity = $totalTasks === 0 ? 'idle' : ($openTasks > 0 ? 'active' : 'completed');
  $rows[] = [
    '<a class="table-link" href="' . rcoms_url('/projects?id=' . (int) $p['id']) . '">' . $h($p['reference_no']) . '</a>',
    '<a class="table-link" href="' . rcoms_url('/projects?id=' . (int) $p['id']) . '">' . $h($p['name']) . '</a>',
    rcoms_status_pill($p['status']),
    rcoms_status_pill($activity),
    '<span class="amount">' . $h($p['completion_pct'] ?? 0) . '% done</span>',
    $h($openTasks) . ' / ' . $h($totalTasks) . ' open',
    $h($p['end_date'] ? rcoms_fmt_date($p['end_date']) : '—'),
    '<span class="muted small">' . $h($p['owner_name'] ?? '') . '</span>',
  ];
}

$createForm = '<details class="card card-pad" style="margin-bottom:18px;">
  <summary style="cursor:pointer;font-size:12.5px;font-weight:750;display:flex;align-items:center;gap:8px;">' . rcoms_icon('kanban', 16) . ' New project</summary>
  <form method="post" class="form-grid" style="margin-top:16px;">
    <div class="field"><label>Name</label><input name="name" required placeholder="Marketing campaign"></div>
    <div class="field"><label>Status</label><select name="status"><option value="planning" selected>Planning</option><option value="active">Active</option><option value="on_hold">On hold</option></select></div>
    <div class="field"><label>Start</label><input type="date" name="start_date"></div>
    <div class="field"><label>End</label><input type="date" name="end_date"></div>
    <div class="field full"><label>Description</label><textarea name="description" rows="2" placeholder="What is this project about?"></textarea></div>
    <div class="full form-actions"><button class="btn btn-primary">Create project ' . rcoms_icon('arrow-right', 14) . '</button></div>
  </form></details>';

$content = rcoms_page_head('Projects', 'Projects', 'Track initiatives and projects — order and progress are visible on each Kanban board.') . '
' . ($error ?? '') . '
' . $createForm . '
<div class="section-head"><div><h2>All projects</h2><p>' . count($projects) . ' project' . (count($projects) === 1 ? '' : 's') . '.</p></div></div>' .
rcoms_table(['Ref', 'Name', 'Status', 'Activity', 'Progress', 'Tasks', 'End', 'Owner'], $rows, 'No projects yet.') . '
<div class="page-footer">Click a project to open its Kanban board. Drag cards to reorder between columns.</div>';

rcoms_layout('Projects', $content . board_js(), $user);

/* ---------------------------- Board behavior (JS) ---------------------------- */
function board_js()
{
  return file_get_contents(__DIR__ . '/projects_board.js');
}
