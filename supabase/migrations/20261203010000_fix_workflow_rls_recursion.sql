-- Fix infinite recursion in RLS for workflow_instances <-> workflow_actions,
-- and in memos_read's "assigned approver" check.
-- Idempotent; safe to run on a database that already applied 20261203000000_core.sql.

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

revoke execute on function public.is_assigned_approver(bigint, uuid) from public, anon;
revoke execute on function public.workflow_is_initiator_or_owner(bigint, uuid) from public, anon;
revoke execute on function public.memo_assigned_approver(text, uuid) from public, anon;
grant execute on function public.is_assigned_approver(bigint, uuid) to authenticated, service_role;
grant execute on function public.workflow_is_initiator_or_owner(bigint, uuid) to authenticated, service_role;
grant execute on function public.memo_assigned_approver(text, uuid) to authenticated, service_role;
