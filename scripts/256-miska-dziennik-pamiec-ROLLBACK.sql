-- ROLLBACK etapu 10 MiSKi
BEGIN;
DROP TABLE IF EXISTS public.miska_action_log;
ALTER TABLE public.miska_user_prefs DROP COLUMN IF EXISTS memory;
ALTER TABLE public.miska_user_prefs DROP COLUMN IF EXISTS ask_first;
COMMIT;
