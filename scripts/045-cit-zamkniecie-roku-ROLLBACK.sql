-- Wycofanie 045: usuwa ustawienia i korekty CIT oraz oznaczenia NKUP/NPNP na kontach. Dekrety zostają.
BEGIN;
DROP TABLE IF EXISTS public.cit_adjustments;
DROP TABLE IF EXISTS public.cit_settings;
ALTER TABLE public.gl_accounts DROP CONSTRAINT IF EXISTS gl_accounts_tax_flag_check;
ALTER TABLE public.gl_accounts DROP COLUMN IF EXISTS tax_flag;
COMMIT;
