-- Fusion des portefeuilles Cache et Épargne dans Hicham (13/12/2026)
-- 1) Sauvegarde des lignes touchées
create table if not exists public.sauvegarde_fusion_2026_12_13 as
  select t.*, now() as sauvegarde_le from public.transactions t
  where t.wallet_id in (select id from public.wallets where name in ('Cache','Épargne'))
     or t.to_wallet_id in (select id from public.wallets where name in ('Cache','Épargne'));
alter table public.sauvegarde_fusion_2026_12_13 enable row level security;
revoke all on public.sauvegarde_fusion_2026_12_13 from anon, authenticated;

do $$
declare h int; grp int[];
begin
  select id into h from public.wallets where name = 'Hicham';
  select array_agg(id) into grp from public.wallets where name in ('Hicham','Cache','Épargne');
  -- 2) Les transferts entre ces trois portefeuilles deviennent internes : on les supprime (effet nul sur le solde)
  delete from public.transactions where kind = 'transfert' and wallet_id = any(grp) and to_wallet_id = any(grp);
  -- 3) Rattacher le reste à Hicham
  update public.transactions set wallet_id = h where wallet_id = any(grp) and wallet_id <> h;
  update public.transactions set to_wallet_id = h where to_wallet_id = any(grp) and to_wallet_id <> h;
  update public.members set wallet_id = h where wallet_id = any(grp) and wallet_id <> h;
  -- 4) Supprimer les portefeuilles vides
  delete from public.wallets where name in ('Cache','Épargne');
end $$;
