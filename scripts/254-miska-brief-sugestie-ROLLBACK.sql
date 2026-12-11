-- ROLLBACK MiSKa etap 5
BEGIN;
DROP TABLE IF EXISTS public.miska_suggestions;
DROP TABLE IF EXISTS public.miska_anomaly_dismissed;
DROP TABLE IF EXISTS public.miska_user_prefs;
ALTER TABLE public.miska_reminders DROP COLUMN IF EXISTS kind;
COMMIT;
