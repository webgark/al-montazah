-- 035 : portefeuille partagé. L'administrateur choisit les membres du projet qui peuvent y saisir.
-- Un membre ne modifie / supprime que SES opérations dans un portefeuille partagé ;
-- l'administrateur peut tout faire. Le portefeuille personnel de chacun ne change pas.

-- Un portefeuille est « partagé » dès qu'il a au moins une ligne ici.
-- Un membre retiré du projet perd automatiquement l'accès (clé étrangère vers projet_membres).
create table if not exists public.wallet_membres (
  wallet_id int not null references public.wallets(id) on delete cascade,
  projet_id int not null,
  user_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (wallet_id, user_id),
  foreign key (projet_id, user_id) references public.projet_membres(projet_id, user_id) on delete cascade
);
create index if not exists wallet_membres_membre_idx on public.wallet_membres (projet_id, user_id);

alter table public.wallet_membres enable row level security;
revoke all on public.wallet_membres from public, anon, authenticated;
grant select on public.wallet_membres to authenticated;   -- écriture : seulement par mz_partager_portefeuille
create policy wallet_membres_lecture on public.wallet_membres for select to authenticated
  using ((select public.mz_is_member()) and public.mz_voit_projet(projet_id));

-- L'utilisateur connecté fait-il partie des membres de ce portefeuille partagé (ou de son portefeuille principal) ?
create or replace function public.mz_partage_wallet(p_wallet int) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.wallets w join public.wallet_membres wm on wm.wallet_id in (w.id, w.parent_id)
    where w.id = p_wallet and wm.user_id = (select auth.uid()));
$$;
-- Peut-il écrire une opération de cet auteur dans ce portefeuille ?
create or replace function public.mz_peut_ecrire(p_wallet int, p_auteur uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.mz_is_admin() or public.mz_owns_wallet(p_wallet)
      or (p_auteur = (select auth.uid()) and public.mz_partage_wallet(p_wallet));
$$;
revoke execute on function public.mz_partage_wallet(int), public.mz_peut_ecrire(int, uuid) from public, anon;
grant execute on function public.mz_partage_wallet(int), public.mz_peut_ecrire(int, uuid) to authenticated;

alter policy tx_insert on public.transactions with check (public.mz_peut_ecrire(wallet_id, created_by));
alter policy tx_update on public.transactions using (public.mz_peut_ecrire(wallet_id, created_by))
  with check (public.mz_peut_ecrire(wallet_id, created_by));
alter policy tx_delete on public.transactions using (public.mz_peut_ecrire(wallet_id, created_by));

-- Photos : mêmes droits que l'opération
create or replace function public.mz_can_write_tx(p_tx bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.transactions t where t.id = p_tx and public.mz_peut_ecrire(t.wallet_id, t.created_by));
$$;

-- Le nom affiché (« Par … ») doit rester vrai : un membre ne peut ni saisir au nom d'un autre, ni changer l'auteur.
create or replace function public.mz_proteger_auteur() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user <> 'authenticated' then return new; end if;   -- fonctions internes, suppression de compte
  if tg_op = 'INSERT' then new.created_by := auth.uid(); else new.created_by := old.created_by; end if;
  return new;
end $$;
drop trigger if exists proteger_auteur on public.transactions;
create trigger proteger_auteur before insert or update of created_by on public.transactions
  for each row execute function public.mz_proteger_auteur();

-- Choisir les membres d'un portefeuille partagé (admin). Liste vide = le portefeuille n'est plus partagé.
create or replace function public.mz_partager_portefeuille(p_wallet int, p_users uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare w record; ids uuid[] := coalesce(p_users, '{}');
begin
  if not public.mz_is_admin() then raise exception 'Réservé à l''administrateur' using errcode = 'P0001'; end if;
  select * into w from public.wallets where id = p_wallet for update;
  if not found then raise exception 'Portefeuille introuvable' using errcode = 'P0001'; end if;
  if cardinality(ids) > 0 then
    if w.parent_id is not null then raise exception 'Partagez le portefeuille principal, pas un de ses comptes' using errcode = 'P0001'; end if;
    if w.proprietaire is not null or exists (select 1 from public.projet_membres where wallet_id = p_wallet) then
      raise exception '« % » est le portefeuille personnel d''un membre : il ne peut pas être partagé', w.name using errcode = 'P0001';
    end if;
    if exists (select 1 from unnest(ids) u where not exists (
        select 1 from public.projet_membres pm where pm.projet_id = w.projet_id and pm.user_id = u)) then
      raise exception 'Une des personnes choisies ne fait pas partie du projet' using errcode = 'P0001';
    end if;
  end if;
  delete from public.wallet_membres where wallet_id = p_wallet and user_id <> all(ids);
  insert into public.wallet_membres (wallet_id, projet_id, user_id)
    select distinct p_wallet, w.projet_id, u from unnest(ids) u on conflict do nothing;
end $$;
revoke execute on function public.mz_partager_portefeuille(int, uuid[]) from public, anon;
grant execute on function public.mz_partager_portefeuille(int, uuid[]) to authenticated;

-- Le partage fait partie des sauvegardes
create or replace function public.mz_donnees() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare d jsonb := '{}'::jsonb; tbl text; lignes jsonb;
begin
  if auth.uid() is not null and not public.mz_is_admin() then raise exception 'Réservé à l''administrateur'; end if;
  foreach tbl in array array['projets','wallets','members','projet_membres','wallet_membres','categories','categorie_icones','transactions','transaction_photos',
                             'preferences','terrains','terrain_financements','credits','credit_echeances','prets','achats'] loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x', tbl) into lignes;
    d := d || jsonb_build_object(tbl, lignes);
  end loop;
  return d;
end $$;
