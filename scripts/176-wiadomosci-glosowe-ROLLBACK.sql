-- ROLLBACK 176: usuwa tabelę voice_messages i pusty magazyn „voice-messages”.
-- Najpierw wycofaj kod (poprzednie wdrożenie w Vercel). Aplikacja bez tabeli działa dalej (bez zapisu nagrań).
-- Magazyn z plikami nie zostanie usunięty: opróżnij go w Supabase → Storage → voice-messages i uruchom ponownie.
BEGIN;

DROP TABLE IF EXISTS public.voice_messages;
DELETE FROM storage.buckets
WHERE id = 'voice-messages'
  AND NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'voice-messages');

COMMIT;
