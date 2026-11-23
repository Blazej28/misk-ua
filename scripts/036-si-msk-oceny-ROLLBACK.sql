-- Wycofanie 036. UWAGA: usuwa zapisane pytania, odpowiedzi, oceny i zgłoszenia SI MSK.
--   SELECT count(*) FROM public.ai_assistant_answers;
BEGIN;
DROP TABLE IF EXISTS public.ai_assistant_answers;
COMMIT;
