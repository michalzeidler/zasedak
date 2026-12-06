-- Run only against an empty, disposable PostgreSQL database.
\set ON_ERROR_STOP on
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
create function auth.role() returns text language sql stable as $$
  select current_setting('request.jwt.claim.role', true)
$$;
grant usage on schema auth to authenticated, service_role;

create table public.classes (id uuid primary key, user_id uuid not null references auth.users, name text, created_at timestamptz not null default now());
create table public.students (id uuid primary key, class_id uuid not null references public.classes, name text);
create table public.student_seating_exclusions (class_id uuid not null references public.classes, student_id uuid, excluded_student_id uuid);
alter table public.classes enable row level security;
alter table public.students enable row level security;
alter table public.student_seating_exclusions enable row level security;
grant usage on schema public to authenticated, service_role;
grant select, insert, update, delete on public.classes, public.students, public.student_seating_exclusions to authenticated, service_role;
create policy "Users manage their own classes" on public.classes for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "Users manage students in their own classes" on public.students for all to authenticated
  using (exists(select 1 from public.classes c where c.id = students.class_id and c.user_id = auth.uid()))
  with check (exists(select 1 from public.classes c where c.id = students.class_id and c.user_id = auth.uid()));
create policy "Users manage seating exclusions in their own classes" on public.student_seating_exclusions for all to authenticated
  using (exists(select 1 from public.classes c where c.id = student_seating_exclusions.class_id and c.user_id = auth.uid()))
  with check (exists(select 1 from public.classes c where c.id = student_seating_exclusions.class_id and c.user_id = auth.uid()));

\ir ../supabase/migrations/20261205010000_shared_classes.sql
\ir ../supabase/migrations/20261205010000_shared_classes.sql
\ir ../supabase/migrations/20261206000000_shared_class_members.sql
\ir ../supabase/migrations/20261206000000_shared_class_members.sql
\ir ../supabase/migrations/20261206020000_allow_self_unshare.sql
\ir ../supabase/migrations/20261206020000_allow_self_unshare.sql

insert into auth.users values ('00000000-0000-0000-0000-000000000001','owner@example.test'), ('00000000-0000-0000-0000-000000000002','teacher@example.test'), ('00000000-0000-0000-0000-000000000003','other@example.test');
insert into public.classes(id,user_id,name) values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','Třída');
insert into public.students values ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Anna');
insert into public.class_shares(class_id,user_id) values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002');

set role authenticated;
select set_config('request.jwt.claim.role','authenticated',false);
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
do $$
declare n integer;
begin
  if not exists (select 1 from public.shared_class_members() m where m.owner_email='owner@example.test' and m.collaborator_emails = array['teacher@example.test'])
  then raise exception 'shared user cannot see class accounts'; end if;
  select count(*) into n from public.classes;
  if n <> 1 then raise exception 'shared class not visible'; end if;
  update public.classes set name='Sdílená' where id='10000000-0000-0000-0000-000000000001';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'shared class not editable'; end if;
  update public.students set name='Eva' where id='20000000-0000-0000-0000-000000000001';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'shared student not editable'; end if;
  insert into public.student_seating_exclusions values ('10000000-0000-0000-0000-000000000001',null,null);
  delete from public.student_seating_exclusions where class_id='10000000-0000-0000-0000-000000000001';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'shared restrictions not editable'; end if;
  delete from public.classes where id='10000000-0000-0000-0000-000000000001';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'shared user can delete class'; end if;
  begin
    update public.classes set user_id='00000000-0000-0000-0000-000000000002' where id='10000000-0000-0000-0000-000000000001';
    raise exception 'shared user can transfer class';
  exception when insufficient_privilege then null; end;
  begin
    insert into public.class_shares(class_id,user_id) values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003');
    raise exception 'shared user can grant access';
  exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000003',false);
do $$ begin
  if exists(select 1 from public.classes) or exists(select 1 from public.students) or exists(select 1 from public.shared_class_members()) then raise exception 'unshared user sees class data'; end if;
end $$;
reset role;
insert into public.class_shares(class_id,user_id) values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003');
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
do $$ begin
  if not exists(select 1 from public.shared_class_members() m where m.collaborator_emails = array['other@example.test','teacher@example.test']) then raise exception 'not all collaborators are visible'; end if;
end $$;
do $$
declare n integer;
begin
  delete from public.class_shares where class_id='10000000-0000-0000-0000-000000000001' and user_id='00000000-0000-0000-0000-000000000003';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'collaborator can remove another users share'; end if;
  delete from public.class_shares where class_id='10000000-0000-0000-0000-000000000001' and user_id='00000000-0000-0000-0000-000000000002';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'collaborator cannot remove own share'; end if;
end $$;
reset role;
delete from public.class_shares where user_id='00000000-0000-0000-0000-000000000003';
delete from public.class_shares where user_id='00000000-0000-0000-0000-000000000002';
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',false);
do $$ begin
  if exists(select 1 from public.classes) or exists(select 1 from public.students) or exists(select 1 from public.shared_class_members()) then raise exception 'revoked user retains access'; end if;
end $$;
reset role;

insert into public.class_shares(class_id,user_id) values ('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002');
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',false);
do $$ begin
  if not exists(select 1 from public.shared_class_members() m where m.owner_email='owner@example.test' and m.collaborator_emails = array['teacher@example.test']) then raise exception 'owner cannot see class accounts'; end if;
end $$;
reset role;
set role anon;
do $$ begin
  begin
    perform * from public.shared_class_members();
    raise exception 'anonymous user may call class members function';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
select set_config('request.jwt.claim.role','service_role',false);
set role service_role;
update public.classes set user_id='00000000-0000-0000-0000-000000000002' where id='10000000-0000-0000-0000-000000000001';
reset role;
do $$ begin
  if exists(select 1 from public.class_shares where user_id='00000000-0000-0000-0000-000000000002') then raise exception 'new owner retains share'; end if;
end $$;
