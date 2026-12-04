alter table public.students
  add column if not exists color text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'students_color_valid'
      and conrelid = 'public.students'::regclass
  ) then
    alter table public.students
      add constraint students_color_valid
      check (color is null or color in ('red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink'));
  end if;
end;
$$;
