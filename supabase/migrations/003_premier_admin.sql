-- Indique si un administrateur existe déjà (pour afficher l'écran de première configuration)
create or replace function public.mz_admin_exists() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members where role = 'admin');
$$;
grant execute on function public.mz_admin_exists() to anon, authenticated;

-- Le premier utilisateur connecté qui appelle cette fonction devient administrateur, une seule fois.
create or replace function public.mz_claim_admin(p_name text default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); em text;
begin
  if uid is null then raise exception 'Non authentifié'; end if;
  perform pg_advisory_xact_lock(4242);
  if exists (select 1 from public.members where role = 'admin') then return false; end if;
  select email into em from auth.users where id = uid;
  insert into public.members(user_id, email, display_name, role)
  values (uid, em, nullif(trim(p_name), ''), 'admin')
  on conflict (user_id) do update set role = 'admin';
  return true;
end; $$;
revoke execute on function public.mz_claim_admin(text) from public, anon;
grant execute on function public.mz_claim_admin(text) to authenticated;
