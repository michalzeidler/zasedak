-- The admin Edge Function uses the server-only service role after checking the caller's role.
-- These grants do not change RLS or grant access to ordinary users.
grant usage on schema public to service_role;
grant select, insert, update on public.profiles to service_role;
grant select, update, delete on public.classes to service_role;
grant select, insert, update, delete on public.students to service_role;
grant select on public.student_seating_exclusions to service_role;
