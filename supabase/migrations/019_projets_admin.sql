-- 019 : les projets autres qu'Al Montazah (id 1) ne sont visibles que par l'administrateur,
-- et l'administrateur peut supprimer un projet (avec tout son contenu).

create or replace function public.mz_voit_projet(p_projet int) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_projet = 1 or public.mz_is_admin();
$$;
create or replace function public.mz_voit_wallet(p_wallet int) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.mz_is_admin() or exists (select 1 from public.wallets where id = p_wallet and projet_id = 1);
$$;

drop policy if exists projets_lecture on public.projets;
create policy projets_lecture on public.projets for select using ((select public.mz_is_member()) and public.mz_voit_projet(id));

drop policy if exists wallets_read on public.wallets;
create policy wallets_read on public.wallets for select using ((select public.mz_is_member()) and public.mz_voit_projet(projet_id));

drop policy if exists categories_read on public.categories;
create policy categories_read on public.categories for select using ((select public.mz_is_member()) and public.mz_voit_projet(projet_id));
drop policy if exists categories_insert on public.categories;
create policy categories_insert on public.categories for insert with check ((select public.mz_is_member()) and public.mz_voit_projet(projet_id));

drop policy if exists tx_read on public.transactions;
create policy tx_read on public.transactions for select using ((select public.mz_is_member()) and public.mz_voit_wallet(wallet_id));

drop policy if exists photos_read on public.transaction_photos;
create policy photos_read on public.transaction_photos for select using (
  (select public.mz_is_member()) and exists (select 1 from public.transactions t where t.id = transaction_id and public.mz_voit_wallet(t.wallet_id)));

drop policy if exists credits_lecture on public.credits;
create policy credits_lecture on public.credits for select using ((select public.mz_is_member()) and public.mz_voit_wallet(wallet_id));
drop policy if exists echeances_lecture on public.credit_echeances;
create policy echeances_lecture on public.credit_echeances for select using (
  (select public.mz_is_member()) and exists (select 1 from public.credits c where c.id = credit_id and public.mz_voit_wallet(c.wallet_id)));
drop policy if exists terrains_lecture on public.terrains;
create policy terrains_lecture on public.terrains for select using ((select public.mz_is_member()) and public.mz_voit_projet(projet_id));
drop policy if exists financements_lecture on public.terrain_financements;
create policy financements_lecture on public.terrain_financements for select using (
  (select public.mz_is_member()) and exists (select 1 from public.terrains x where x.id = terrain_id and public.mz_voit_projet(x.projet_id)));

-- Suppression d'un projet complet (jamais Al Montazah)
create or replace function public.mz_supprimer_projet(p_id int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.mz_is_admin() then raise exception 'Réservé à l''administrateur'; end if;
  if p_id = 1 then raise exception 'Le projet Al Montazah ne peut pas être supprimé'; end if;
  delete from public.transactions where wallet_id in (select id from public.wallets where projet_id = p_id)
     or to_wallet_id in (select id from public.wallets where projet_id = p_id);
  delete from public.terrain_financements where terrain_id in (select id from public.terrains where projet_id = p_id);
  delete from public.credits where wallet_id in (select id from public.wallets where projet_id = p_id);
  delete from public.terrains where projet_id = p_id;
  delete from public.categories where projet_id = p_id;
  update public.members set wallet_id = null where wallet_id in (select id from public.wallets where projet_id = p_id);
  delete from public.wallets where projet_id = p_id;
  delete from public.projets where id = p_id;
end $$;
revoke execute on function public.mz_supprimer_projet(int) from public, anon;
grant execute on function public.mz_supprimer_projet(int) to authenticated;
