alter table public.classes
  add column if not exists room_layout jsonb;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'classes_room_layout_valid'
      and conrelid = 'public.classes'::regclass
  ) then
    alter table public.classes
      add constraint classes_room_layout_valid
      check (
        room_layout is null
        or (
          jsonb_typeof(room_layout) = 'array'
          and jsonb_array_length(room_layout) <= 64
        )
      );
  end if;
end;
$$;

create table if not exists public.seating_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  rows integer not null check (rows between 1 and 8),
  desks_per_row integer not null check (desks_per_row between 1 and 8),
  layout jsonb not null check (
    jsonb_typeof(layout) = 'array'
    and jsonb_array_length(layout) between 1 and 64
  ),
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists seating_templates_name_unique
  on public.seating_templates (lower(name));

alter table public.seating_templates enable row level security;

drop policy if exists "Authenticated users read seating templates" on public.seating_templates;
create policy "Authenticated users read seating templates"
  on public.seating_templates for select to authenticated
  using (true);

drop policy if exists "Admins manage seating templates" on public.seating_templates;
create policy "Admins manage seating templates"
  on public.seating_templates for all to authenticated
  using (exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role = 'admin'
  ))
  with check (exists (
    select 1 from public.profiles p
    where p.id = (select auth.uid()) and p.role = 'admin'
  ));

grant usage on schema public to authenticated;
grant select, insert, update, delete on public.seating_templates to authenticated;
