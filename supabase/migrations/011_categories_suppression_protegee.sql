-- Une catégorie ne peut être supprimée que si aucune opération ne l'utilise.
create or replace function public.mz_categorie_sans_operations() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.transactions t where t.main_category = old.main and t.category = old.name) then
    raise exception 'Impossible de supprimer « % » : des opérations utilisent cette catégorie.', old.name using errcode = 'P0001';
  end if;
  return old;
end $$;
drop trigger if exists categories_suppression_protegee on public.categories;
create trigger categories_suppression_protegee before delete on public.categories
for each row execute function public.mz_categorie_sans_operations();
