-- RCOMSDEP migration 006: projects & project_tasks (Kanban board)
-- Status: projects 'planning' | 'active' | 'on_hold' | 'completed' | 'cancelled'.
-- Board columns (default order): todo | in_progress | in_review | done | cancelled.
-- position INT is the within-column display order, renumbered on move.

CREATE TABLE IF NOT EXISTS projects (
  id              INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  reference_no    VARCHAR(50) NOT NULL UNIQUE,
  name            VARCHAR(200) NOT NULL DEFAULT '',
  description     TEXT NOT NULL DEFAULT '',
  status          ENUM('planning','active','on_hold','completed','cancelled') NOT NULL DEFAULT 'planning',
  department_id   INT NULL,
  owner_user_id   INT NOT NULL DEFAULT 0,
  start_date      DATE NULL,
  end_date        DATE NULL,
  archived        TINYINT(1) NOT NULL DEFAULT 0,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_dept_status (department_id, archived, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS project_tasks (
  id              INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  project_id      INT NOT NULL,
  title           VARCHAR(300) NOT NULL DEFAULT '',
  description     TEXT NOT NULL DEFAULT '',
  status          ENUM('todo','in_progress','in_review','done','cancelled') NOT NULL DEFAULT 'todo',
  owner_user_id   INT NOT NULL DEFAULT 0,
  priority        ENUM('low','normal','high','urgent') NOT NULL DEFAULT 'normal',
  due_date        DATE NULL,
  position        INT NOT NULL DEFAULT 0,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_project_status_pos (project_id, status, position),
  KEY idx_project_status (project_id, status),
  KEY idx_project_due (project_id, status, due_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
