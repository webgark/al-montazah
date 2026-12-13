-- Photos / justificatifs attachés aux opérations
create table public.transaction_photos (
  id bigserial primary key,
  transaction_id bigint not null references public.transactions(id) on delete cascade,
  path text not null unique,
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index on public.transaction_photos (transaction_id);
create index on public.transaction_photos (created_by);

-- L'utilisateur peut-il écrire sur cette opération ? (admin, ou opération de son portefeuille)
create or replace function public.mz_can_write_tx(p_tx bigint) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.transactions t
    join public.members m on m.user_id = (select auth.uid())
    where t.id = p_tx and (m.role = 'admin' or t.wallet_id = m.wallet_id)
  );
$$;
revoke execute on function public.mz_can_write_tx(bigint) from public, anon;
grant execute on function public.mz_can_write_tx(bigint) to authenticated;

alter table public.transaction_photos enable row level security;
create policy photos_read on public.transaction_photos for select to authenticated using ((select public.mz_is_member()));
create policy photos_insert on public.transaction_photos for insert to authenticated with check (public.mz_can_write_tx(transaction_id));
create policy photos_delete on public.transaction_photos for delete to authenticated using (public.mz_can_write_tx(transaction_id));
revoke all on public.transaction_photos from anon;

-- Bucket privé (images uniquement, 5 Mo max). Chemin : <id_operation>/<fichier>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('justificatifs', 'justificatifs', false, 5242880, array['image/jpeg','image/png','image/webp','image/heic','image/heif'])
on conflict (id) do nothing;

create policy justificatifs_read on storage.objects for select to authenticated
  using (bucket_id = 'justificatifs' and (select public.mz_is_member()));
create policy justificatifs_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'justificatifs' and (storage.foldername(name))[1] ~ '^[0-9]+$'
              and public.mz_can_write_tx(((storage.foldername(name))[1])::bigint));
create policy justificatifs_delete on storage.objects for delete to authenticated
  using (bucket_id = 'justificatifs' and (storage.foldername(name))[1] ~ '^[0-9]+$'
         and public.mz_can_write_tx(((storage.foldername(name))[1])::bigint));
