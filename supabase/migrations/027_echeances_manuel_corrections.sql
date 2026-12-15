-- Crédits en mode manuel : corrections
-- 1) Les échéances se paient dans l'ordre (pas de #3 avant #1 et #2).
-- 2) Un crédit sans portefeuille renvoie une erreur au lieu de ne rien faire en silence.
-- 3) Changer la date d'une échéance passe par une fonction réservée à l'administrateur
--    (la table credit_echeances n'a qu'une règle de lecture : la mise à jour directe ne changeait rien).

create or replace function public.mz_payer_echeance(p_credit int, p_n int, p_date date default null)
returns void language plpgsql security definer set search_path to '' as $$
begin
  if not public.mz_is_admin() then raise exception 'Réservé à l''administrateur'; end if;
  if not exists (select 1 from public.credit_echeances where credit_id = p_credit and n = p_n and statut = 'a_venir') then
    raise exception 'Cette échéance est déjà payée';
  end if;
  if exists (select 1 from public.credit_echeances where credit_id = p_credit and n < p_n and statut = 'a_venir') then
    raise exception 'Payez d''abord les échéances précédentes';
  end if;
  if (select wallet_id from public.credits where id = p_credit) is null then
    raise exception 'Ce crédit n''a pas de portefeuille : choisissez-en un avant de payer';
  end if;
  perform public.mz__enregistrer_echeance(p_credit, p_n,
    (coalesce(p_date, (now() at time zone 'Africa/Casablanca')::date) + time '09:00') at time zone 'Africa/Casablanca');
end $$;

create or replace function public.mz_changer_date_echeance(p_credit int, p_n int, p_date date)
returns void language plpgsql security definer set search_path to '' as $$
begin
  if not public.mz_is_admin() then raise exception 'Réservé à l''administrateur'; end if;
  if p_date is null then raise exception 'Choisissez une date'; end if;
  update public.credit_echeances set date_echeance = p_date
  where credit_id = p_credit and n = p_n and statut = 'a_venir';
  if not found then raise exception 'Cette échéance est déjà payée'; end if;
end $$;
revoke all on function public.mz_changer_date_echeance(int, int, date) from public, anon;
grant execute on function public.mz_changer_date_echeance(int, int, date) to authenticated;
