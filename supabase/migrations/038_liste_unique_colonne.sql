-- 038 : « À faire » reçoit aussi les achats : quantité (le prix va dans montant).
alter table public.taches add column if not exists quantite text check (length(quantite) <= 40);
grant update (quantite) on public.taches to authenticated;
