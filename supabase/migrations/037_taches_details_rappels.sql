-- 037 : « À faire » : date, rappel, personne chargée, répétition, urgent, dépense liée ; notifications iPhone.

alter table public.taches
  add column if not exists echeance date,
  add column if not exists rappel_le timestamptz,                 -- instant exact, calculé par le téléphone
  add column if not exists rappel_envoye timestamptz,             -- dernier rappel_le envoyé aux iPhone (serveur seulement)
  add column if not exists assigne_a uuid references auth.users(id) on delete set null,
  add column if not exists repetition text check (repetition in ('jour','semaine','mois','an')),
  add column if not exists jour_mois smallint check (jour_mois between 1 and 31),  -- le 31 reste le 31 après février
  add column if not exists derniere_le timestamptz,               -- dernière fois qu'une tâche répétée a été faite
  add column if not exists urgent boolean not null default false,
  add column if not exists depense boolean not null default false,
  add column if not exists montant numeric(14,2) check (montant >= 0);
create index if not exists taches_assigne_idx on public.taches (assigne_a);
create index if not exists taches_rappel_idx on public.taches (rappel_le) where rappel_le is not null and valide_le is null;

grant update (texte, echeance, rappel_le, assigne_a, repetition, jour_mois, derniere_le, urgent, depense, montant)
  on public.taches to authenticated;

-- iPhone : abonnements aux notifications (Android programme ses rappels sur le téléphone, sans serveur).
-- Seules les adresses d'Apple sont acceptées : le serveur n'écrit jamais ailleurs.
create table if not exists public.push_abonnements (
  endpoint text primary key check (length(endpoint) <= 1000 and endpoint ~ '^https://([a-z0-9-]+\.)*push\.apple\.com/'),
  user_id uuid not null references auth.users(id) on delete cascade,
  p256dh text not null check (length(p256dh) <= 200),
  auth text not null check (length(auth) <= 100),
  created_at timestamptz not null default now()
);
create index if not exists push_abonnements_user_idx on public.push_abonnements (user_id);
alter table public.push_abonnements enable row level security;
revoke all on public.push_abonnements from public, anon, authenticated;   -- accès par les fonctions ci-dessous

-- Clés d'envoi (VAPID), créées par la fonction « rappels » à son premier appel. Seule la clé publique est lisible.
create table if not exists public.push_cle (id int primary key default 1 check (id = 1), publique text not null, privee text not null);
alter table public.push_cle enable row level security;
revoke all on public.push_cle from public, anon, authenticated;
grant select, insert, update on public.push_cle to service_role;
create or replace function public.mz_push_cle() returns text
language sql stable security definer set search_path = '' as $$ select publique from public.push_cle $$;
revoke execute on function public.mz_push_cle() from public, anon;
grant execute on function public.mz_push_cle() to authenticated;

-- Le téléphone reçoit les rappels de la personne connectée (la dernière, s'il change de compte)
create or replace function public.mz_push_abonner(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.mz_is_member() then raise exception 'Réservé aux membres' using errcode = 'P0001'; end if;
  insert into public.push_abonnements (endpoint, user_id, p256dh, auth) values (p_endpoint, auth.uid(), p_p256dh, p_auth)
    on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
end $$;
create or replace function public.mz_push_desabonner(p_endpoint text) returns void
language sql security definer set search_path = '' as $$
  delete from public.push_abonnements where endpoint = p_endpoint and user_id = (select auth.uid());
$$;
revoke execute on function public.mz_push_abonner(text, text, text), public.mz_push_desabonner(text) from public, anon;
grant execute on function public.mz_push_abonner(text, text, text), public.mz_push_desabonner(text) to authenticated;

-- Rappels arrivés à l'heure. Destinataire : la personne chargée, sinon l'auteur, s'il voit toujours le projet.
create or replace view public.mz__rappels_dus with (security_invoker = true) as
  select t.id, t.projet_id, t.texte, t.rappel_le, coalesce(t.assigne_a, t.created_by) as dest
  from public.taches t
  where t.valide_le is null and t.rappel_le <= now() and t.rappel_le > now() - interval '2 hours'
    and t.rappel_envoye is distinct from t.rappel_le
    and exists (select 1 from public.push_abonnements a where a.user_id = coalesce(t.assigne_a, t.created_by))
    and (exists (select 1 from public.projet_membres m where m.projet_id = t.projet_id and m.user_id = coalesce(t.assigne_a, t.created_by))
      or exists (select 1 from public.members m where m.user_id = coalesce(t.assigne_a, t.created_by) and m.role = 'admin'));
revoke all on public.mz__rappels_dus from public, anon, authenticated;

-- Prend les rappels à envoyer et les marque : un rappel n'est jamais envoyé deux fois (serveur seulement)
create or replace function public.mz_prendre_rappels()
returns table (tache uuid, projet_id int, texte text, projet text, endpoint text, p256dh text, auth text)
language sql security definer set search_path = '' as $$
  with pris as (
    update public.taches t set rappel_envoye = d.rappel_le from public.mz__rappels_dus d
    where t.id = d.id and t.rappel_envoye is distinct from d.rappel_le
    returning t.id, t.projet_id, t.texte, d.dest
  )
  select p.id, p.projet_id, p.texte, pr.nom, a.endpoint, a.p256dh, a.auth
  from pris p join public.projets pr on pr.id = p.projet_id join public.push_abonnements a on a.user_id = p.dest;
$$;
revoke execute on function public.mz_prendre_rappels() from public, anon, authenticated;
grant execute on function public.mz_prendre_rappels() to service_role;
grant select, delete on public.push_abonnements to service_role;

-- Chaque minute, la fonction « rappels » n'est appelée que s'il y a quelque chose à envoyer
create extension if not exists pg_net;
select cron.schedule('rappels-taches', '* * * * *', $$
  select net.http_post(url := 'https://zwpbcgirvnsbxmtluwfc.supabase.co/functions/v1/rappels', body := '{}'::jsonb)
  where exists (select 1 from public.mz__rappels_dus)
$$);
