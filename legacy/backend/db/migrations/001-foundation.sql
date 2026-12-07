-- RCOMSDEP foundation schema (PRD v0.2, Section 7) + platform support tables.
-- MariaDB 10.4 (XAMPP). Idempotent-ish: every table is CREATE TABLE IF NOT EXISTS.

-- =============================================================================
-- PLATFORM: users
-- =============================================================================
CREATE TABLE IF NOT EXISTS users (
  id                    INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  employee_no           VARCHAR(32)  NOT NULL UNIQUE,
  password_hash         VARCHAR(255) NOT NULL,
  first_name            VARCHAR(100) NOT NULL,
  last_name             VARCHAR(100) NOT NULL,
  work_email            VARCHAR(255) NOT NULL UNIQUE,
  job_title             VARCHAR(200) NOT NULL DEFAULT '',
  department_id         INT NULL,
  manager_id            INT NULL,
  employment_status     ENUM('active', 'suspended', 'deactivated') NOT NULL DEFAULT 'active',
  identity_provider_id  VARCHAR(100) NULL,
  created_at            DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at            DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_department (department_id),
  KEY idx_manager (manager_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =============================================================================
-- PLATFORM: departments (eight operational + one oversight 'Management')
-- =============================================================================
CREATE TABLE IF NOT EXISTS departments (
  id                    INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name                  VARCHAR(200) NOT NULL,
  code                  VARCHAR(20)  NOT NULL UNIQUE,
  head_user_id          INT NULL,
  parent_department_id  INT NULL,
  department_type       ENUM('operational', 'functional', 'oversight') NOT NULL DEFAULT 'operational',
  active                TINYINT(1) NOT NULL DEFAULT 1,
  created_at            DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at            DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =============================================================================
-- PLATFORM: roles & permissions
-- =============================================================================
CREATE TABLE IF NOT EXISTS roles (
  id          INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(100) NOT NULL,
  description VARCHAR(300) NOT NULL DEFAULT '',
  category    ENUM('operational', 'functional', 'oversight', 'platform') NOT NULL DEFAULT 'operational',
  active      TINYINT(1) NOT NULL DEFAULT 1,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS permissions (
  id          INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  resource    VARCHAR(100) NOT NULL,
  action      VARCHAR(50)  NOT NULL,
  scope       VARCHAR(50)  NOT NULL,
  name        VARCHAR(150) NOT NULL,
  description VARCHAR(400) NOT NULL,
  active      TINYINT(1) NOT NULL DEFAULT 1,
  UNIQUE KEY uq_perm (resource, action, scope)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id      INT NOT NULL,
  permission_id INT NOT NULL,
  PRIMARY KEY (role_id, permission_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- User role assignments (multi-role, effective dates)
CREATE TABLE IF NOT EXISTS user_role_assignments (
  id             INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id        INT NOT NULL,
  role_id        INT NOT NULL,
  effective_from DATE  NOT NULL DEFAULT '2000-01-01',
  effective_to   DATE  NULL,
  is_primary     TINYINT(1) NOT NULL DEFAULT 0,
  note           VARCHAR(200) NOT NULL DEFAULT '',
  assigned_by    INT NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_assign (user_id, role_id, effective_from),
  KEY idx_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Scoped grants (HOD of department X, Finance reviewer of module Y, ...)
CREATE TABLE IF NOT EXISTS role_grants (
  id             INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id        INT NOT NULL,
  role_id        INT NOT NULL,
  scope_type     ENUM('department', 'user', 'global') NOT NULL,
  scope_value    VARCHAR(100) NULL,   -- department code/id or user id
  effective_from DATE  NOT NULL DEFAULT '2000-01-01',
  effective_to   DATE  NULL,
  note           VARCHAR(200) NOT NULL DEFAULT '',
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_user (user_id),
  KEY idx_scope (scope_type, scope_value)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Manager / HOD delegations (approve while delegate active)
CREATE TABLE IF NOT EXISTS delegations (
  id                INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  owner_user_id     INT NOT NULL,
  delegate_user_id  INT NOT NULL,
  action_scope      VARCHAR(200) NOT NULL,  -- JSON array of action strings or 'all'
  scope_description VARCHAR(200) NOT NULL DEFAULT '',
  starts_at         DATETIME NOT NULL,
  ends_at           DATETIME NULL,
  revoked           TINYINT(1) NOT NULL DEFAULT 0,
  reason            VARCHAR(200) NOT NULL DEFAULT '',
  created_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_owner (owner_user_id, starts_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =============================================================================
-- PLATFORM: sessions
-- =============================================================================
CREATE TABLE IF NOT EXISTS sessions (
  id          INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id     INT NOT NULL,
  token_hash  CHAR(64) NOT NULL,
  device_name VARCHAR(120) NULL,
  ip_address  VARCHAR(50) NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at  DATETIME NOT NULL,
  last_used_at DATETIME NULL,
  UNIQUE KEY uq_token_hash (token_hash),
  KEY idx_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =============================================================================
-- PLATFORM: reference sequences (unique reference numbers)
-- =============================================================================
CREATE TABLE IF NOT EXISTS reference_sequences (
  id         INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  type       VARCHAR(50) NOT NULL UNIQUE,
  prefix     VARCHAR(20) NOT NULL,
  last_value INT NOT NULL DEFAULT 0,
  zero_pad   INT NOT NULL DEFAULT 4,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =============================================================================
-- PLATFORM: reference data (memo types, ticket categories, classifications, ...)
-- =============================================================================
CREATE TABLE IF NOT EXISTS reference_data (
  id         INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  category   VARCHAR(100) NOT NULL,
  name       VARCHAR(200) NOT NULL,
  value      JSON NOT NULL,
  active     TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_category_name (category, name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =============================================================================
-- PLATFORM: audit events (append-only)
-- =============================================================================
CREATE TABLE IF NOT EXISTS audit_events (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  actor_user_id   INT NULL,
  actor_name      VARCHAR(200) NOT NULL DEFAULT '',
  action          VARCHAR(100) NOT NULL,
  entity          VARCHAR(100) NOT NULL,
  entity_id       VARCHAR(100) NOT NULL,
  before_json     JSON NULL,
  after_json      JSON NULL,
  correlation_id  VARCHAR(64) NULL,
  ip_address      VARCHAR(50) NULL,
  user_agent      VARCHAR(255) NOT NULL DEFAULT '',
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_actor (actor_user_id, created_at),
  KEY idx_entity (entity, entity_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =============================================================================
-- PLATFORM: notifications (in-app notification centre)
-- =============================================================================
CREATE TABLE IF NOT EXISTS notifications (
  id               BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  recipient_user_id INT NOT NULL,
  type             VARCHAR(50) NOT NULL,
  entity           VARCHAR(100) NOT NULL,
  entity_id        VARCHAR(100) NOT NULL,
  title            VARCHAR(200) NOT NULL,
  body             VARCHAR(400) NULL,
  link             VARCHAR(300) NULL,
  read_at          DATETIME NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_recipient (recipient_user_id, created_at),
  KEY idx_unread (recipient_user_id, read_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =============================================================================
-- WORKFLOW ENGINE: definitions (data-driven approval routes)
-- =============================================================================
CREATE TABLE IF NOT EXISTS workflow_definitions (
  id              INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  module          VARCHAR(50)  NOT NULL,
  request_type    VARCHAR(100) NOT NULL,
  name            VARCHAR(200) NOT NULL,
  stages          JSON NOT NULL,
  approver_resolution JSON NOT NULL,
  conditions      JSON NULL,
  sla_hours       INT NULL,
  version         INT NOT NULL DEFAULT 1,
  status          ENUM('draft', 'published') NOT NULL DEFAULT 'draft',
  created_by      INT NOT NULL,
  published_by    INT NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_module (module, request_type, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS workflow_instances (
  id              BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  definition_id   INT NOT NULL,
  module          VARCHAR(50)  NOT NULL,
  request_type    VARCHAR(100) NOT NULL,
  title           VARCHAR(200) NOT NULL DEFAULT '',
  status          ENUM('in_progress', 'completed', 'cancelled', 'rejected') NOT NULL DEFAULT 'in_progress',
  current_stage   INT NOT NULL DEFAULT 0,
  record_kind     VARCHAR(50)  NOT NULL,
  record_id       VARCHAR(100) NOT NULL,
  initiator_id    INT NOT NULL,
  owner_user_id   INT NOT NULL,
  department_id   INT NULL,
  meta            JSON NULL,
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_record (record_kind, record_id),
  KEY idx_assignee (status, owner_user_id, updated_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS workflow_actions (
  id                     BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  instance_id            BIGINT NOT NULL,
  stage                  INT NOT NULL,
  status                 ENUM('pending', 'approved', 'rejected', 'returned', 'forwarded', 'cancelled') NOT NULL,
  assigned_to_user_id    INT NOT NULL,
  acted_by_user_id       INT NULL,
  decision               VARCHAR(30) NULL,
  comment                VARCHAR(400) NOT NULL DEFAULT '',
  acted_at               DATETIME NULL,
  delegation_source_id   INT NULL,
  created_at             DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_instance (instance_id),
  KEY idx_assignee (status, assigned_to_user_id, acted_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =============================================================================
-- MODULE: memos (PRD 4.3)
-- =============================================================================
CREATE TABLE IF NOT EXISTS memos (
  id                INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  memo_reference_no VARCHAR(50) NOT NULL UNIQUE,
  type              VARCHAR(100) NOT NULL,
  subject           VARCHAR(300) NOT NULL,
  body              TEXT NOT NULL,
  status            ENUM('draft', 'submitted', 'returned', 'approved', 'rejected', 'closed') NOT NULL DEFAULT 'draft',
  requester_id      INT NOT NULL,
  department_id     INT NOT NULL,
  current_stage     INT NOT NULL DEFAULT 0,
  version           INT NOT NULL DEFAULT 1,
  submitted_at      DATETIME NULL,
  updated_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS memo_attachments (
  id           INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  memo_id      INT NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  filename     VARCHAR(255) NOT NULL UNIQUE,
  mime_type    VARCHAR(100) NOT NULL,
  size_bytes   INT NOT NULL,
  storage_key  VARCHAR(300) NOT NULL UNIQUE,
  uploaded_by  INT NOT NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_memo (memo_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS memo_recipients (
  id        INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  memo_id   INT NOT NULL,
  user_id   INT NOT NULL,
  role      ENUM('reviewer', 'cc', 'bcc') NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_memo (memo_id),
  UNIQUE KEY uq_memo_user (memo_id, user_id, role)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =============================================================================
-- MODULE: petty cash (PRD 4.5) — monetary values stored as DECIMAL(12,2)
-- =============================================================================
CREATE TABLE IF NOT EXISTS petty_cash_requests (
  id                     INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  reference_no           VARCHAR(50) NOT NULL UNIQUE,
  department_id          INT NOT NULL,
  title                  VARCHAR(300) NOT NULL,
  purpose                VARCHAR(400) NOT NULL DEFAULT '',
  details                TEXT NOT NULL,
  required_by            DATE NULL,
  total_amount           DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  status                 ENUM('draft', 'submitted', 'pending_hod', 'returned', 'rejected', 'pending_finance', 'approved', 'disbursed', 'closed') NOT NULL DEFAULT 'draft',
  requester_id           INT NOT NULL,
  hod_id                 INT NULL,
  finance_id             INT NULL,
  payment_recorder_id    INT NULL,
  attachment_key         VARCHAR(300) NULL,
  submitted_at           DATETIME NULL,
  decided_at             DATETIME NULL,
  disbursed_at           DATETIME NULL,
  updated_at             DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at             DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS petty_cash_line_items (
  id            INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  request_id    INT NOT NULL,
  description   VARCHAR(300) NOT NULL,
  quantity      DECIMAL(12,2) NOT NULL DEFAULT 1,
  unit_price    DECIMAL(12,2) NOT NULL DEFAULT 0,
  line_total    DECIMAL(12,2) NOT NULL DEFAULT 0,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_request (request_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =============================================================================
-- MODULE: stores (PRD 4.10)
-- =============================================================================
CREATE TABLE IF NOT EXISTS stores_items (
  id           INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  item_code    VARCHAR(50) NOT NULL UNIQUE,
  description  VARCHAR(300) NOT NULL DEFAULT '',
  unit         VARCHAR(50) NOT NULL DEFAULT 'Each',
  category     VARCHAR(100) NOT NULL DEFAULT '',
  active       TINYINT(1) NOT NULL DEFAULT 1,
  reorder_level INT NULL,
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS stock_movements (
  id             BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  movement_type  ENUM('opening_stock', 'receipt', 'issue', 'reservation', 'release', 'adjustment') NOT NULL,
  item_id        INT NOT NULL,
  quantity       DECIMAL(12,2) NOT NULL,
  request_id     INT NULL,
  record_kind    VARCHAR(50) NULL,
  actor_user_id  INT NULL,
  reason         VARCHAR(200) NOT NULL DEFAULT '',
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_item (item_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS stores_requests (
  id              INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  reference_no    VARCHAR(50) NOT NULL UNIQUE,
  requester_id    INT NOT NULL,
  item_id         INT NOT NULL,
  quantity        DECIMAL(12,2) NOT NULL,
  purpose         VARCHAR(400) NOT NULL DEFAULT '',
  required_by     DATE NULL,
  status          ENUM('draft','submitted','approved','reserved','partially_fulfilled','fulfilled','rejected','shortage','closed') NOT NULL DEFAULT 'draft',
  fulfilled_quantity DECIMAL(12,2) NOT NULL DEFAULT 0,
  issued_by       INT NULL,
  rejected_reason VARCHAR(200) NOT NULL DEFAULT '',
  created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  submitted_at    DATETIME NULL,
  decided_at      DATETIME NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =============================================================================
-- MODULE: procurement (PRD 4.10.1)
-- =============================================================================
CREATE TABLE IF NOT EXISTS procurement_suppliers (
  id         INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name       VARCHAR(200) NOT NULL UNIQUE,
  email      VARCHAR(200) NOT NULL DEFAULT '',
  phone      VARCHAR(50) NOT NULL DEFAULT '',
  notes      VARCHAR(400) NOT NULL DEFAULT '',
  active     TINYINT(1) NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS procurement_tasks (
  id               INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  reference_no     VARCHAR(50) NOT NULL UNIQUE,
  task_type        ENUM('sourcing','purchase','stock_shortage') NOT NULL DEFAULT 'sourcing',
  linked_stores_request_id INT NULL,
  linked_memo_id  INT NULL,
  item_or_service  VARCHAR(300) NOT NULL,
  quantity         DECIMAL(12,2) NULL,
  specification    TEXT NOT NULL DEFAULT '',
  supplier_id      INT NULL,
  quoted_amount    DECIMAL(12,2) NULL,
  estimated_cost   DECIMAL(12,2) NULL,
  procurement_status ENUM('raised','quoted','approved','ordered','delivered','closed','rejected') NOT NULL DEFAULT 'raised',
  created_by       INT NOT NULL,
  approved_by      INT NULL,
  delivery_date    DATE NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_linked (linked_stores_request_id),
  KEY idx_memo (linked_memo_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS procurement_quotations (
  id                 INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  task_id            INT NOT NULL,
  supplier_id        INT NOT NULL,
  quotation_reference VARCHAR(100) NOT NULL DEFAULT '',
  quoted_amount      DECIMAL(12,2) NULL,
  received_at        DATETIME NOT NULL,
  received_by        INT NOT NULL,
  notes              TEXT NOT NULL DEFAULT '',
  KEY idx_task (task_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS procurement_purchase_orders (
  id                 INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  task_id            INT NOT NULL,
  purchase_reference VARCHAR(100) NOT NULL UNIQUE DEFAULT '',
  supplier_id        INT NOT NULL,
  amount             DECIMAL(12,2) NULL,
  status             ENUM('ordered','delivered','closed') NOT NULL DEFAULT 'ordered',
  ordered_by         INT NULL,
  ordered_at         DATETIME NULL,
  delivered_at       DATETIME NULL,
  delivery_tracking  VARCHAR(200) NOT NULL DEFAULT '',
  KEY idx_task (task_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =============================================================================
-- MODULE: correspondence (PRD 4.4)
-- =============================================================================
CREATE TABLE IF NOT EXISTS correspondence_records (
  id                  INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  reference_no        VARCHAR(50) NOT NULL UNIQUE,
  direction           ENUM('incoming','outgoing') NOT NULL,
  status              ENUM('registered','assigned','received','in_progress','responded','dispatched','closed','archived') NOT NULL DEFAULT 'registered',
  priority            ENUM('normal','high','low') NOT NULL DEFAULT 'normal',
  classification      ENUM('public','internal','confidential') NOT NULL DEFAULT 'public',
  sender_organization VARCHAR(200) NOT NULL DEFAULT '',
  sender_contact      VARCHAR(200) NOT NULL DEFAULT '',
  subject             VARCHAR(300) NOT NULL DEFAULT '',
  description         TEXT NOT NULL DEFAULT '',
  recipient_organization VARCHAR(200) NOT NULL DEFAULT '',
  recipient_email       VARCHAR(200) NOT NULL DEFAULT '',
  cc_emails             JSON NOT NULL DEFAULT '[]',
  bcc_emails            JSON NOT NULL DEFAULT '[]',
  destination_department_id INT NULL,
  assigned_to_user_id   INT NULL,
  scanned_filename      VARCHAR(255) NOT NULL DEFAULT '',
  scanned_storage_key   VARCHAR(300) NOT NULL DEFAULT '',
  parent_reference_no   VARCHAR(50) NOT NULL DEFAULT '',
  created_at            DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  received_at           DATETIME NULL,
  assigned_at           DATETIME NULL,
  dispatched_at         DATETIME NULL,
  KEY idx_direction (direction, status),
  KEY idx_department (destination_department_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =============================================================================
-- MODULE: helpdesk (PRD 4.6)
-- =============================================================================
CREATE TABLE IF NOT EXISTS helpdesk_tickets (
  id             INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  ticket_no      VARCHAR(50) NOT NULL UNIQUE,
  requester_id   INT NOT NULL,
  category       VARCHAR(100) NOT NULL,
  subject        VARCHAR(300) NOT NULL,
  description    TEXT NOT NULL DEFAULT '',
  impact         VARCHAR(50) NOT NULL DEFAULT '',
  urgency        VARCHAR(50) NOT NULL DEFAULT '',
  priority       ENUM('low','normal','high','urgent') NOT NULL DEFAULT 'normal',
  assignee_user_id INT NULL,
  status         ENUM('new','assigned','in_progress','waiting_for_user','resolved','closed','reopened') NOT NULL DEFAULT 'new',
  internal_notes TEXT NOT NULL DEFAULT '',
  resolution     VARCHAR(500) NOT NULL DEFAULT '',
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  assigned_at    DATETIME NULL,
  resolved_at    DATETIME NULL,
  KEY idx_requester (requester_id, created_at),
  KEY idx_assignee (assignee_user_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =============================================================================
-- MODULE: leave (PRD 4.7) — balances tracked via LeaveBalance (configurable policy)
-- =============================================================================
CREATE TABLE IF NOT EXISTS leave_requests (
  id            INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  reference_no  VARCHAR(50) NOT NULL UNIQUE,
  requester_id  INT NOT NULL,
  leave_type    VARCHAR(100) NOT NULL,
  start_date    DATE NOT NULL,
  end_date      DATE NOT NULL,
  reason        VARCHAR(400) NOT NULL DEFAULT '',
  status        ENUM('draft','submitted','approved','rejected','cancelled') NOT NULL DEFAULT 'draft',
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  submitted_at  DATETIME NULL,
  decided_at    DATETIME NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =============================================================================
-- MODULE: documents (PRD 4.8) — files live in object storage; metadata here
-- =============================================================================
CREATE TABLE IF NOT EXISTS document_folders (
  id               INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  parent_folder_id INT NULL,
  name             VARCHAR(200) NOT NULL,
  owner_user_id    INT NOT NULL,
  department_id    INT NOT NULL,
  created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS documents (
  id            INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  title         VARCHAR(300) NOT NULL,
  filename      VARCHAR(255) NOT NULL UNIQUE,
  storage_key   VARCHAR(300) NOT NULL UNIQUE,
  mime_type     VARCHAR(100) NOT NULL,
  size_bytes    INT NOT NULL DEFAULT 0,
  owner_user_id INT NOT NULL,
  department_id INT NOT NULL,
  classification ENUM('public','internal','confidential') NOT NULL DEFAULT 'internal',
  folder_id     INT NULL,
  version_number INT NOT NULL DEFAULT 1,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_owner (owner_user_id),
  KEY idx_department (department_id, folder_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS document_versions (
  id             BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  document_id    INT NOT NULL,
  version_number INT NOT NULL,
  storage_key    VARCHAR(300) NOT NULL UNIQUE,
  filename       VARCHAR(255) NOT NULL,
  size_bytes     INT NOT NULL DEFAULT 0,
  created_by     INT NOT NULL,
  created_at     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_doc_version (document_id, version_number)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS document_permissions (
  id          INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  document_id INT NOT NULL,
  user_id     INT NULL,
  role_id     INT NULL,
  level       ENUM('view','edit','manage') NOT NULL,
  granted_by  INT NOT NULL,
  granted_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at  DATETIME NULL,
  KEY idx_doc (document_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS document_comments (
  id            BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  document_id   INT NOT NULL,
  author_user_id INT NOT NULL,
  body          TEXT NOT NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =============================================================================
-- MODULE: Staff Hub (PRD 4.9)
-- =============================================================================
CREATE TABLE IF NOT EXISTS posts (
  id                BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  author_user_id    INT NOT NULL,
  title             VARCHAR(300) NOT NULL,
  body              TEXT NOT NULL,
  category          ENUM('announcement','discussion','training') NOT NULL DEFAULT 'discussion',
  is_pinned         TINYINT(1) NOT NULL DEFAULT 0,
  is_official       TINYINT(1) NOT NULL DEFAULT 0,
  organization_wide TINYINT(1) NOT NULL DEFAULT 0,
  department_scope_id INT NULL,
  created_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_author (author_user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS post_comments (
  id            BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  post_id       BIGINT NOT NULL,
  author_user_id INT NOT NULL,
  body          TEXT NOT NULL,
  created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY idx_post (post_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- =============================================================================
-- MODULE: HRIS / appraisals (PRD 4.11)
-- =============================================================================
CREATE TABLE IF NOT EXISTS appraisal_cycles (
  id          INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(200) NOT NULL,
  status      ENUM('open','calibrating','closed') NOT NULL DEFAULT 'open',
  department_id INT NULL,
  opens_at    DATETIME NOT NULL,
  closes_at   DATETIME NOT NULL,
  created_by  INT NOT NULL,
  created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS appraisal_assessments (
  id             INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  cycle_id       INT NOT NULL,
  employee_id    INT NOT NULL,
  assessment_type ENUM('self','manager') NOT NULL,
  assessments    JSON NOT NULL,
  comments       TEXT NOT NULL DEFAULT '',
  submitted_at   DATETIME NOT NULL,
  submitted_by   INT NOT NULL,
  UNIQUE KEY uq_cycle_emp_type (cycle_id, employee_id, assessment_type),
  KEY idx_cycle (cycle_id, employee_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS appraisal_calibrations (
  id          INT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  cycle_id    INT NOT NULL,
  employee_id INT NOT NULL,
  outcome     VARCHAR(100) NOT NULL DEFAULT '',
  calibrated_by INT NULL,
  calibrated_at DATETIME NULL,
  notes       TEXT NOT NULL DEFAULT '',
  KEY idx_cycle (cycle_id, employee_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
