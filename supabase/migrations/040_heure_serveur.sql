-- 040 : heure du serveur, pour corriger les téléphones dont l'horloge retarde d'une heure (js/heure.js)
create or replace function public.mz_heure() returns timestamptz
language sql volatile security invoker set search_path = '' as $$ select clock_timestamp() $$;
revoke execute on function public.mz_heure() from public;
grant execute on function public.mz_heure() to anon, authenticated;
