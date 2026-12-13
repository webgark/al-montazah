-- Préférences par utilisateur : portefeuilles non comptés dans le total (bouton « œil »).
create table if not exists public.preferences (
  user_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  pf_exclus bigint[] not null default '{}',
  updated_at timestamptz not null default now()
);
alter table public.preferences enable row level security;
create policy preferences_own_select on public.preferences for select to authenticated using (user_id = (select auth.uid()));
create policy preferences_own_insert on public.preferences for insert to authenticated with check (user_id = (select auth.uid()));
create policy preferences_own_update on public.preferences for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.preferences from anon;
grant select, insert, update on public.preferences to authenticated;
