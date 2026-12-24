-- 039 : les articles de « À acheter » passent dans « À faire » (même identifiant). La table achats reste intacte.
-- À appliquer au moment où la nouvelle version est publiée.

-- Les téléphones pas encore mis à jour écrivent toujours dans achats : leurs changements suivent dans taches
create or replace function public.mz__achats_vers_taches() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    -- table remplie avant la reprise ou pas : sans ligne correspondante, rien ne se passe
    delete from public.taches where id = old.id;
    return old;
  elsif tg_op = 'UPDATE' then
    update public.taches set valide_le = new.valide_le where id = new.id;
  else
    insert into public.taches (id, projet_id, texte, quantite, montant, created_by, created_at, valide_le)
      values (new.id, new.projet_id, new.texte, new.quantite, new.prix, new.created_by, new.created_at, new.valide_le)
      on conflict (id) do nothing;
  end if;
  return new;
end $$;
revoke execute on function public.mz__achats_vers_taches() from public, anon, authenticated;
drop trigger if exists achats_vers_taches on public.achats;
create trigger achats_vers_taches after insert or delete or update of valide_le on public.achats
  for each row execute function public.mz__achats_vers_taches();

insert into public.taches (id, projet_id, texte, quantite, montant, created_by, created_at, valide_le)
  select id, projet_id, texte, quantite, prix, created_by, created_at, valide_le from public.achats
  on conflict (id) do nothing;
