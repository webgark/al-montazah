-- Réorganisation des catégories / sous-catégories (anciennes valeurs conservées).
alter table public.transactions add column if not exists main_category_originale text,
                                add column if not exists category_originale text;
update public.transactions set main_category_originale = main_category, category_originale = category
 where main_category is not null and main_category_originale is null and category_originale is null;

with m(om, oc, nm, nc) as (values
  ('Construction','Ciment','Gros œuvre','Ciment'),
  ('Construction','Sable','Gros œuvre','Sable'),
  ('Construction','Gravier','Gros œuvre','Gravier & tuf'),
  ('Construction','Tuf','Gros œuvre','Gravier & tuf'),
  ('Construction','Pierres','Gros œuvre','Pierres'),
  ('Construction','Briques','Gros œuvre','Briques & blocs'),
  ('Construction','Tubes / briques creuses','Gros œuvre','Briques & blocs'),
  ('Construction','Fer','Gros œuvre','Fer à béton & fil'),
  ('Construction','Hourdis, poutrelles et treillis','Gros œuvre','Hourdis & poutrelles'),
  ('Construction','Clous','Gros œuvre','Clous'),
  ('Construction','Étanchéité (bitume)','Gros œuvre','Étanchéité (bitume)'),
  ('Construction','Creusement du sous-sol','Gros œuvre','Terrassement'),
  ('Construction','Tâcheron','Gros œuvre','Main-d''œuvre maçonnerie'),
  ('Fer (ferraillage)','Fer (ferraillage)','Menuiserie & ferronnerie','Ferronnerie (portes, fenêtres, grilles)'),
  ('Aluminium','Aluminium','Menuiserie & ferronnerie','Aluminium'),
  ('Construction','Bois','Menuiserie & ferronnerie','Menuiserie bois'),
  ('Construction','Cache-rideaux (fenêtres)','Menuiserie & ferronnerie','Encadrements (cache-rideaux)'),
  ('Construction','Tuyaux d''assainissement','Plomberie & assainissement','Assainissement (PVC)'),
  ('Eau','Fournitures plomberie','Plomberie & assainissement','Fournitures plomberie'),
  ('Eau','Main-d''œuvre plomberie','Plomberie & assainissement','Main-d''œuvre plomberie'),
  ('Eau','Eau','Factures & administratif','Eau (Radeema)'),
  ('Zellige','Zellige','Finitions','Zellige'),
  ('Zellige','Maâlem zellige','Finitions','Main-d''œuvre zellige'),
  ('Construction','Droguerie','Finitions','Droguerie & petits achats'),
  ('Construction','Construction','Finitions','Peinture'),
  ('Frais bancaires','Frais bancaires','Factures & administratif','Frais bancaires'),
  ('Factures & administratif','Factures','Factures & administratif','Dossier & papiers'),
  ('Électricité','Fournitures électriques','Électricité','Fournitures électriques'),
  ('Électricité','Main-d''œuvre électricité','Électricité','Main-d''œuvre électricité')
)
update public.transactions t set main_category = m.nm, category = m.nc
  from m where t.main_category = m.om and t.category = m.oc;

-- Frais de retrait classés à tort dans « Factures »
update public.transactions set category = 'Frais bancaires'
 where id in (34, 164);  -- « اقتطاعات سحب » et « رسوم السحب بالشيك »

-- Liste des catégories proposées dans le formulaire
delete from public.categories;
insert into public.categories(main, name)
select distinct main_category, category from public.transactions
 where kind = 'depense' and main_category is not null and category is not null
union select 'Divers','Divers'
union select 'Électricité','Fournitures électriques';
