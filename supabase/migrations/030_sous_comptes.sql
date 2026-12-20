-- 030 : sous-comptes d'un portefeuille (ex. Hicham → Barid, CIH, Simple, Espèce).
-- Un sous-compte est un portefeuille normal avec parent_id : il a son propre solde,
-- et le portefeuille parent affiche le total de ses comptes.
-- Le propriétaire du parent peut saisir dans tous ses sous-comptes.

alter table public.wallets add column if not exists parent_id int references public.wallets(id) on delete restrict;
alter table public.wallets drop constraint if exists wallets_parent_pas_soi;
alter table public.wallets add constraint wallets_parent_pas_soi check (parent_id is null or parent_id <> id);
create index if not exists wallets_parent_idx on public.wallets (parent_id);

-- Un seul niveau, et dans le même projet
create or replace function public.mz_sous_compte_valide() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.parent_id is not null then
    if exists (select 1 from public.wallets p where p.id = new.parent_id and (p.parent_id is not null or p.projet_id <> new.projet_id)) then
      raise exception 'Un compte doit appartenir à un portefeuille principal du même projet' using errcode = 'P0001';
    end if;
    if exists (select 1 from public.wallets c where c.parent_id = new.id) then
      raise exception 'Ce portefeuille a déjà des comptes : il ne peut pas devenir un compte' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists sous_compte_valide on public.wallets;
create trigger sous_compte_valide before insert or update of parent_id, projet_id on public.wallets
  for each row execute function public.mz_sous_compte_valide();

-- Propriétaire d'un portefeuille = aussi propriétaire de ses comptes
create or replace function public.mz_owns_wallet_direct(p_wallet int) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.projet_membres where user_id = (select auth.uid()) and wallet_id = p_wallet)
      or exists (select 1 from public.members m join public.wallets w on w.id = m.wallet_id
                 where m.user_id = (select auth.uid()) and m.wallet_id = p_wallet and w.projet_id = 1)
      or exists (select 1 from public.wallets where id = p_wallet and proprietaire = (select auth.uid()));
$$;
create or replace function public.mz_owns_wallet(p_wallet int) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.mz_owns_wallet_direct(p_wallet)
      or coalesce((select public.mz_owns_wallet_direct(w.parent_id) from public.wallets w where w.id = p_wallet and w.parent_id is not null), false);
$$;
revoke execute on function public.mz_owns_wallet_direct(int) from public, anon;
grant execute on function public.mz_owns_wallet_direct(int) to authenticated;
