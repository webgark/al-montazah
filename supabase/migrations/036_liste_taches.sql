-- 036 : liste « À faire » (choses à faire), une par projet, partagée entre ses membres.
-- Mêmes règles que « À acheter » (033, 034) : réservée aux membres du projet, identifiant créé par le téléphone,
-- valide_le = date à laquelle la tâche a été faite (seule colonne modifiable).

create table if not exists public.taches (
  id uuid primary key default gen_random_uuid(),
  projet_id int not null references public.projets(id) on delete cascade,
  texte text not null check (length(btrim(texte)) between 1 and 200),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  valide_le timestamptz
);
create index if not exists taches_projet_idx on public.taches (projet_id, created_at);
create index if not exists taches_auteur_idx on public.taches (created_by);

alter table public.taches enable row level security;
revoke all on public.taches from public, anon, authenticated;
grant select, insert, delete on public.taches to authenticated;
grant update (valide_le) on public.taches to authenticated;

create policy taches_lecture on public.taches for select to authenticated
  using ((select public.mz_is_member()) and public.mz_voit_projet(projet_id));
create policy taches_ajout on public.taches for insert to authenticated
  with check ((select public.mz_is_member()) and public.mz_voit_projet(projet_id) and created_by = (select auth.uid()));
create policy taches_validation on public.taches for update to authenticated
  using ((select public.mz_is_member()) and public.mz_voit_projet(projet_id))
  with check ((select public.mz_is_member()) and public.mz_voit_projet(projet_id));
create policy taches_suppression on public.taches for delete to authenticated
  using ((select public.mz_is_member()) and public.mz_voit_projet(projet_id));

-- La liste fait partie des sauvegardes
create or replace function public.mz_donnees() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare d jsonb := '{}'::jsonb; tbl text; lignes jsonb;
begin
  if auth.uid() is not null and not public.mz_is_admin() then raise exception 'Réservé à l''administrateur'; end if;
  foreach tbl in array array['projets','wallets','members','projet_membres','wallet_membres','categories','categorie_icones','transactions','transaction_photos',
                             'preferences','terrains','terrain_financements','credits','credit_echeances','prets','achats','taches'] loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x', tbl) into lignes;
    d := d || jsonb_build_object(tbl, lignes);
  end loop;
  return d;
end $$;
