-- Connexion par nom d'utilisateur : l'identifiant est stocké ici, l'e-mail technique est <identifiant>@al-montazah.local
alter table public.members add column if not exists username text;
create unique index if not exists members_username_key on public.members (lower(username));
