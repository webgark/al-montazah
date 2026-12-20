-- 028 : prêts accordés (argent que je prête à quelqu'un).
-- Prêter : une opération « retrait » sort du portefeuille (le solde baisse) ; ce n'est pas une dépense.
-- Remboursement : une opération « entrée » revient dans le même portefeuille (le solde remonte).
-- Prêté et rendu sont calculés à partir des opérations liées (transactions.pret_id).

create table if not exists public.prets (
  id serial primary key,
  wallet_id int not null references public.wallets(id) on delete cascade,
  emprunteur text not null check (length(trim(emprunteur)) between 1 and 60),
  notes text,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index if not exists prets_wallet_idx on public.prets (wallet_id);

alter table public.transactions add column if not exists pret_id int references public.prets(id) on delete cascade;
create index if not exists transactions_pret_idx on public.transactions (pret_id);

alter table public.prets enable row level security;
drop policy if exists prets_lecture on public.prets;
create policy prets_lecture on public.prets for select to authenticated
  using ((select public.mz_is_member()) and public.mz_voit_wallet(wallet_id));
-- Pas d'écriture directe : tout passe par les fonctions ci-dessous.
revoke all on public.prets from anon;
grant select on public.prets to authenticated;

create or replace function public.mz__peut_preter(p_wallet int) returns boolean
language sql stable security definer set search_path to '' as $$
  select public.mz_is_admin() or public.mz_owns_wallet(p_wallet);
$$;
revoke all on function public.mz__peut_preter(int) from public, anon, authenticated;

create or replace function public.mz__quand(p_date date) returns timestamptz
language sql stable set search_path to '' as $$
  select case when p_date is null or p_date = (now() at time zone 'Africa/Casablanca')::date then now()
              else (p_date + time '12:00') at time zone 'Africa/Casablanca' end;
$$;
revoke all on function public.mz__quand(date) from public, anon, authenticated;

-- Prêter de l'argent (nouveau prêt, ou p_pret pour prêter encore à la même personne)
create or replace function public.mz_preter(p_wallet int, p_emprunteur text, p_montant numeric,
  p_date date default null, p_notes text default null, p_pret int default null)
returns int language plpgsql security definer set search_path to '' as $$
declare pid int; nom text; w int;
begin
  if p_montant is null or p_montant <= 0 then raise exception 'Montant invalide'; end if;
  if p_pret is not null then
    select wallet_id, emprunteur into w, nom from public.prets where id = p_pret;
    if not found then raise exception 'Prêt introuvable'; end if;
    pid := p_pret;
  else
    w := p_wallet; nom := nullif(trim(coalesce(p_emprunteur, '')), '');
    if w is null or nom is null then raise exception 'Choisissez le portefeuille et la personne'; end if;
  end if;
  if not public.mz__peut_preter(w) then raise exception 'Vous ne pouvez prêter que depuis votre portefeuille'; end if;
  if pid is null then
    insert into public.prets(wallet_id, emprunteur, notes) values (w, nom, nullif(trim(coalesce(p_notes, '')), '')) returning id into pid;
  end if;
  insert into public.transactions (wallet_id, kind, amount, main_category, category, notes, occurred_at, pret_id)
  values (w, 'retrait', p_montant, 'Prêt accordé', nom,
    coalesce(nullif(trim(coalesce(p_notes, '')), ''), format('Argent prêté à %s', nom)), public.mz__quand(p_date), pid);
  return pid;
end $$;

-- La personne rend de l'argent (tout ou une partie)
create or replace function public.mz_rembourser_pret(p_pret int, p_montant numeric, p_date date default null, p_notes text default null)
returns void language plpgsql security definer set search_path to '' as $$
declare p record; reste numeric;
begin
  select * into p from public.prets where id = p_pret for update;
  if not found then raise exception 'Prêt introuvable'; end if;
  if not public.mz__peut_preter(p.wallet_id) then raise exception 'Réservé au propriétaire du portefeuille'; end if;
  if p_montant is null or p_montant <= 0 then raise exception 'Montant invalide'; end if;
  select coalesce(sum(case when kind = 'retrait' then amount when kind = 'entree' then -amount end), 0) into reste
  from public.transactions where pret_id = p_pret;
  if p_montant > reste then raise exception 'Le montant dépasse ce qui reste à rendre (% MAD)', reste; end if;
  insert into public.transactions (wallet_id, kind, amount, main_category, category, notes, occurred_at, pret_id)
  values (p.wallet_id, 'entree', p_montant, 'Remboursement de prêt', p.emprunteur,
    coalesce(nullif(trim(coalesce(p_notes, '')), ''), format('%s a rendu %s MAD%s', p.emprunteur, p_montant,
      case when p_montant = reste then ' (prêt soldé)' else format(' · reste %s MAD', reste - p_montant) end)),
    public.mz__quand(p_date), p_pret);
end $$;

-- Annuler un mouvement (une avance ou un remboursement) ; s'il n'y a plus d'avance, le prêt disparaît.
create or replace function public.mz_annuler_mouvement_pret(p_tx bigint)
returns void language plpgsql security definer set search_path to '' as $$
declare t record; reste numeric;
begin
  select * into t from public.transactions where id = p_tx and pret_id is not null;
  if not found then raise exception 'Opération introuvable'; end if;
  if not public.mz__peut_preter(t.wallet_id) then raise exception 'Réservé au propriétaire du portefeuille'; end if;
  perform 1 from public.prets where id = t.pret_id for update;
  if t.kind = 'retrait' then
    select coalesce(sum(case when kind = 'retrait' then amount when kind = 'entree' then -amount end), 0) - t.amount into reste
    from public.transactions where pret_id = t.pret_id;
    if reste < 0 then raise exception 'Annulez d''abord les remboursements reçus'; end if;
  end if;
  delete from public.transactions where id = p_tx;
  if not exists (select 1 from public.transactions where pret_id = t.pret_id and kind = 'retrait') then
    delete from public.prets where id = t.pret_id;
  end if;
end $$;

-- Supprimer un prêt et toutes ses opérations
create or replace function public.mz_supprimer_pret(p_pret int)
returns void language plpgsql security definer set search_path to '' as $$
declare w int;
begin
  select wallet_id into w from public.prets where id = p_pret;
  if not found then raise exception 'Prêt introuvable'; end if;
  if not public.mz__peut_preter(w) then raise exception 'Réservé au propriétaire du portefeuille'; end if;
  delete from public.transactions where pret_id = p_pret;
  delete from public.prets where id = p_pret;
end $$;

revoke all on function public.mz_preter(int, text, numeric, date, text, int), public.mz_rembourser_pret(int, numeric, date, text),
  public.mz_annuler_mouvement_pret(bigint), public.mz_supprimer_pret(int) from public, anon;
grant execute on function public.mz_preter(int, text, numeric, date, text, int), public.mz_rembourser_pret(int, numeric, date, text),
  public.mz_annuler_mouvement_pret(bigint), public.mz_supprimer_pret(int) to authenticated;

-- Les opérations d'un prêt ne se modifient que par les fonctions ci-dessus (pas depuis le formulaire)
create or replace function public.mz__proteger_pret() returns trigger
language plpgsql set search_path to '' as $$
begin
  if tg_op = 'UPDATE' and (old.pret_id is not null or new.pret_id is not null)
     and (old.pret_id is distinct from new.pret_id or old.amount <> new.amount or old.kind <> new.kind or old.wallet_id <> new.wallet_id) then
    raise exception 'Cette opération appartient à un prêt : modifiez-la depuis la page Prêts';
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists transactions_proteger_pret on public.transactions;
create trigger transactions_proteger_pret before update on public.transactions
  for each row execute function public.mz__proteger_pret();

-- Sauvegardes : inclure la table des prêts
do $$
declare f record; src text;
begin
  for f in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prokind = 'f' and pg_get_functiondef(p.oid) like '%''credits'',''credit_echeances''] loop%' loop
    src := replace(pg_get_functiondef(f.oid), '''credits'',''credit_echeances''] loop', '''credits'',''credit_echeances'',''prets''] loop');
    execute src;
  end loop;
end $$;
