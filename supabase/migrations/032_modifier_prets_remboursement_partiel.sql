-- 032 : (1) modifier un prêt accordé (personne, portefeuille) et chacun de ses mouvements (montant, date, note) ;
--       (2) crédits : rembourser le montant qu'on veut (remboursement partiel), puis le tableau est recalculé.

-- ===== (1) Prêts accordés =====
-- Le trigger de protection laisse passer les modifications faites par les fonctions ci-dessous.
create or replace function public.mz__proteger_pret() returns trigger
language plpgsql set search_path to '' as $$
begin
  if coalesce(current_setting('mz.pret_interne', true), '') = '1' then return coalesce(new, old); end if;
  if tg_op = 'UPDATE' and (old.pret_id is not null or new.pret_id is not null)
     and (old.pret_id is distinct from new.pret_id or old.amount <> new.amount or old.kind <> new.kind or old.wallet_id <> new.wallet_id) then
    raise exception 'Cette opération appartient à un prêt : modifiez-la depuis la page Prêts';
  end if;
  return coalesce(new, old);
end $$;

-- Modifier la personne et/ou le portefeuille d'un prêt (toutes ses opérations suivent)
create or replace function public.mz_modifier_pret(p_pret int, p_emprunteur text, p_wallet int)
returns void language plpgsql security definer set search_path to '' as $$
declare p record; nom text := nullif(trim(coalesce(p_emprunteur, '')), '');
begin
  select * into p from public.prets where id = p_pret for update;
  if not found then raise exception 'Prêt introuvable'; end if;
  if nom is null or length(nom) > 60 then raise exception 'Nom de la personne invalide'; end if;
  if p_wallet is null then raise exception 'Choisissez le portefeuille'; end if;
  if not public.mz__peut_preter(p.wallet_id) or not public.mz__peut_preter(p_wallet) then
    raise exception 'Vous ne pouvez modifier que les prêts de votre portefeuille';
  end if;
  perform set_config('mz.pret_interne', '1', true);
  update public.prets set emprunteur = nom, wallet_id = p_wallet where id = p_pret;
  update public.transactions set category = nom, wallet_id = p_wallet where pret_id = p_pret;
  perform set_config('mz.pret_interne', '', true);
end $$;

-- Modifier un mouvement d'un prêt (argent prêté ou remboursement reçu)
create or replace function public.mz_modifier_mouvement_pret(p_tx bigint, p_montant numeric, p_date date default null, p_notes text default null)
returns void language plpgsql security definer set search_path to '' as $$
declare t record; reste numeric; quand timestamptz;
begin
  select * into t from public.transactions where id = p_tx and pret_id is not null;
  if not found then raise exception 'Opération introuvable'; end if;
  if not public.mz__peut_preter(t.wallet_id) then raise exception 'Réservé au propriétaire du portefeuille'; end if;
  if p_montant is null or p_montant <= 0 then raise exception 'Montant invalide'; end if;
  perform 1 from public.prets where id = t.pret_id for update;
  select coalesce(sum(case when id = p_tx then (case when kind = 'retrait' then p_montant else -p_montant end)
                           when kind = 'retrait' then amount when kind = 'entree' then -amount end), 0) into reste
  from public.transactions where pret_id = t.pret_id;
  if reste < 0 then raise exception 'Impossible : le total rendu dépasserait le total prêté (de % MAD)', -reste; end if;
  -- Même jour : on garde l'heure d'origine (l'ordre de l'historique ne change pas)
  quand := case when p_date is null or p_date = (t.occurred_at at time zone 'Africa/Casablanca')::date then t.occurred_at
                else public.mz__quand(p_date) end;
  perform set_config('mz.pret_interne', '1', true);
  update public.transactions set amount = p_montant, occurred_at = quand,
    notes = coalesce(nullif(trim(coalesce(p_notes, '')), ''), notes)
  where id = p_tx;
  perform set_config('mz.pret_interne', '', true);
end $$;

revoke all on function public.mz_modifier_pret(int, text, int), public.mz_modifier_mouvement_pret(bigint, numeric, date, text) from public, anon;
grant execute on function public.mz_modifier_pret(int, text, int), public.mz_modifier_mouvement_pret(bigint, numeric, date, text) to authenticated;

-- ===== (2) Crédits : remboursement partiel =====
-- Une ligne « partiel » dans le tableau garde la trace du remboursement (capital remboursé, capital restant).
-- Pour cette ligne, transaction_id = la dépense (capital) et transaction_interets_id = l'entrée (versement).
alter table public.credit_echeances drop constraint if exists credit_echeances_statut_check;
alter table public.credit_echeances add constraint credit_echeances_statut_check
  check (statut in ('payee_avant', 'payee', 'a_venir', 'partiel'));

-- Recalcule les échéances à venir à partir du capital restant (même mensualité : la durée raccourcit).
-- p_dates : les dates prévues à réutiliser dans l'ordre ; au-delà, un mois de plus à chaque fois.
create or replace function public.mz__regenerer_echeances(p_credit int, p_dates date[])
returns void language plpgsql security definer set search_path to '' as $$
declare c record; last_n int; crd numeric; i numeric; t numeric; a numeric; cap numeric; k int := 0; d date; nd int := coalesce(array_length(p_dates, 1), 0);
begin
  select * into c from public.credits where id = p_credit;
  delete from public.credit_echeances where credit_id = p_credit and statut = 'a_venir';
  select coalesce(max(n), 0) into last_n from public.credit_echeances where credit_id = p_credit;
  crd := coalesce((select capital_restant from public.credit_echeances where credit_id = p_credit and n = last_n), c.montant);
  while crd > 0.005 loop
    k := k + 1;
    d := case when k <= nd then p_dates[k]
              when nd > 0 then (p_dates[nd] + make_interval(months => k - nd))::date
              else ((now() at time zone 'Africa/Casablanca')::date + make_interval(months => k))::date end;
    i := round(crd * c.taux_nominal / 1200, 2); t := round(i * c.tva_pct / 100, 2); a := round(crd * c.assurance_pct / 100, 2);
    cap := least(crd, greatest(0, c.mensualite - i - t - a));
    if cap <= 0 or k >= 600 then cap := crd; end if;
    crd := crd - cap;
    insert into public.credit_echeances(credit_id, n, date_echeance, mensualite, capital, interets, tva, assurance, capital_restant, statut)
    values (p_credit, last_n + k, d, cap + i + t + a, cap, i, t, a, crd, 'a_venir');
  end loop;
  update public.credits set nb_echeances = greatest(1, last_n + k) where id = p_credit;
end $$;
revoke all on function public.mz__regenerer_echeances(int, date[]) from public, anon, authenticated;

-- Rembourser le montant qu'on veut (admin)
create or replace function public.mz_rembourser_credit(p_credit int, p_montant numeric, p_date date default null, p_notes text default null)
returns void language plpgsql security definer set search_path to '' as $$
declare c record; last_n int; restant numeric; dates date[]; qui text; quand timestamptz; tx bigint; txe bigint; jour date;
begin
  if not public.mz_is_admin() then raise exception 'Réservé à l''administrateur'; end if;
  select * into c from public.credits where id = p_credit for update;
  if not found then raise exception 'Crédit introuvable'; end if;
  if c.wallet_id is null then raise exception 'Ce crédit n''a pas de portefeuille : choisissez-en un avant de payer'; end if;
  if p_montant is null or p_montant <= 0 then raise exception 'Montant invalide'; end if;
  select coalesce(max(n), 0) into last_n from public.credit_echeances where credit_id = p_credit and statut <> 'a_venir';
  restant := coalesce((select capital_restant from public.credit_echeances where credit_id = p_credit and n = last_n), c.montant);
  if restant <= 0 or not exists (select 1 from public.credit_echeances where credit_id = p_credit and statut = 'a_venir') then
    raise exception 'Ce crédit est déjà entièrement remboursé';
  end if;
  if p_montant > restant then raise exception 'Le montant dépasse le capital restant (% MAD)', restant; end if;
  select array_agg(date_echeance order by n) into dates from public.credit_echeances where credit_id = p_credit and statut = 'a_venir';
  jour := coalesce(p_date, (now() at time zone 'Africa/Casablanca')::date);
  quand := public.mz__quand(p_date);
  qui := case when c.preteur_type = 'personne' then coalesce(nullif(trim(c.preteur_nom), ''), 'la personne')
              else coalesce('la banque (' || nullif(trim(c.preteur_nom), '') || ')', 'la banque') end;
  insert into public.transactions (wallet_id, kind, amount, main_category, category, notes, occurred_at, created_by, credit_id)
  values (c.wallet_id, 'entree', p_montant, 'Financement terrain', 'Versement mensuel pour le crédit',
    format('%s — remboursement partiel : argent versé pour rembourser %s', c.nom, qui), quand - interval '1 minute', auth.uid(), p_credit)
  returning id into txe;
  insert into public.transactions (wallet_id, kind, amount, main_category, category, notes, occurred_at, created_by, credit_id)
  values (c.wallet_id, 'depense', p_montant, 'Crédit immobilier', 'Remboursement du capital',
    coalesce(nullif(trim(coalesce(p_notes, '')), ''),
      format('%s — remboursement partiel de %s DH à %s. Capital restant : %s DH', c.nom, p_montant, qui, restant - p_montant)),
    quand, auth.uid(), p_credit)
  returning id into tx;
  delete from public.credit_echeances where credit_id = p_credit and statut = 'a_venir';
  insert into public.credit_echeances(credit_id, n, date_echeance, mensualite, capital, interets, tva, assurance, capital_restant, statut, transaction_id, transaction_interets_id)
  values (p_credit, last_n + 1, jour, p_montant, p_montant, 0, 0, 0, restant - p_montant, 'partiel', tx, txe);
  perform public.mz__regenerer_echeances(p_credit, dates);
end $$;

-- Annuler le dernier remboursement partiel (admin) : ses opérations sont supprimées et le tableau recalculé
create or replace function public.mz_annuler_remboursement_credit(p_credit int)
returns void language plpgsql security definer set search_path to '' as $$
declare e record; dates date[];
begin
  if not public.mz_is_admin() then raise exception 'Réservé à l''administrateur'; end if;
  perform 1 from public.credits where id = p_credit for update;
  select * into e from public.credit_echeances where credit_id = p_credit and statut <> 'a_venir' order by n desc limit 1;
  if not found or e.statut <> 'partiel' then raise exception 'Seul le dernier remboursement partiel peut être annulé'; end if;
  select array_agg(date_echeance order by n) into dates from public.credit_echeances where credit_id = p_credit and statut = 'a_venir';
  dates := coalesce(dates, array[e.date_echeance]);
  delete from public.credit_echeances where credit_id = p_credit and n = e.n;
  delete from public.transactions where id in (e.transaction_id, e.transaction_interets_id) and credit_id = p_credit;
  perform public.mz__regenerer_echeances(p_credit, dates);
end $$;

revoke all on function public.mz_rembourser_credit(int, numeric, date, text), public.mz_annuler_remboursement_credit(int) from public, anon;
grant execute on function public.mz_rembourser_credit(int, numeric, date, text), public.mz_annuler_remboursement_credit(int) to authenticated;
