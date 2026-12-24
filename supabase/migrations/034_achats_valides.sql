-- 034 : un article « À acheter » peut être validé (acheté) sans être supprimé.
-- valide_le : date de validation ; vide tant que l'article reste à acheter.
-- Les membres du projet ne peuvent modifier que cette colonne.
alter table public.achats add column if not exists valide_le timestamptz;
grant update (valide_le) on public.achats to authenticated;
create policy achats_validation on public.achats for update to authenticated
  using ((select public.mz_is_member()) and public.mz_voit_projet(projet_id))
  with check ((select public.mz_is_member()) and public.mz_voit_projet(projet_id));
