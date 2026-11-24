-- Cofnięcie 047
DROP TABLE IF EXISTS public.pkd_checks;
ALTER TABLE public.companies DROP COLUMN IF EXISTS pkd_updated_at;
ALTER TABLE public.companies DROP COLUMN IF EXISTS pkd_source;
ALTER TABLE public.companies DROP COLUMN IF EXISTS pkd_codes;
