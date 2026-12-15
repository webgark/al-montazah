-- 023 : renforcement de la sécurité (audit du 15/12/2026). Aucune donnée modifiée.

-- 1) Photos (justificatifs) : un membre ne voit que les photos des opérations de ses projets
--    (avant : n'importe quel membre pouvait lire les photos de tous les projets).
drop policy if exists justificatifs_read on storage.objects;
create policy justificatifs_read on storage.objects for select to authenticated
  using (bucket_id = 'justificatifs'
         and (select public.mz_is_member())
         and (storage.foldername(name))[1] ~ '^[0-9]+$'
         and exists (select 1 from public.transactions t
                     where t.id = ((storage.foldername(name))[1])::bigint
                       and public.mz_voit_wallet(t.wallet_id)));

-- 2) Fiche de l'administrateur : visible seulement par les membres (pas par un compte inconnu)
drop policy if exists members_read on public.members;
create policy members_read on public.members for select to authenticated using (
  user_id = (select auth.uid()) or (select public.mz_is_admin()) or public.mz_partage_projet(user_id)
  or (role = 'admin' and (select public.mz_is_member())));

-- 3) Visiteurs non connectés (clé publique) : aucun accès aux fonctions internes ni aux tables
revoke execute on function public.mz_owns_wallet(int), public.mz_partage_projet(uuid),
  public.mz_voit_projet(int), public.mz_voit_wallet(int) from public, anon;
grant execute on function public.mz_owns_wallet(int), public.mz_partage_projet(uuid),
  public.mz_voit_projet(int), public.mz_voit_wallet(int) to authenticated;
revoke all on public.projets, public.projet_membres from anon;

-- 4) Règles réservées aux comptes connectés (avant : rôle « public »)
alter policy categories_insert on public.categories to authenticated;
alter policy categories_read on public.categories to authenticated;
alter policy echeances_lecture on public.credit_echeances to authenticated;
alter policy credits_lecture on public.credits to authenticated;
alter policy projet_membres_admin on public.projet_membres to authenticated;
alter policy projet_membres_lecture on public.projet_membres to authenticated;
alter policy projets_admin on public.projets to authenticated;
alter policy projets_lecture on public.projets to authenticated;
alter policy financements_lecture on public.terrain_financements to authenticated;
alter policy terrains_lecture on public.terrains to authenticated;
alter policy photos_read on public.transaction_photos to authenticated;
alter policy tx_delete on public.transactions to authenticated;
alter policy tx_insert on public.transactions to authenticated;
alter policy tx_read on public.transactions to authenticated;
alter policy tx_update on public.transactions to authenticated;
alter policy wallets_read on public.wallets to authenticated;
