-- Al Montazah : schéma de suivi des dépenses
create table public.wallets (
  id serial primary key,
  name text not null unique,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  display_name text,
  role text not null default 'membre' check (role in ('admin','membre')),
  wallet_id int references public.wallets(id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.categories (
  id serial primary key,
  main text not null,          -- catégorie principale (ex: Construction)
  name text not null,          -- sous-catégorie (ex: Ciment)
  unique (main, name)
);

create table public.transactions (
  id bigserial primary key,
  wallet_id int not null references public.wallets(id),
  kind text not null check (kind in ('depense','entree','transfert','retrait')),
  amount numeric(14,2) not null check (amount > 0),
  to_wallet_id int references public.wallets(id),
  main_category text,
  category text,
  notes text,
  occurred_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint transfert_cible check (
    (kind = 'transfert' and to_wallet_id is not null and to_wallet_id <> wallet_id)
    or (kind <> 'transfert' and to_wallet_id is null))
);
create index on public.transactions (wallet_id, occurred_at desc);
create index on public.transactions (to_wallet_id);
create index on public.transactions (occurred_at desc);
create index on public.transactions (created_by);
create index on public.members (wallet_id);

-- Helpers (security definer pour éviter la récursion RLS)
create or replace function public.mz_is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members where user_id = (select auth.uid()) and role = 'admin');
$$;
create or replace function public.mz_is_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members where user_id = (select auth.uid()));
$$;
create or replace function public.mz_my_wallet() returns int
language sql stable security definer set search_path = '' as $$
  select wallet_id from public.members where user_id = (select auth.uid());
$$;
revoke execute on function public.mz_is_admin(), public.mz_is_member(), public.mz_my_wallet() from public, anon;
grant execute on function public.mz_is_admin(), public.mz_is_member(), public.mz_my_wallet() to authenticated;

create or replace function public.mz_touch() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end; $$;
create trigger transactions_touch before update on public.transactions
  for each row execute function public.mz_touch();

-- Soldes par portefeuille
create view public.wallet_balances with (security_invoker = true) as
select w.id, w.name, w.is_active,
  coalesce(sum(case
    when t.kind = 'entree' and t.wallet_id = w.id then t.amount
    when t.kind in ('depense','retrait') and t.wallet_id = w.id then -t.amount
    when t.kind = 'transfert' and t.wallet_id = w.id then -t.amount
    when t.kind = 'transfert' and t.to_wallet_id = w.id then t.amount
  end), 0)::numeric(14,2) as balance,
  coalesce(sum(case when t.kind = 'entree' and t.wallet_id = w.id then t.amount end),0)::numeric(14,2) as total_entrees,
  coalesce(sum(case when t.kind in ('depense','retrait') and t.wallet_id = w.id then t.amount end),0)::numeric(14,2) as total_depenses
from public.wallets w
left join public.transactions t on t.wallet_id = w.id or t.to_wallet_id = w.id
group by w.id;

-- RLS : tout membre voit tout ; chacun n'écrit que dans son portefeuille ; l'admin écrit partout.
alter table public.wallets enable row level security;
alter table public.members enable row level security;
alter table public.categories enable row level security;
alter table public.transactions enable row level security;

create policy wallets_read on public.wallets for select to authenticated using ((select public.mz_is_member()));
create policy wallets_admin_ins on public.wallets for insert to authenticated with check ((select public.mz_is_admin()));
create policy wallets_admin_upd on public.wallets for update to authenticated using ((select public.mz_is_admin())) with check ((select public.mz_is_admin()));
create policy wallets_admin_del on public.wallets for delete to authenticated using ((select public.mz_is_admin()));

create policy members_read on public.members for select to authenticated using ((select public.mz_is_member()));
create policy members_admin_ins on public.members for insert to authenticated with check ((select public.mz_is_admin()));
create policy members_admin_upd on public.members for update to authenticated using ((select public.mz_is_admin())) with check ((select public.mz_is_admin()));
create policy members_admin_del on public.members for delete to authenticated using ((select public.mz_is_admin()));

create policy categories_read on public.categories for select to authenticated using ((select public.mz_is_member()));
create policy categories_insert on public.categories for insert to authenticated with check ((select public.mz_is_member()));
create policy categories_admin_upd on public.categories for update to authenticated using ((select public.mz_is_admin())) with check ((select public.mz_is_admin()));
create policy categories_admin_del on public.categories for delete to authenticated using ((select public.mz_is_admin()));

create policy tx_read on public.transactions for select to authenticated using ((select public.mz_is_member()));
create policy tx_insert on public.transactions for insert to authenticated
  with check ((select public.mz_is_admin()) or wallet_id = (select public.mz_my_wallet()));
create policy tx_update on public.transactions for update to authenticated
  using ((select public.mz_is_admin()) or wallet_id = (select public.mz_my_wallet()))
  with check ((select public.mz_is_admin()) or wallet_id = (select public.mz_my_wallet()));
create policy tx_delete on public.transactions for delete to authenticated
  using ((select public.mz_is_admin()) or wallet_id = (select public.mz_my_wallet()));

revoke all on public.wallets, public.members, public.categories, public.transactions, public.wallet_balances from anon;
