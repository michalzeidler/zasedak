-- Only class owners and their collaborators may see the accounts sharing a class.
create or replace function public.shared_class_members()
returns table (class_id uuid, owner_email text, collaborator_emails text[])
language sql stable security definer
set search_path = pg_catalog, public, auth
as $$
  select c.id, owner.email::text,
    array_agg(coalesce(collaborator.email::text, '(bez e-mailu)') order by collaborator.email nulls last, collaborator.id)
  from public.classes c
  join auth.users owner on owner.id = c.user_id
  join public.class_shares shares on shares.class_id = c.id and shares.user_id <> c.user_id
  join auth.users collaborator on collaborator.id = shares.user_id
  where c.user_id = (select auth.uid())
     or exists (
       select 1 from public.class_shares access
       where access.class_id = c.id and access.user_id = (select auth.uid())
     )
  group by c.id, owner.email
$$;

revoke all on function public.shared_class_members() from public, anon;
grant execute on function public.shared_class_members() to authenticated;
