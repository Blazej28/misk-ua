-- Wycofanie 152: usuwa ustawienia JPK_KR_PD i ręczne znaczniki kont (zapisy księgowe zostają).
BEGIN;
DROP TABLE IF EXISTS public.gl_jpk_settings;
ALTER TABLE public.gl_accounts DROP COLUMN IF EXISTS jpk_pd;
ALTER TABLE public.gl_accounts DROP COLUMN IF EXISTS jpk_marker2;
ALTER TABLE public.gl_accounts DROP COLUMN IF EXISTS jpk_marker;
COMMIT;
