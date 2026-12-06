begin;

grant delete on public.class_shares to authenticated;

drop policy if exists "Collaborators remove their own class shares" on public.class_shares;
create policy "Collaborators remove their own class shares" on public.class_shares
  for delete to authenticated using (user_id = (select auth.uid()));

commit;
