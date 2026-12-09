-- ROLLBACK UA 217: usuwa pieczątki i podpisy odwzorowane (tabele company_stamps, company_stamp_uses) i pusty magazyn „company-stamps”.
-- Najpierw wycofaj kod (poprzednie wdrożenie w Vercel). Podpisane już PDF-y w „Moje dokumenty” i w Kadrach zostają.
-- Magazyn z obrazami nie zostanie usunięty, gdy coś w nim jest: opróżnij go w Supabase → Storage → company-stamps i uruchom ponownie.
BEGIN;
DROP TABLE IF EXISTS public.company_stamp_uses;
DROP TABLE IF EXISTS public.company_stamps;
DELETE FROM storage.buckets
WHERE id = 'company-stamps'
  AND NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'company-stamps');
COMMIT;
