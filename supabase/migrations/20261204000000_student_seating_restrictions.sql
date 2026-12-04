alter table public.students
  add column if not exists seating_restrictions text[] not null default '{}';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'students_seating_restrictions_valid'
      and conrelid = 'public.students'::regclass
  ) then
    alter table public.students
      add constraint students_seating_restrictions_valid
      check (seating_restrictions <@ array['first_row', 'first_three_rows']::text[]);
  end if;
end;
$$;
