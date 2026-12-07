"use client";

import Link from "next/link";
import { Fragment, useState, type DragEvent } from "react";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/icon";
import { formatDate, humanize, initials, statusKey } from "@/lib/format";
import { deleteTaskAction, duplicateTaskAction } from "@/app/(app)/projects/actions";

export type BoardTask = {
  id: number;
  title: string;
  description: string;
  status: string;
  priority: string;
  due_date: string | null;
  owner_name: string;
};

const COLUMNS = [
  { key: "todo", label: "To Do", icon: "dot" },
  { key: "in_progress", label: "In Progress", icon: "refresh" },
  { key: "in_review", label: "In Review", icon: "eye" },
  { key: "done", label: "Done", icon: "check-circle" },
  { key: "cancelled", label: "Cancelled", icon: "x" },
];

export function KanbanBoard({
  projectId,
  initial,
  canEdit,
  canCreate,
}: {
  projectId: number;
  initial: Record<string, BoardTask[]>;
  canEdit: boolean;
  canCreate: boolean;
}) {
  const router = useRouter();
  const [columns, setColumns] = useState<Record<string, BoardTask[]>>(() => {
    const copy: Record<string, BoardTask[]> = {};
    for (const column of COLUMNS) copy[column.key] = [...(initial[column.key] ?? [])];
    return copy;
  });
  const [dragId, setDragId] = useState<number | null>(null);
  const [overColumn, setOverColumn] = useState<string | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const [error, setError] = useState("");

  function findTask(id: number) {
    for (const column of Object.keys(columns)) {
      const task = columns[column].find((item) => item.id === id);
      if (task) return { task, column };
    }
    return null;
  }

  function marker(column: string, index: number) {
    if (overColumn !== column || overIndex !== index) return null;
    return <div className="drop-marker" />;
  }

  async function move(taskId: number, status: string, index: number) {
    const found = findTask(taskId);
    if (!found) return;
    if (found.column === status) {
      const existingIndex = columns[status].findIndex((task) => task.id === taskId);
      if (existingIndex === index || existingIndex + 1 === index) return;
    }

    const snapshot = columns;
    const next: Record<string, BoardTask[]> = {};
    for (const column of Object.keys(columns)) {
      next[column] = columns[column].filter((task) => task.id !== taskId);
    }
    const task = { ...found.task, status };
    const target = [...(next[status] ?? [])];
    target.splice(Math.min(index, target.length), 0, task);
    next[status] = target;
    setColumns(next);
    setError("");

    try {
      const response = await fetch("/api/projects/move", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ taskId, status, index }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        throw new Error(payload.error ?? "Could not save the move.");
      }
      router.refresh();
    } catch (moveError) {
      setColumns(snapshot);
      setError(moveError instanceof Error ? moveError.message : "Could not save the move.");
    }
  }

  function onCardDragOver(event: DragEvent<HTMLDivElement>, column: string, index: number) {
    event.preventDefault();
    event.stopPropagation();
    if (!dragId) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const after = event.clientY > rect.top + rect.height / 2;
    setOverColumn(column);
    setOverIndex(index + (after ? 1 : 0));
  }

  function onColumnDragOver(event: DragEvent<HTMLDivElement>, column: string) {
    event.preventDefault();
    if (!dragId) return;
    const cards = columns[column] ?? [];
    const target = event.target as HTMLElement;
    if (!target.closest(".kcard") && !target.closest(".add-card-ph")) {
      setOverColumn(column);
      setOverIndex(cards.length);
    }
  }

  function onDrop(event: DragEvent<HTMLDivElement>, column: string) {
    event.preventDefault();
    if (!dragId) return;
    const index = overColumn === column && overIndex !== null ? overIndex : (columns[column] ?? []).length;
    const id = dragId;
    setDragId(null);
    setOverColumn(null);
    setOverIndex(null);
    void move(id, column, index);
  }

  return (
    <>
      {error ? (
        <div className="notice" role="alert">
          {error}
        </div>
      ) : null}
      <div className="board-scroll">
        <div className="kanban-board">
          {COLUMNS.map((column) => {
            const cards = columns[column.key] ?? [];
            return (
              <div
                className={`kanban-col${overColumn === column.key ? " drop-target" : ""}`}
                key={column.key}
                onDragOver={(event) => onColumnDragOver(event, column.key)}
                onDrop={(event) => onDrop(event, column.key)}
              >
                <div className="kanban-col-head">
                  <h3>
                    <Icon name={column.icon} size={14} /> {column.label}
                  </h3>
                  <span className="kanban-count">{cards.length}</span>
                </div>

                <div className="kanban-cards">
                  {cards.map((task, index) => (
                    <Fragment key={task.id}>
                      {marker(column.key, index)}
                      <div
                        className={`kcard${dragId === task.id ? " dragging" : ""}`}
                        data-priority={task.priority}
                        draggable={canEdit}
                        onDragStart={(event) => {
                          if (!canEdit) return;
                          setDragId(task.id);
                          event.dataTransfer.setData("text/plain", String(task.id));
                          event.dataTransfer.effectAllowed = "move";
                        }}
                        onDragEnd={() => {
                          setDragId(null);
                          setOverColumn(null);
                          setOverIndex(null);
                        }}
                        onDragOver={(event) => onCardDragOver(event, column.key, index)}
                      >
                        <details className="kcard-menu">
                          <summary aria-label="Task options">
                            <Icon name="ellipsis" size={15} />
                          </summary>
                          <div className="kcard-menu-panel">
                            <Link href={`/projects/${projectId}?editTask=${task.id}`}>
                              <Icon name="pencil" size={14} /> Open
                            </Link>
                            {canEdit ? (
                              <>
                                <form action={duplicateTaskAction}>
                                  <input type="hidden" name="project_id" value={projectId} />
                                  <input type="hidden" name="task_id" value={task.id} />
                                  <button type="submit">
                                    <Icon name="copy" size={14} /> Duplicate
                                  </button>
                                </form>
                                <form action={deleteTaskAction}>
                                  <input type="hidden" name="project_id" value={projectId} />
                                  <input type="hidden" name="task_id" value={task.id} />
                                  <button type="submit" className="danger">
                                    <Icon name="trash" size={14} /> Delete
                                  </button>
                                </form>
                              </>
                            ) : null}
                          </div>
                        </details>
                        <h4>{task.title}</h4>
                        <div className="kcard-meta">
                          <span className={`status-pill status-${statusKey(task.priority)}`}>
                            {humanize(task.priority)}
                          </span>
                          {task.owner_name ? (
                            <span className="cell-user" style={{ fontSize: 9.5 }}>
                              <span
                                className="avatar"
                                style={{ width: 22, height: 22, fontSize: 8 }}
                              >
                                {initials(task.owner_name)}
                              </span>
                              {task.owner_name}
                            </span>
                          ) : (
                            <span className="muted small">
                              <Icon name="staff" size={12} /> Unassigned
                            </span>
                          )}
                          {task.due_date ? (
                            <span className="muted small">{formatDate(task.due_date)}</span>
                          ) : null}
                        </div>
                        {task.description ? <div className="kcard-desc">{task.description}</div> : null}
                      </div>
                    </Fragment>
                  ))}
                  {marker(column.key, cards.length)}
                  {canCreate ? (
                    <Link className="add-card-ph" href={`/projects/${projectId}?newTask=${column.key}`}>
                      + Add a card
                    </Link>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}
