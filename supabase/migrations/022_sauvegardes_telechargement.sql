-- Téléchargement des sauvegardes (admin) : export des données + fichiers Excel dans un bucket privé

-- Toutes les tables en JSON (admin seulement, ou tâche planifiée)
create or replace function public.mz_donnees() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare d jsonb := '{}'::jsonb; tbl text; lignes jsonb;
begin
  if auth.uid() is not null and not public.mz_is_admin() then raise exception 'Réservé à l''administrateur'; end if;
  foreach tbl in array array['projets','wallets','members','projet_membres','categories','transactions','transaction_photos',
                             'preferences','terrains','terrain_financements','credits','credit_echeances'] loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x', tbl) into lignes;
    d := d || jsonb_build_object(tbl, lignes);
  end loop;
  return d;
end $$;
revoke execute on function public.mz_donnees() from public, anon;
grant execute on function public.mz_donnees() to authenticated;

create or replace function public.mz_sauvegarder() returns bigint
language plpgsql security definer set search_path = '' as $$
declare nid bigint; d jsonb;
begin
  if auth.uid() is not null and not public.mz_is_admin() then raise exception 'Réservé à l''administrateur'; end if;
  d := public.mz_donnees();
  insert into sauvegardes.instantanes (nb_operations, donnees)
  values (jsonb_array_length(d->'transactions'), d) returning id into nid;
  delete from sauvegardes.instantanes where id not in (select id from sauvegardes.instantanes order by cree_le desc limit 8);
  return nid;
end $$;

-- Contenu d'une sauvegarde automatique (admin)
create or replace function public.mz_lire_sauvegarde(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.mz_is_admin() then raise exception 'Réservé à l''administrateur'; end if;
  return (select donnees from sauvegardes.instantanes where id = p_id);
end $$;
revoke execute on function public.mz_lire_sauvegarde(bigint) from public, anon;
grant execute on function public.mz_lire_sauvegarde(bigint) to authenticated;

-- Bucket privé pour les fichiers Excel générés
insert into storage.buckets (id, name, public) values ('sauvegardes', 'sauvegardes', false)
on conflict (id) do nothing;

create policy "sauvegardes admin lecture" on storage.objects for select to authenticated
  using (bucket_id = 'sauvegardes' and public.mz_is_admin());
create policy "sauvegardes admin ajout" on storage.objects for insert to authenticated
  with check (bucket_id = 'sauvegardes' and public.mz_is_admin());
create policy "sauvegardes admin maj" on storage.objects for update to authenticated
  using (bucket_id = 'sauvegardes' and public.mz_is_admin());
create policy "sauvegardes admin suppression" on storage.objects for delete to authenticated
  using (bucket_id = 'sauvegardes' and public.mz_is_admin());
