-- Phase-2 modules. Idempotent. Apply after 20261203000000_core.sql.
-- App enforces permissions + scope server-side (service-role); RLS is defense-in-depth.
-- Every table has a status workflow column + created_by + timestamps.

-- ---------------------------------------------------------------- Helpdesk
create table if not exists public.helpdesk_tickets (
  id bigserial primary key,
  reference_no text not null unique,
  subject text not null,
  body text not null default '',
  category text not null default 'General',
  priority text not null default 'normal'
    check (priority in ('low', 'normal', 'high', 'urgent')),
  status text not null default 'open'
    check (status in ('open', 'in_progress', 'waiting', 'resolved', 'closed')),
  requester_id uuid not null references public.profiles (id),
  assigned_to uuid references public.profiles (id) on delete set null,
  department_id integer references public.departments (id) on delete set null,
  resolution_note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists helpdesk_tickets_status_idx on public.helpdesk_tickets (status, created_at desc);
create index if not exists helpdesk_tickets_requester_idx on public.helpdesk_tickets (requester_id);
create table if not exists public.helpdesk_comments (
  id bigserial primary key,
  ticket_id bigint not null references public.helpdesk_tickets (id) on delete cascade,
  author_id uuid not null references public.profiles (id),
  body text not null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- Leave
create table if not exists public.leave_requests (
  id bigserial primary key,
  reference_no text not null unique,
  user_id uuid not null references public.profiles (id),
  department_id integer references public.departments (id) on delete set null,
  leave_type text not null default 'annual'
    check (leave_type in ('annual', 'sick', 'maternity', 'unpaid', 'other')),
  start_date date not null,
  end_date date not null,
  days numeric(6,2) not null default 1,
  reason text not null default '',
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  approver_id uuid references public.profiles (id) on delete set null,
  decision_note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists leave_requests_user_idx on public.leave_requests (user_id, status);
create table if not exists public.leave_balances (
  id bigserial primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  leave_type text not null,
  year integer not null,
  entitled numeric(6,2) not null default 0,
  used numeric(6,2) not null default 0,
  unique (user_id, leave_type, year)
);

-- ---------------------------------------------------------------- Petty Cash
create table if not exists public.petty_cash_requests (
  id bigserial primary key,
  reference_no text not null unique,
  requester_id uuid not null references public.profiles (id),
  department_id integer references public.departments (id) on delete set null,
  purpose text not null,
  amount numeric(14,2) not null default 0,
  status text not null default 'draft'
    check (status in ('draft', 'submitted', 'approved', 'rejected', 'paid', 'closed')),
  approved_by uuid references public.profiles (id) on delete set null,
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists petty_cash_status_idx on public.petty_cash_requests (status, created_at desc);

-- ---------------------------------------------------------------- Stores
create table if not exists public.store_items (
  id bigserial primary key,
  sku text not null unique,
  name text not null,
  category text not null default '',
  unit text not null default 'unit',
  quantity_on_hand numeric(14,3) not null default 0,
  reorder_level numeric(14,3) not null default 0,
  location text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.stock_movements (
  id bigserial primary key,
  item_id bigint not null references public.store_items (id) on delete cascade,
  movement_type text not null check (movement_type in ('in', 'out', 'adjust', 'reserve', 'release')),
  quantity numeric(14,3) not null,
  reference text not null default '',
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now()
);
create table if not exists public.store_reservations (
  id bigserial primary key,
  reference_no text not null unique,
  item_id bigint not null references public.store_items (id) on delete cascade,
  requester_id uuid not null references public.profiles (id),
  quantity numeric(14,3) not null default 1,
  status text not null default 'requested'
    check (status in ('requested', 'approved', 'issued', 'returned', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- Procurement
create table if not exists public.procurement_orders (
  id bigserial primary key,
  reference_no text not null unique,
  title text not null,
  vendor text not null default '',
  amount numeric(14,2) not null default 0,
  department_id integer references public.departments (id) on delete set null,
  requester_id uuid not null references public.profiles (id),
  status text not null default 'draft'
    check (status in ('draft', 'submitted', 'approved', 'ordered', 'received', 'closed', 'cancelled')),
  memo_id integer references public.memos (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists procurement_status_idx on public.procurement_orders (status, created_at desc);

-- ---------------------------------------------------------------- Correspondence
create table if not exists public.correspondence (
  id bigserial primary key,
  reference_no text not null unique,
  subject text not null,
  direction text not null check (direction in ('incoming', 'outgoing')),
  classification text not null default 'Internal',
  sender text not null default '',
  recipient text not null default '',
  body text not null default '',
  department_id integer references public.departments (id) on delete set null,
  created_by uuid references public.profiles (id),
  status text not null default 'draft'
    check (status in ('draft', 'registered', 'sent', 'received', 'closed')),
  reference_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- Documents
create table if not exists public.documents (
  id bigserial primary key,
  title text not null,
  description text not null default '',
  category text not null default '',
  storage_key text not null default '',
  mime_type text not null default 'application/octet-stream',
  size_bytes integer not null default 0,
  department_id integer references public.departments (id) on delete set null,
  uploaded_by uuid references public.profiles (id),
  status text not null default 'draft' check (status in ('draft', 'active', 'archived')),
  confidential boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.document_shares (
  id bigserial primary key,
  document_id bigint not null references public.documents (id) on delete cascade,
  shared_with uuid not null references public.profiles (id) on delete cascade,
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  unique (document_id, shared_with)
);

-- ---------------------------------------------------------------- Staff Hub
create table if not exists public.staff_posts (
  id bigserial primary key,
  title text not null,
  body text not null default '',
  author_id uuid not null references public.profiles (id),
  department_id integer references public.departments (id) on delete set null,
  pinned boolean not null default false,
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.staff_comments (
  id bigserial primary key,
  post_id bigint not null references public.staff_posts (id) on delete cascade,
  author_id uuid not null references public.profiles (id),
  body text not null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- Appraisals
create table if not exists public.appraisal_cycles (
  id bigserial primary key,
  name text not null,
  period_start date not null,
  period_end date not null,
  status text not null default 'open' check (status in ('open', 'closed')),
  created_at timestamptz not null default now()
);
create table if not exists public.appraisals (
  id bigserial primary key,
  cycle_id bigint not null references public.appraisal_cycles (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  manager_id uuid references public.profiles (id) on delete set null,
  self_assessment text not null default '',
  manager_assessment text not null default '',
  rating integer check (rating between 1 and 5),
  status text not null default 'draft'
    check (status in ('draft', 'self_submitted', 'manager_submitted', 'completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (cycle_id, user_id)
);

-- ---------------------------------------------------------------- Management reports
create table if not exists public.management_reports (
  id bigserial primary key,
  title text not null,
  report_type text not null default 'custom',
  params jsonb not null default '{}'::jsonb,
  created_by uuid references public.profiles (id),
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- updated_at + RLS
do $$
declare t text;
begin
  foreach t in array array[
    'helpdesk_tickets','leave_requests','petty_cash_requests','store_items','store_reservations',
    'procurement_orders','correspondence','documents','staff_posts','appraisals','management_reports'
  ] loop
    execute format('drop trigger if exists %I on public.%I', t || '_touch', t);
    execute format(
      'create trigger %I before update on public.%I for each row execute function public.set_updated_at()',
      t || '_touch', t
    );
  end loop;
end $$;

do $$
declare t text;
begin
  foreach t in array array[
    'helpdesk_tickets','helpdesk_comments','leave_requests','leave_balances','petty_cash_requests',
    'store_items','stock_movements','store_reservations','procurement_orders','correspondence',
    'documents','document_shares','staff_posts','staff_comments','appraisal_cycles','appraisals',
    'management_reports'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to authenticated using (true)', t || '_read', t);
    -- Writes go through the authenticated service role after server-side authz;
    -- no authenticated-role write policy is granted.
  end loop;
end $$;
