-- Wycofanie 167: usuwa magazyn „upload-staging” (pliki w drodze do API, nic trwałego).
-- Najpierw wycofaj kod (poprzednie wdrożenie w Vercel), bo nowa wersja sama tworzy magazyn od nowa.
-- Magazyn z plikami nie zostanie usunięty: opróżnij go w Supabase → Storage → upload-staging i uruchom ponownie.
BEGIN;
DELETE FROM storage.buckets
WHERE id = 'upload-staging'
  AND NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'upload-staging');
COMMIT;
