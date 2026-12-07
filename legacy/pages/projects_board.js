<script>
(function () {
  var draggedId = null;

  // Instant move: reorder the dragged card in the target column, then persist.
  function applyDrop(id, status, index) {
    var col = document.querySelector('.project-column[data-board-column="' + status + '"] .column-cards');
    var el = document.querySelector('.project-card[data-task-id="' + id + '"]');
    if (!col || !el) return;
    var others = Array.prototype.slice.call(col.querySelectorAll('.project-card'))
      .filter(function (c) { return c.getAttribute('data-task-id') !== String(id); });
    others.splice(Math.min(index, others.length), 0, el);
    others.forEach(function (c, i) { col.insertBefore(c, col.children[i] || null); });
  }

  function persistMove(id, status, index) {
    var body = new URLSearchParams({ move_task_id: id, move_status: status, move_index: String(index) });
    fetch(window.location.pathname + window.location.search, {
      method: 'post',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body
    }).then(function (r) { if (!r.ok) { location.reload(); } })
      .catch(function () { location.reload(); });
  }

  function clearMarkers() {
    document.querySelectorAll('[data-board-column].drag-over').forEach(function (c) { c.classList.remove('drag-over'); });
    document.querySelectorAll('[data-task-id].drop-before').forEach(function (c) { c.classList.remove('drop-before'); });
  }

  function cardOf(el) {
    return el ? el.closest('[data-task-id]') : null;
  }

  document.addEventListener('dragstart', function (e) {
    var t = cardOf(e.target);
    if (!t) return;
    draggedId = t.getAttribute('data-task-id');
    t.classList.add('dragging');
    e.dataTransfer.setData('text/plain', draggedId);
    e.dataTransfer.effectAllowed = 'move';
  });

  document.addEventListener('dragover', function (e) {
    e.preventDefault();
    clearMarkers();
    var col = cardOf(e.target) || e.target.closest('[data-board-column]');
    var colEl = e.target.closest('[data-board-column]');
    if (colEl) colEl.classList.add('drag-over');
    var anchor = cardOf(e.target);
    if (anchor && anchor.getAttribute('data-task-id') !== draggedId) {
      anchor.classList.add('drop-before');
    }
  });

  document.addEventListener('dragend', function () {
    clearMarkers();
    document.querySelectorAll('[data-task-id]').forEach(function (c) { c.classList.remove('dragging'); });
    draggedId = null;
  });

  document.addEventListener('drop', function (e) {
    e.preventDefault();
    var id = draggedId || e.dataTransfer.getData('text/plain');
    clearMarkers();
    var colEl = e.target.closest('[data-board-column]');
    if (!colEl) return;
    var status = colEl.getAttribute('data-board-column');
    var others = Array.prototype.slice.call(colEl.querySelectorAll('[data-task-id]')).map(function (c) { return c.getAttribute('data-task-id'); }).filter(function (v) { return v && v !== id; });
    var anchor = cardOf(e.target);
    var index = 0;
    if (anchor && others.indexOf(anchor.getAttribute('data-task-id')) >= 0) index = others.indexOf(anchor.getAttribute('data-task-id')) + 1;
    else if (anchor && anchor.getAttribute('data-task-id') === id) index = others.length;
    else index = others.length;
    applyDrop(id, status, index);
    persistMove(id, status, index);
  });

  // Card menu toggle + dblclick to open edit view
  document.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-menu-btn]');
    if (btn) {
      e.preventDefault();
      e.stopPropagation();
      document.querySelectorAll('.card-menu-panel').forEach(function (p) { p.classList.remove('open'); });
      var panel = document.getElementById('menu-' + btn.getAttribute('data-menu-btn'));
      if (panel) panel.classList.toggle('open');
      return;
    }
    var outside = !e.target.closest('.card-menu-panel') && !e.target.closest('[data-menu-btn]');
    if (outside) document.querySelectorAll('.card-menu-panel').forEach(function (p) { p.classList.remove('open'); });
    var card = e.target.closest('[data-task-id]');
    if (card && e.target.closest('.project-card') && card.getAttribute('data-edit-href')) {
      var tag = e.target.closest('h4, .pc-tags, .pc-desc');
      if (tag) { location.href = card.getAttribute('data-edit-href'); }
    }
  });
  document.addEventListener('dblclick', function (e) {
    var card = e.target.closest('[data-task-id]');
    if (card && card.getAttribute('data-edit-href')) location.href = card.getAttribute('data-edit-href');
  });

  function openBoardNewTask() {
    var d = document.querySelector('details.board-new-task');
    if (d) d.open = true;
  }
  window.openBoardNewTask = openBoardNewTask;
})();
