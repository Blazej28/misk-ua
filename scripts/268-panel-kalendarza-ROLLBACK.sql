-- ROLLBACK: panel kalendarza
BEGIN;
DROP TABLE IF EXISTS public.calendar_task_done;
ALTER TABLE public.miska_user_prefs DROP COLUMN IF EXISTS calendar_layout;
COMMIT;
