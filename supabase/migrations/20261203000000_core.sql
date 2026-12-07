-- RCOMSDEP core schema for Supabase (Postgres).
-- Covers: auth profiles, departments, RBAC, workflow engine, memos,
-- notifications, audit, reference data, projects and Kanban tasks.
-- Run this in the Supabase SQL editor (or `supabase db push`).

-- ---------------------------------------------------------------------------
-- Core organisation tables
-- ---------------------------------------------------------------------------
create table if not exists public.departments (
  id serial primary key,
  name text not null,
  code text not null unique,
  head_user_id uuid,
  parent_department_id integer references public.departments (id) on delete set null,
  department_type text not null default 'operational'
    check (department_type in ('operational', 'functional', 'oversight')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- One row per Supabase Auth user. The id is auth.users.id.
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  employee_no text not null unique,
  first_name text not null,
  last_name text not null,
  work_email text not null unique,
  job_title text not null default '',
  department_id integer references public.departments (id) on delete set null,
  manager_id uuid references public.profiles (id) on delete set null,
  employment_status text not null default 'active'
    check (employment_status in ('active', 'suspended', 'deactivated')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.departments
  drop constraint if exists departments_head_user_id_fkey;
alter table public.departments
  add constraint departments_head_user_id_fkey
  foreign key (head_user_id) references public.profiles (id) on delete set null;

create table if not exists public.roles (
  id serial primary key,
  name text not null unique,
  description text not null default '',
  category text not null default 'operational'
    check (category in ('operational', 'functional', 'oversight', 'platform')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.permissions (
  id serial primary key,
  resource text not null,
  action text not null,
  scope text not null default 'module',
  name text not null default '',
  description text not null default '',
  active boolean not null default true,
  unique (resource, action, scope)
);

create table if not exists public.role_permissions (
  role_id integer not null references public.roles (id) on delete cascade,
  permission_id integer not null references public.permissions (id) on delete cascade,
  primary key (role_id, permission_id)
);

-- A user can hold a role globally (department_id null) or scoped to a department.
create table if not exists public.user_roles (
  id bigserial primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role_id integer not null references public.roles (id) on delete cascade,
  department_id integer references public.departments (id) on delete cascade,
  is_primary boolean not null default false,
  effective_from date not null default '2000-01-01',
  effective_to date,
  created_at timestamptz not null default now()
);

create unique index if not exists user_roles_unique_scope
  on public.user_roles (user_id, role_id, coalesce(department_id, 0));

create table if not exists public.delegations (
  id bigserial primary key,
  owner_user_id uuid not null references public.profiles (id) on delete cascade,
  delegate_user_id uuid not null references public.profiles (id) on delete cascade,
  action_scope jsonb not null default '["all"]'::jsonb,
  scope_description text not null default '',
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  revoked boolean not null default false,
  reason text not null default '',
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Reference data and sequences
-- ---------------------------------------------------------------------------
create table if not exists public.reference_sequences (
  type text primary key,
  prefix text not null,
  last_value integer not null default 0,
  zero_pad integer not null default 4,
  updated_at timestamptz not null default now()
);

create table if not exists public.reference_data (
  id serial primary key,
  category text not null,
  name text not null,
  value jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (category, name)
);

-- ---------------------------------------------------------------------------
-- Audit + notifications
-- ---------------------------------------------------------------------------
create table if not exists public.audit_events (
  id bigserial primary key,
  actor_user_id uuid references public.profiles (id) on delete set null,
  actor_name text not null default '',
  action text not null,
  entity text not null,
  entity_id text not null,
  before_json jsonb,
  after_json jsonb,
  correlation_id text,
  ip_address text,
  user_agent text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id bigserial primary key,
  recipient_user_id uuid not null references public.profiles (id) on delete cascade,
  type text not null,
  entity text not null,
  entity_id text not null,
  title text not null,
  body text,
  link text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists notifications_recipient_idx
  on public.notifications (recipient_user_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Workflow engine
-- ---------------------------------------------------------------------------
create table if not exists public.workflow_definitions (
  id serial primary key,
  module text not null,
  request_type text not null,
  name text not null,
  stages jsonb not null default '[]'::jsonb,
  approver_resolution jsonb not null default '[]'::jsonb,
  conditions jsonb,
  sla_hours integer,
  version integer not null default 1,
  status text not null default 'draft' check (status in ('draft', 'published')),
  created_by uuid references public.profiles (id) on delete set null,
  published_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists workflow_def_lookup_idx
  on public.workflow_definitions (module, request_type, status, version desc);

create table if not exists public.workflow_instances (
  id bigserial primary key,
  definition_id integer not null references public.workflow_definitions (id),
  module text not null,
  request_type text not null,
  title text not null default '',
  status text not null default 'in_progress'
    check (status in ('in_progress', 'completed', 'cancelled', 'rejected')),
  current_stage integer not null default 0,
  record_kind text not null,
  record_id text not null,
  initiator_id uuid not null references public.profiles (id),
  owner_user_id uuid not null references public.profiles (id),
  department_id integer references public.departments (id) on delete set null,
  meta jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists workflow_instances_record_idx
  on public.workflow_instances (record_kind, record_id);
create index if not exists workflow_instances_owner_idx
  on public.workflow_instances (status, owner_user_id, updated_at desc);

create table if not exists public.workflow_actions (
  id bigserial primary key,
  instance_id bigint not null references public.workflow_instances (id) on delete cascade,
  stage integer not null,
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'returned', 'forwarded', 'cancelled')),
  assigned_to_user_id uuid not null references public.profiles (id),
  acted_by_user_id uuid references public.profiles (id),
  decision text,
  comment text not null default '',
  acted_at timestamptz,
  delegation_source_id bigint references public.delegations (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists workflow_actions_instance_idx
  on public.workflow_actions (instance_id, stage);
create index if not exists workflow_actions_assignee_idx
  on public.workflow_actions (status, assigned_to_user_id, created_at);

-- ---------------------------------------------------------------------------
-- Memos
-- ---------------------------------------------------------------------------
create table if not exists public.memos (
  id serial primary key,
  memo_reference_no text not null unique,
  type text not null,
  subject text not null,
  body text not null default '',
  status text not null default 'draft'
    check (status in ('draft', 'submitted', 'returned', 'approved', 'rejected', 'closed')),
  requester_id uuid not null references public.profiles (id),
  department_id integer not null references public.departments (id),
  current_stage integer not null default 0,
  version integer not null default 1,
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists memos_requester_idx on public.memos (requester_id, created_at desc);
create index if not exists memos_department_idx on public.memos (department_id, created_at desc);

create table if not exists public.memo_recipients (
  id bigserial primary key,
  memo_id integer not null references public.memos (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (role in ('reviewer', 'cc', 'bcc')),
  created_at timestamptz not null default now(),
  unique (memo_id, user_id, role)
);

create table if not exists public.memo_attachments (
  id bigserial primary key,
  memo_id integer not null references public.memos (id) on delete cascade,
  original_name text not null,
  filename text not null unique,
  mime_type text not null default 'application/octet-stream',
  size_bytes integer not null default 0,
  storage_key text not null unique,
  uploaded_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Projects / Kanban
-- ---------------------------------------------------------------------------
create table if not exists public.projects (
  id serial primary key,
  reference_no text not null unique,
  name text not null,
  description text not null default '',
  status text not null default 'planning'
    check (status in ('planning', 'active', 'on_hold', 'completed', 'cancelled')),
  owner_user_id uuid not null references public.profiles (id),
  department_id integer references public.departments (id) on delete set null,
  start_date date,
  end_date date,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.project_tasks (
  id serial primary key,
  project_id integer not null references public.projects (id) on delete cascade,
  title text not null,
  description text not null default '',
  status text not null default 'todo'
    check (status in ('todo', 'in_progress', 'in_review', 'done', 'cancelled')),
  owner_user_id uuid references public.profiles (id) on delete set null,
  priority text not null default 'normal'
    check (priority in ('low', 'normal', 'high', 'urgent')),
  due_date date,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists project_tasks_board_idx
  on public.project_tasks (project_id, status, position, id);

-- ---------------------------------------------------------------------------
-- Helper functions (security definer so RLS policies can call them safely)
-- ---------------------------------------------------------------------------
create or replace function public.has_role(p_role text, p_user uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    where ur.user_id = p_user
      and r.name = p_role
      and r.active = true
      and (ur.effective_from is null or ur.effective_from <= current_date)
      and (ur.effective_to is null or ur.effective_to >= current_date)
  );
$$;

create or replace function public.has_permission(
  p_resource text,
  p_action text,
  p_user uuid default auth.uid()
)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    join public.role_permissions rp on rp.role_id = r.id
    join public.permissions p on p.id = rp.permission_id
    where ur.user_id = p_user
      and r.active = true
      and p.active = true
      and p.resource = p_resource
      and p.action = p_action
      and (ur.effective_from is null or ur.effective_from <= current_date)
      and (ur.effective_to is null or ur.effective_to >= current_date)
  );
$$;

create or replace function public.is_admin(p_user uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.has_role('SystemAdministrator', p_user)
      or public.has_role('Admin', p_user);
$$;

create or replace function public.has_global_scope(p_user uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.has_role('SystemAdministrator', p_user)
      or public.has_role('Management', p_user);
$$;

create or replace function public.department_scope(p_user uuid default auth.uid())
returns setof integer
language sql
stable
security definer
set search_path = public
as $$
  select distinct scope.department_id
  from (
    select department_id
    from public.profiles
    where id = p_user and department_id is not null
    union
    select department_id
    from public.user_roles
    where user_id = p_user
      and department_id is not null
      and (effective_from is null or effective_from <= current_date)
      and (effective_to is null or effective_to >= current_date)
  ) as scope
  where scope.department_id is not null;
$$;

-- Workflow helpers. These are security-definer so RLS policies can check the
-- companion table without recursing into its own policies (workflow_instances
-- and workflow_actions reference each other).
create or replace function public.is_assigned_approver(p_instance bigint, p_user uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.workflow_actions
    where instance_id = p_instance
      and assigned_to_user_id = p_user
  );
$$;

create or replace function public.workflow_is_initiator_or_owner(p_instance bigint, p_user uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.workflow_instances
    where id = p_instance
      and (initiator_id = p_user or owner_user_id = p_user)
  );
$$;

create or replace function public.memo_assigned_approver(p_memo_id text, p_user uuid default auth.uid())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.workflow_actions a
    join public.workflow_instances w on w.id = a.instance_id
    where w.record_kind = 'memo'
      and w.record_id = p_memo_id
      and a.assigned_to_user_id = p_user
  );
$$;

-- Atomic reference numbers: MEM-2026-0001
create or replace function public.next_reference(p_type text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prefix text;
  v_next integer;
  v_pad integer;
begin
  update public.reference_sequences
     set last_value = last_value + 1,
         updated_at = now()
   where type = p_type
  returning prefix, last_value, zero_pad
       into v_prefix, v_next, v_pad;

  if v_prefix is null then
    raise exception 'Unknown reference type: %', p_type;
  end if;

  return v_prefix || '-' || to_char(now() at time zone 'UTC', 'YYYY') || '-'
         || lpad(v_next::text, v_pad, '0');
end;
$$;

-- Keep updated_at fresh.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- Create a profile whenever a Supabase Auth user is created. Seed data can
-- override department, employee number and manager afterwards.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, employee_no, first_name, last_name, work_email, job_title)
  values (
    new.id,
    coalesce(
      nullif(new.raw_user_meta_data ->> 'employee_no', ''),
      'USR-' || substr(new.id::text, 1, 8)
    ),
    coalesce(nullif(new.raw_user_meta_data ->> 'first_name', ''), split_part(coalesce(new.email, 'user'), '@', 1)),
    coalesce(new.raw_user_meta_data ->> 'last_name', ''),
    coalesce(new.email, new.id::text || '@local'),
    coalesce(new.raw_user_meta_data ->> 'job_title', '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- updated_at triggers
-- ---------------------------------------------------------------------------
drop trigger if exists departments_touch on public.departments;
create trigger departments_touch before update on public.departments
  for each row execute function public.set_updated_at();

drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before update on public.profiles
  for each row execute function public.set_updated_at();

drop trigger if exists memos_touch on public.memos;
create trigger memos_touch before update on public.memos
  for each row execute function public.set_updated_at();

drop trigger if exists projects_touch on public.projects;
create trigger projects_touch before update on public.projects
  for each row execute function public.set_updated_at();

drop trigger if exists project_tasks_touch on public.project_tasks;
create trigger project_tasks_touch before update on public.project_tasks
  for each row execute function public.set_updated_at();

drop trigger if exists workflow_instances_touch on public.workflow_instances;
create trigger workflow_instances_touch before update on public.workflow_instances
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- The app performs authorised writes with the service role; these policies
-- are the safety net for any direct anon/authenticated client access.
-- ---------------------------------------------------------------------------
alter table public.departments enable row level security;
alter table public.profiles enable row level security;
alter table public.roles enable row level security;
alter table public.permissions enable row level security;
alter table public.role_permissions enable row level security;
alter table public.user_roles enable row level security;
alter table public.delegations enable row level security;
alter table public.reference_sequences enable row level security;
alter table public.reference_data enable row level security;
alter table public.audit_events enable row level security;
alter table public.notifications enable row level security;
alter table public.workflow_definitions enable row level security;
alter table public.workflow_instances enable row level security;
alter table public.workflow_actions enable row level security;
alter table public.memos enable row level security;
alter table public.memo_recipients enable row level security;
alter table public.memo_attachments enable row level security;
alter table public.projects enable row level security;
alter table public.project_tasks enable row level security;

-- Read-only organisation data for signed-in users.
drop policy if exists departments_read on public.departments;
create policy departments_read on public.departments for select to authenticated using (true);
drop policy if exists departments_admin on public.departments;
create policy departments_admin on public.departments for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated using (true);
-- Profiles are written by the service role (admin actions and the auth trigger).
-- Do not grant self-updates: department, manager and employment status are
-- authorization inputs and must not be client-editable.
drop policy if exists profiles_update_own on public.profiles;
drop policy if exists profiles_admin on public.profiles;
create policy profiles_admin on public.profiles for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists roles_read on public.roles;
create policy roles_read on public.roles for select to authenticated using (true);
drop policy if exists roles_admin on public.roles;
create policy roles_admin on public.roles for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists permissions_read on public.permissions;
create policy permissions_read on public.permissions for select to authenticated using (true);
drop policy if exists permissions_admin on public.permissions;
create policy permissions_admin on public.permissions for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists role_permissions_read on public.role_permissions;
create policy role_permissions_read on public.role_permissions for select to authenticated using (true);
drop policy if exists role_permissions_admin on public.role_permissions;
create policy role_permissions_admin on public.role_permissions for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists user_roles_read on public.user_roles;
create policy user_roles_read on public.user_roles for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
drop policy if exists user_roles_admin on public.user_roles;
create policy user_roles_admin on public.user_roles for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists delegations_read on public.delegations;
create policy delegations_read on public.delegations for select to authenticated
  using (owner_user_id = auth.uid() or delegate_user_id = auth.uid() or public.is_admin());
drop policy if exists delegations_admin on public.delegations;
create policy delegations_admin on public.delegations for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists reference_data_read on public.reference_data;
create policy reference_data_read on public.reference_data for select to authenticated using (true);
drop policy if exists reference_data_admin on public.reference_data;
create policy reference_data_admin on public.reference_data for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists reference_sequences_read on public.reference_sequences;
create policy reference_sequences_read on public.reference_sequences for select to authenticated using (true);
drop policy if exists reference_sequences_admin on public.reference_sequences;
create policy reference_sequences_admin on public.reference_sequences for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Audit is append-only and read by permitted roles.
drop policy if exists audit_read on public.audit_events;
create policy audit_read on public.audit_events for select to authenticated
  using (public.has_permission('audit', 'view'));

-- Notifications belong to their recipient.
drop policy if exists notifications_read on public.notifications;
create policy notifications_read on public.notifications for select to authenticated
  using (recipient_user_id = auth.uid());
drop policy if exists notifications_update on public.notifications;
create policy notifications_update on public.notifications for update to authenticated
  using (recipient_user_id = auth.uid()) with check (recipient_user_id = auth.uid());

-- Workflow visibility.
drop policy if exists workflow_definitions_read on public.workflow_definitions;
create policy workflow_definitions_read on public.workflow_definitions for select to authenticated using (true);

drop policy if exists workflow_instances_read on public.workflow_instances;
create policy workflow_instances_read on public.workflow_instances for select to authenticated
  using (
    initiator_id = auth.uid()
    or owner_user_id = auth.uid()
    or public.is_admin()
    or public.is_assigned_approver(id)
  );

drop policy if exists workflow_actions_read on public.workflow_actions;
create policy workflow_actions_read on public.workflow_actions for select to authenticated
  using (
    assigned_to_user_id = auth.uid()
    or acted_by_user_id = auth.uid()
    or public.is_admin()
    or public.workflow_is_initiator_or_owner(instance_id)
  );

-- Memos: requester, department scope, assigned approver, or memo manager.
drop policy if exists memos_read on public.memos;
create policy memos_read on public.memos for select to authenticated
  using (
    requester_id = auth.uid()
    or public.has_permission('memos', 'manage')
    or (
      public.has_permission('memos', 'read')
      and (
        public.has_global_scope()
        or department_id in (select public.department_scope())
        or public.memo_assigned_approver(memos.id::text)
      )
    )
  );

drop policy if exists memos_insert on public.memos;
create policy memos_insert on public.memos for insert to authenticated
  with check (
    requester_id = auth.uid()
    and status = 'draft'
    and public.has_permission('memos', 'create')
    and (
      public.has_global_scope()
      or department_id in (select public.department_scope())
    )
  );

drop policy if exists memos_update on public.memos;
create policy memos_update on public.memos for update to authenticated
  using (
    (requester_id = auth.uid() and status in ('draft', 'returned'))
    or public.has_permission('memos', 'manage')
  )
  with check (
    (requester_id = auth.uid() and status in ('draft', 'returned'))
    or public.has_permission('memos', 'manage')
  );

drop policy if exists memo_recipients_read on public.memo_recipients;
create policy memo_recipients_read on public.memo_recipients for select to authenticated
  using (exists (select 1 from public.memos m where m.id = memo_recipients.memo_id));

drop policy if exists memo_recipients_insert on public.memo_recipients;
create policy memo_recipients_insert on public.memo_recipients for insert to authenticated
  with check (exists (select 1 from public.memos m where m.id = memo_recipients.memo_id and m.requester_id = auth.uid()));

drop policy if exists memo_attachments_read on public.memo_attachments;
create policy memo_attachments_read on public.memo_attachments for select to authenticated
  using (exists (select 1 from public.memos m where m.id = memo_attachments.memo_id));

-- Projects: module permission gate + department scope.
drop policy if exists projects_read on public.projects;
create policy projects_read on public.projects for select to authenticated
  using (
    public.has_permission('projects', 'view')
    and (
      public.has_global_scope()
      or department_id in (select public.department_scope())
      or owner_user_id = auth.uid()
    )
  );

drop policy if exists projects_insert on public.projects;
create policy projects_insert on public.projects for insert to authenticated
  with check (
    public.has_permission('projects', 'create')
    and owner_user_id = auth.uid()
    and (
      public.has_global_scope()
      or department_id in (select public.department_scope())
    )
  );

drop policy if exists projects_update on public.projects;
create policy projects_update on public.projects for update to authenticated
  using (
    public.has_permission('projects', 'edit')
    and (
      public.has_global_scope()
      or department_id in (select public.department_scope())
      or owner_user_id = auth.uid()
    )
  )
  with check (
    public.has_permission('projects', 'edit')
    and (
      public.has_global_scope()
      or department_id in (select public.department_scope())
      or owner_user_id = auth.uid()
    )
  );

drop policy if exists project_tasks_read on public.project_tasks;
create policy project_tasks_read on public.project_tasks for select to authenticated
  using (exists (select 1 from public.projects p where p.id = project_tasks.project_id));

drop policy if exists project_tasks_write on public.project_tasks;
create policy project_tasks_write on public.project_tasks for all to authenticated
  using (
    public.has_permission('projects', 'edit')
    and exists (select 1 from public.projects p where p.id = project_tasks.project_id)
  )
  with check (
    public.has_permission('projects', 'edit')
    and exists (select 1 from public.projects p where p.id = project_tasks.project_id)
  );

-- ---------------------------------------------------------------------------
-- Function grants
-- ---------------------------------------------------------------------------
revoke execute on function public.has_role(text, uuid) from public, anon;
revoke execute on function public.has_permission(text, text, uuid) from public, anon;
revoke execute on function public.is_admin(uuid) from public, anon;
revoke execute on function public.has_global_scope(uuid) from public, anon;
revoke execute on function public.department_scope(uuid) from public, anon;
revoke execute on function public.next_reference(text) from public, anon, authenticated;
revoke execute on function public.is_assigned_approver(bigint, uuid) from public, anon;
revoke execute on function public.workflow_is_initiator_or_owner(bigint, uuid) from public, anon;
revoke execute on function public.memo_assigned_approver(text, uuid) from public, anon;

grant execute on function public.has_role(text, uuid) to authenticated, service_role;
grant execute on function public.has_permission(text, text, uuid) to authenticated, service_role;
grant execute on function public.is_admin(uuid) to authenticated, service_role;
grant execute on function public.has_global_scope(uuid) to authenticated, service_role;
grant execute on function public.department_scope(uuid) to authenticated, service_role;
grant execute on function public.next_reference(text) to service_role;
grant execute on function public.is_assigned_approver(bigint, uuid) to authenticated, service_role;
grant execute on function public.workflow_is_initiator_or_owner(bigint, uuid) to authenticated, service_role;
grant execute on function public.memo_assigned_approver(text, uuid) to authenticated, service_role;
