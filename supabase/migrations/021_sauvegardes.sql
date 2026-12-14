-- 021 : sauvegarde automatique chaque dimanche (on garde les 8 dernières).
-- Les copies sont dans un schéma non exposé par l'API.
-- Restauration : sauvegardes.instantanes.donnees contient chaque table sous forme de tableau JSON.

create schema if not exists sauvegardes;
revoke all on schema sauvegardes from public, anon, authenticated;

create table if not exists sauvegardes.instantanes (
  id bigserial primary key,
  cree_le timestamptz not null default now(),
  nb_operations int not null,
  donnees jsonb not null
);

create or replace function public.mz_sauvegarder() returns bigint
language plpgsql security definer set search_path = '' as $$
declare nid bigint; d jsonb := '{}'::jsonb; tbl text; lignes jsonb;
begin
  if auth.uid() is not null and not public.mz_is_admin() then raise exception 'Réservé à l''administrateur'; end if;
  foreach tbl in array array['projets','wallets','members','projet_membres','categories','transactions','transaction_photos',
                             'preferences','terrains','terrain_financements','credits','credit_echeances'] loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x', tbl) into lignes;
    d := d || jsonb_build_object(tbl, lignes);
  end loop;
  insert into sauvegardes.instantanes (nb_operations, donnees)
  values (jsonb_array_length(d->'transactions'), d) returning id into nid;
  delete from sauvegardes.instantanes where id not in (select id from sauvegardes.instantanes order by cree_le desc limit 8);
  return nid;
end $$;
revoke execute on function public.mz_sauvegarder() from public, anon;
grant execute on function public.mz_sauvegarder() to authenticated;

-- Liste des sauvegardes (admin)
create or replace function public.mz_liste_sauvegardes() returns table (id bigint, cree_le timestamptz, nb_operations int)
language sql stable security definer set search_path = '' as $$
  select i.id, i.cree_le, i.nb_operations from sauvegardes.instantanes i where public.mz_is_admin() order by i.cree_le desc;
$$;
revoke execute on function public.mz_liste_sauvegardes() from public, anon;
grant execute on function public.mz_liste_sauvegardes() to authenticated;

-- Chaque dimanche à 3 h (heure du Maroc = UTC)
select cron.schedule('sauvegarde-hebdomadaire', '0 3 * * 0', $$select public.mz_sauvegarder()$$);
select public.mz_sauvegarder();
