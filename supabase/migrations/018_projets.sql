-- 018 : plusieurs projets dans la même application.
-- Chaque portefeuille, catégorie et terrain appartient à un projet (1 = Al Montazah).
-- Dans un nouveau projet, un membre « possède » un portefeuille via wallets.proprietaire.

create table if not exists public.projets (
  id serial primary key,
  nom text not null unique,
  created_at timestamptz not null default now()
);
insert into public.projets (id, nom) values (1, 'Al Montazah') on conflict do nothing;
select setval('public.projets_id_seq', greatest(1, (select max(id) from public.projets)));
alter table public.projets enable row level security;
create policy projets_lecture on public.projets for select using ((select public.mz_is_member()));
create policy projets_admin on public.projets for all using ((select public.mz_is_admin())) with check ((select public.mz_is_admin()));

alter table public.wallets add column if not exists projet_id int not null default 1 references public.projets(id),
  add column if not exists proprietaire uuid references auth.users(id) on delete set null;
alter table public.wallets drop constraint if exists wallets_name_key;
alter table public.wallets add constraint wallets_projet_nom_key unique (projet_id, name);

alter table public.categories add column if not exists projet_id int not null default 1 references public.projets(id) on delete cascade;
alter table public.categories drop constraint if exists categories_main_name_key;
alter table public.categories add constraint categories_projet_main_name_key unique (projet_id, main, name);

alter table public.terrains add column if not exists projet_id int not null default 1 references public.projets(id);

-- Le portefeuille appartient-il à l'utilisateur connecté ?
create or replace function public.mz_owns_wallet(p_wallet int) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members where user_id = (select auth.uid()) and wallet_id = p_wallet)
      or exists (select 1 from public.wallets where id = p_wallet and proprietaire = (select auth.uid()));
$$;

drop policy if exists tx_insert on public.transactions;
drop policy if exists tx_update on public.transactions;
drop policy if exists tx_delete on public.transactions;
create policy tx_insert on public.transactions for insert with check ((select public.mz_is_admin()) or public.mz_owns_wallet(wallet_id));
create policy tx_update on public.transactions for update using ((select public.mz_is_admin()) or public.mz_owns_wallet(wallet_id)) with check ((select public.mz_is_admin()) or public.mz_owns_wallet(wallet_id));
create policy tx_delete on public.transactions for delete using ((select public.mz_is_admin()) or public.mz_owns_wallet(wallet_id));

create or replace function public.mz_can_write_tx(p_tx bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.transactions t where t.id = p_tx and (public.mz_is_admin() or public.mz_owns_wallet(t.wallet_id)));
$$;

-- Suppression d'une catégorie : seulement si aucune opération du même projet ne l'utilise
create or replace function public.mz_categorie_sans_operations() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.transactions t join public.wallets w on w.id = t.wallet_id
             where w.projet_id = old.projet_id and t.main_category = old.main and t.category = old.name) then
    raise exception 'Impossible de supprimer « % » : des opérations utilisent cette catégorie.', old.name using errcode = 'P0001';
  end if;
  return old;
end $$;

-- Un transfert reste à l'intérieur d'un même projet
create or replace function public.mz_transfert_meme_projet() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.kind = 'transfert' and (select projet_id from public.wallets where id = new.wallet_id)
                             <> (select projet_id from public.wallets where id = new.to_wallet_id) then
    raise exception 'Un transfert doit rester dans le même projet' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists transfert_meme_projet on public.transactions;
create trigger transfert_meme_projet before insert or update on public.transactions
  for each row execute function public.mz_transfert_meme_projet();
