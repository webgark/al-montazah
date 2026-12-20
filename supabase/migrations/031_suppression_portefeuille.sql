-- 031 : supprimer un portefeuille (ou un compte) seulement s'il n'a aucune opération.
-- Réservé à l'administrateur. Un portefeuille principal est supprimé avec ses comptes,
-- à condition qu'aucun d'eux n'ait d'opération, de crédit ou de prêt.

-- Garde-fou : aucune suppression d'un portefeuille qui a des opérations
-- (la suppression d'un projet efface d'abord ses opérations, elle reste possible).
create or replace function public.mz_portefeuille_sans_operations() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.transactions t where t.wallet_id = old.id or t.to_wallet_id = old.id) then
    raise exception 'Impossible de supprimer « % » : il contient des opérations.', old.name using errcode = 'P0001';
  end if;
  return old;
end $$;
drop trigger if exists wallets_suppression_protegee on public.wallets;
create trigger wallets_suppression_protegee before delete on public.wallets
  for each row execute function public.mz_portefeuille_sans_operations();

create or replace function public.mz_supprimer_portefeuille(p_id int) returns void
language plpgsql security definer set search_path = '' as $$
declare
  ids int[];
  nom text;
begin
  if not public.mz_is_admin() then raise exception 'Réservé à l''administrateur' using errcode = 'P0001'; end if;
  select name into nom from public.wallets where id = p_id;
  if nom is null then raise exception 'Portefeuille introuvable' using errcode = 'P0001'; end if;
  select array_agg(id) into ids from public.wallets where id = p_id or parent_id = p_id;
  if exists (select 1 from public.transactions where wallet_id = any(ids) or to_wallet_id = any(ids)) then
    raise exception 'Impossible de supprimer « % » : il contient des opérations.', nom using errcode = 'P0001';
  end if;
  if exists (select 1 from public.credits where wallet_id = any(ids)) then
    raise exception 'Impossible de supprimer « % » : un crédit y est rattaché.', nom using errcode = 'P0001';
  end if;
  if exists (select 1 from public.prets where wallet_id = any(ids)) then
    raise exception 'Impossible de supprimer « % » : un prêt y est rattaché.', nom using errcode = 'P0001';
  end if;
  update public.preferences set pf_exclus = array(select x from unnest(pf_exclus) x where x <> all(ids))
    where pf_exclus && ids::bigint[];
  delete from public.wallets where parent_id = p_id;
  delete from public.wallets where id = p_id;
end $$;
revoke execute on function public.mz_supprimer_portefeuille(int) from public, anon;
grant execute on function public.mz_supprimer_portefeuille(int) to authenticated;
