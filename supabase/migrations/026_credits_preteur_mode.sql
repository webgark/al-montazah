-- 026 : type de prêteur (banque / personne) et mode de remboursement (automatique / manuel) des crédits.
-- Les crédits existants restent « banque » + « automatique » (valeurs par défaut) : rien ne change pour eux.
-- Mode automatique : chaque échéance est enregistrée toute seule le jour prévu (pg_cron quotidien, comme avant).
-- Mode manuel : l'administrateur choisit les dates ; rien n'est enregistré tout seul. Il marque l'échéance
-- comme payée depuis l'application (mz_payer_echeance), et peut changer la date d'une échéance à venir.

alter table public.credits
  add column if not exists preteur_type text not null default 'banque',
  add column if not exists preteur_nom text,
  add column if not exists mode_remboursement text not null default 'auto';
alter table public.credits drop constraint if exists credits_preteur_type_check;
alter table public.credits add constraint credits_preteur_type_check check (preteur_type in ('banque', 'personne'));
alter table public.credits drop constraint if exists credits_mode_remboursement_check;
alter table public.credits add constraint credits_mode_remboursement_check check (mode_remboursement in ('auto', 'manuel'));

-- Enregistre une échéance (entrée du versement + remboursement du capital + intérêts/frais s'il y en a).
-- Fonction interne : appelée par mz_payer_echeances (automatique) et mz_payer_echeance (manuel).
create or replace function public.mz__enregistrer_echeance(p_credit int, p_n int, p_quand timestamptz)
returns void language plpgsql security definer set search_path to '' as $$
declare e record; tx bigint; txi bigint; qui text; frais numeric;
begin
  select ce.*, c.nom, c.wallet_id, c.nb_echeances, c.preteur_type, c.preteur_nom into e
  from public.credit_echeances ce join public.credits c on c.id = ce.credit_id
  where ce.credit_id = p_credit and ce.n = p_n and ce.statut = 'a_venir' for update of ce;
  if not found or e.wallet_id is null then return; end if;
  qui := case when e.preteur_type = 'personne' then coalesce(nullif(trim(e.preteur_nom), ''), 'la personne')
              else coalesce('la banque (' || nullif(trim(e.preteur_nom), '') || ')', 'la banque') end;
  frais := e.interets + e.tva + e.assurance;
  insert into public.transactions (wallet_id, kind, amount, main_category, category, notes, occurred_at, created_by, credit_id)
  values (e.wallet_id, 'entree', e.mensualite, 'Financement terrain', 'Versement mensuel pour le crédit',
    format('%s — échéance %s/%s : argent versé pour rembourser %s', e.nom, e.n, e.nb_echeances, qui), p_quand - interval '1 minute', null, e.credit_id);
  insert into public.transactions (wallet_id, kind, amount, main_category, category, notes, occurred_at, created_by, credit_id)
  values (e.wallet_id, 'depense', e.capital, 'Crédit immobilier', 'Remboursement du capital',
    format('%s — échéance %s/%s du %s (%s DH) remboursée à %s. Capital restant : %s DH',
      e.nom, e.n, e.nb_echeances, to_char(e.date_echeance, 'DD/MM/YYYY'), e.mensualite, qui, e.capital_restant), p_quand, null, e.credit_id)
  returning id into tx;
  if frais > 0 then
    insert into public.transactions (wallet_id, kind, amount, main_category, category, notes, occurred_at, created_by, credit_id)
    values (e.wallet_id, 'depense', frais, 'Crédit immobilier', 'Intérêts, TVA et assurance (banque)',
      format('%s — échéance %s/%s : intérêts %s + TVA %s + assurance %s DH', e.nom, e.n, e.nb_echeances, e.interets, e.tva, e.assurance), p_quand, null, e.credit_id)
    returning id into txi;
  end if;
  update public.credit_echeances set statut = 'payee', transaction_id = tx, transaction_interets_id = txi
  where credit_id = p_credit and n = p_n;
end $$;
revoke all on function public.mz__enregistrer_echeance(int, int, timestamptz) from public, anon, authenticated;

-- Automatique (pg_cron quotidien) : seulement les crédits en mode « auto ».
create or replace function public.mz_payer_echeances()
returns integer language plpgsql security definer set search_path to '' as $$
declare e record; nb int := 0;
begin
  for e in
    select ce.credit_id, ce.n, ce.date_echeance from public.credit_echeances ce join public.credits c on c.id = ce.credit_id
    where ce.statut = 'a_venir' and c.wallet_id is not null and c.mode_remboursement = 'auto'
      and ce.date_echeance <= (now() at time zone 'Africa/Casablanca')::date
    order by ce.date_echeance, ce.credit_id
  loop
    perform public.mz__enregistrer_echeance(e.credit_id, e.n, (e.date_echeance + time '09:00') at time zone 'Africa/Casablanca');
    nb := nb + 1;
  end loop;
  return nb;
end $$;

-- Manuel : l'administrateur marque une échéance comme payée (date du paiement, aujourd'hui par défaut).
create or replace function public.mz_payer_echeance(p_credit int, p_n int, p_date date default null)
returns void language plpgsql security definer set search_path to '' as $$
begin
  if not public.mz_is_admin() then raise exception 'Réservé à l''administrateur'; end if;
  if not exists (select 1 from public.credit_echeances where credit_id = p_credit and n = p_n and statut = 'a_venir') then
    raise exception 'Cette échéance est déjà payée';
  end if;
  perform public.mz__enregistrer_echeance(p_credit, p_n,
    (coalesce(p_date, (now() at time zone 'Africa/Casablanca')::date) + time '09:00') at time zone 'Africa/Casablanca');
end $$;

-- Création : nouveaux paramètres prêteur + mode (avec valeurs par défaut : les anciennes versions de l'app marchent toujours).
drop function if exists public.mz_creer_credit(text, numeric, numeric, integer, date, integer, numeric, numeric, numeric, date, boolean);
create or replace function public.mz_creer_credit(p_nom text, p_montant numeric, p_taux numeric, p_nb integer, p_premiere date, p_wallet integer,
  p_mensualite numeric default null, p_tva_pct numeric default 10, p_assurance_pct numeric default 0.0275,
  p_date_deblocage date default null, p_ajouter_entree boolean default true,
  p_preteur_type text default 'banque', p_preteur_nom text default null, p_mode text default 'auto')
returns integer language plpgsql security definer set search_path to '' as $$
declare cid int; crd numeric := p_montant; m numeric; r numeric; i numeric; t numeric; a numeric; cap numeric; n int; qui text;
begin
  if not public.mz_is_admin() then raise exception 'Réservé à l''administrateur'; end if;
  if coalesce(trim(p_nom), '') = '' or p_montant <= 0 or p_nb < 1 or p_nb > 600 or p_taux < 0 or p_wallet is null then
    raise exception 'Informations du crédit incomplètes';
  end if;
  if p_preteur_type not in ('banque', 'personne') or p_mode not in ('auto', 'manuel') then raise exception 'Type de prêteur ou mode invalide'; end if;
  r := p_taux / 1200 * (1 + p_tva_pct / 100) + p_assurance_pct / 100;
  m := coalesce(p_mensualite, case when r = 0 then round(p_montant / p_nb, 2) else round(p_montant * r / (1 - power(1 + r, -p_nb)), 2) end);
  insert into public.credits(nom, montant, taux_nominal, mensualite, nb_echeances, premiere_echeance, wallet_id, tva_pct, assurance_pct,
    preteur_type, preteur_nom, mode_remboursement)
  values (trim(p_nom), p_montant, p_taux, m, p_nb, p_premiere, p_wallet, p_tva_pct, p_assurance_pct,
    p_preteur_type, nullif(trim(coalesce(p_preteur_nom, '')), ''), p_mode) returning id into cid;
  for n in 1..p_nb loop
    i := round(crd * p_taux / 1200, 2); t := round(i * p_tva_pct / 100, 2); a := round(crd * p_assurance_pct / 100, 2);
    cap := case when n = p_nb then crd else least(crd, greatest(0, m - i - t - a)) end;
    crd := crd - cap;
    insert into public.credit_echeances(credit_id, n, date_echeance, mensualite, capital, interets, tva, assurance, capital_restant, statut)
    values (cid, n, (p_premiere + make_interval(months => n - 1))::date, cap + i + t + a, cap, i, t, a, crd, 'a_venir');
  end loop;
  qui := case when p_preteur_type = 'personne' then coalesce(nullif(trim(p_preteur_nom), ''), 'une personne')
              else coalesce('la banque (' || nullif(trim(p_preteur_nom), '') || ')', 'la banque') end;
  if p_ajouter_entree then
    insert into public.transactions (wallet_id, kind, amount, main_category, category, notes, occurred_at, created_by, credit_id)
    values (p_wallet, 'entree', p_montant, 'Financement terrain', trim(p_nom),
      format('%s (%s DH, %s mois) prêté par %s', trim(p_nom), p_montant, p_nb, qui),
      (coalesce(p_date_deblocage, (p_premiere - interval '1 month')::date) + time '10:00') at time zone 'Africa/Casablanca', auth.uid(), cid);
  end if;
  insert into public.categories(projet_id, main, name) values ((select projet_id from public.wallets where id = p_wallet), 'Financement terrain', trim(p_nom)) on conflict do nothing;
  perform public.mz_payer_echeances();
  return cid;
end $$;
