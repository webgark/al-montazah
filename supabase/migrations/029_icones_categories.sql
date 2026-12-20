-- 029 : icône choisie pour chaque catégorie principale (par projet).
-- Sans ligne ici, l'application devine l'icône à partir du nom.

create table if not exists public.categorie_icones (
  projet_id int not null references public.projets(id) on delete cascade,
  main text not null,
  icone text not null check (icone ~ '^c-[a-z0-9-]+$'),
  primary key (projet_id, main)
);
alter table public.categorie_icones enable row level security;

drop policy if exists categorie_icones_lecture on public.categorie_icones;
create policy categorie_icones_lecture on public.categorie_icones for select to authenticated
  using ((select public.mz_is_member()) and public.mz_voit_projet(projet_id));
drop policy if exists categorie_icones_admin on public.categorie_icones;
create policy categorie_icones_admin on public.categorie_icones for all to authenticated
  using ((select public.mz_is_admin())) with check ((select public.mz_is_admin()));

revoke all on public.categorie_icones from anon;
grant select, insert, update, delete on public.categorie_icones to authenticated;

-- Les sauvegardes incluent aussi les icônes
create or replace function public.mz_donnees() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare d jsonb := '{}'::jsonb; tbl text; lignes jsonb;
begin
  if auth.uid() is not null and not public.mz_is_admin() then raise exception 'Réservé à l''administrateur'; end if;
  foreach tbl in array array['projets','wallets','members','projet_membres','categories','categorie_icones','transactions','transaction_photos',
                             'preferences','terrains','terrain_financements','credits','credit_echeances','prets'] loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x', tbl) into lignes;
    d := d || jsonb_build_object(tbl, lignes);
  end loop;
  return d;
end $$;
