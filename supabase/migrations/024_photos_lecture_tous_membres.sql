-- 024 : choix de l'administratrice : tout membre peut voir les photos (justificatifs) de tous les projets.
-- Annule la restriction par projet de 023 (et de 019 pour transaction_photos).
drop policy if exists justificatifs_read on storage.objects;
create policy justificatifs_read on storage.objects for select to authenticated
  using (bucket_id = 'justificatifs' and (select public.mz_is_member()));
drop policy if exists photos_read on public.transaction_photos;
create policy photos_read on public.transaction_photos for select to authenticated using ((select public.mz_is_member()));
