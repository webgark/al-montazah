-- Sauvegarde des notes d'origine (darija / français) avant réécriture en arabe standard.
alter table public.transactions add column if not exists notes_originales text;
update public.transactions set notes_originales = notes
 where notes is not null and notes_originales is null;
-- Les notes ont ensuite été réécrites en arabe standard (données, voir scripts/notes_ar.py hors dépôt).
-- Pour revenir aux notes d'origine :
--   update public.transactions set notes = notes_originales where notes_originales is not null;
