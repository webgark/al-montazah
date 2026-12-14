-- 020 : chaque projet a ses membres. Un membre voit tout le projet dont il fait partie,
-- et rien des autres projets. L'administrateur voit tout.

create table if not exists public.projet_membres (
  projet_id int not null references public.projets(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  wallet_id int references public.wallets(id) on delete set null,
  primary key (projet_id, user_id)
);
insert into public.projet_membres (projet_id, user_id, wallet_id)
  select 1, user_id, wallet_id from public.members on conflict do nothing;
alter table public.projet_membres enable row level security;

create or replace function public.mz_voit_projet(p_projet int) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.mz_is_admin() or exists (select 1 from public.projet_membres where projet_id = p_projet and user_id = (select auth.uid()));
$$;
create or replace function public.mz_voit_wallet(p_wallet int) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.mz_is_admin() or exists (
    select 1 from public.wallets w join public.projet_membres pm on pm.projet_id = w.projet_id
    where w.id = p_wallet and pm.user_id = (select auth.uid()));
$$;
create or replace function public.mz_owns_wallet(p_wallet int) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.projet_membres where user_id = (select auth.uid()) and wallet_id = p_wallet)
      or exists (select 1 from public.members m join public.wallets w on w.id = m.wallet_id
                 where m.user_id = (select auth.uid()) and m.wallet_id = p_wallet and w.projet_id = 1)
      or exists (select 1 from public.wallets where id = p_wallet and proprietaire = (select auth.uid()));
$$;
-- Deux personnes partagent-elles un projet ?
create or replace function public.mz_partage_projet(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.projet_membres a join public.projet_membres b on a.projet_id = b.projet_id
                 where a.user_id = (select auth.uid()) and b.user_id = p_user);
$$;

create policy projet_membres_lecture on public.projet_membres for select using ((select public.mz_is_member()) and public.mz_voit_projet(projet_id));
create policy projet_membres_admin on public.projet_membres for all using ((select public.mz_is_admin())) with check ((select public.mz_is_admin()));

drop policy if exists members_read on public.members;
create policy members_read on public.members for select using (
  user_id = (select auth.uid()) or (select public.mz_is_admin()) or public.mz_partage_projet(user_id) or role = 'admin');
