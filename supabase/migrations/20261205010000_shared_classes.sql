begin;

create table if not exists public.class_shares (
  class_id uuid not null references public.classes(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (class_id, user_id)
);

alter table public.class_shares enable row level security;
revoke all on public.class_shares from anon, authenticated;
grant select on public.class_shares to authenticated;
grant select, insert, delete on public.class_shares to service_role;

drop policy if exists "Users read their own class shares" on public.class_shares;
create policy "Users read their own class shares" on public.class_shares
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "Users read shared classes" on public.classes;
create policy "Users read shared classes" on public.classes
  for select to authenticated using (
    exists (select 1 from public.class_shares s where s.class_id = classes.id and s.user_id = (select auth.uid()))
  );
drop policy if exists "Users update shared classes" on public.classes;
create policy "Users update shared classes" on public.classes
  for update to authenticated using (
    exists (select 1 from public.class_shares s where s.class_id = classes.id and s.user_id = (select auth.uid()))
  ) with check (
    exists (select 1 from public.class_shares s where s.class_id = classes.id and s.user_id = (select auth.uid()))
  );

create or replace function public.protect_class_owner()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if auth.role() = 'authenticated' and
    (new.id is distinct from old.id or new.user_id is distinct from old.user_id or new.created_at is distinct from old.created_at)
  then
    raise exception 'Only an administrator can transfer class ownership.' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists protect_class_owner on public.classes;
create trigger protect_class_owner before update on public.classes
  for each row execute function public.protect_class_owner();

create or replace function public.remove_share_for_new_class_owner()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from public.class_shares where class_id = new.id and user_id = new.user_id;
  return new;
end;
$$;
drop trigger if exists remove_share_for_new_class_owner on public.classes;
create trigger remove_share_for_new_class_owner after update of user_id on public.classes
  for each row when (old.user_id is distinct from new.user_id)
  execute function public.remove_share_for_new_class_owner();

drop policy if exists "Users manage students in shared classes" on public.students;
create policy "Users manage students in shared classes" on public.students
  for all to authenticated
  using (exists (select 1 from public.class_shares s where s.class_id = students.class_id and s.user_id = (select auth.uid())))
  with check (exists (select 1 from public.class_shares s where s.class_id = students.class_id and s.user_id = (select auth.uid())));

drop policy if exists "Users manage exclusions in shared classes" on public.student_seating_exclusions;
create policy "Users manage exclusions in shared classes" on public.student_seating_exclusions
  for all to authenticated
  using (exists (select 1 from public.class_shares s where s.class_id = student_seating_exclusions.class_id and s.user_id = (select auth.uid())))
  with check (exists (select 1 from public.class_shares s where s.class_id = student_seating_exclusions.class_id and s.user_id = (select auth.uid())));

commit;
