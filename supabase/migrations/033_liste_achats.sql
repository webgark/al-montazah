-- 033 : liste « À acheter », une par projet, partagée entre ses membres.
-- Une personne qui n'est pas membre du projet ne peut ni la lire ni la modifier
-- (l'administrateur voit tous les projets, comme pour le reste de l'application).
-- L'identifiant est créé par le téléphone : un article ajouté hors ligne n'est jamais enregistré deux fois.

create table if not exists public.achats (
  id uuid primary key default gen_random_uuid(),
  projet_id int not null references public.projets(id) on delete cascade,
  texte text not null check (length(btrim(texte)) between 1 and 200),
  quantite text check (length(quantite) <= 40),
  prix numeric(14,2) check (prix >= 0),
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists achats_projet_idx on public.achats (projet_id, created_at);
create index if not exists achats_auteur_idx on public.achats (created_by);

alter table public.achats enable row level security;
revoke all on public.achats from public, anon, authenticated;
grant select, insert, delete on public.achats to authenticated;

create policy achats_lecture on public.achats for select to authenticated
  using ((select public.mz_is_member()) and public.mz_voit_projet(projet_id));
create policy achats_ajout on public.achats for insert to authenticated
  with check ((select public.mz_is_member()) and public.mz_voit_projet(projet_id) and created_by = (select auth.uid()));
create policy achats_suppression on public.achats for delete to authenticated
  using ((select public.mz_is_member()) and public.mz_voit_projet(projet_id));

-- La liste fait partie des sauvegardes
create or replace function public.mz_donnees() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare d jsonb := '{}'::jsonb; tbl text; lignes jsonb;
begin
  if auth.uid() is not null and not public.mz_is_admin() then raise exception 'Réservé à l''administrateur'; end if;
  foreach tbl in array array['projets','wallets','members','projet_membres','categories','categorie_icones','transactions','transaction_photos',
                             'preferences','terrains','terrain_financements','credits','credit_echeances','prets','achats'] loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x', tbl) into lignes;
    d := d || jsonb_build_object(tbl, lignes);
  end loop;
  return d;
end $$;
