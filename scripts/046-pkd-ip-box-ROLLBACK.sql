-- Cofnięcie 046: usuwa PKD i IP Box, przywraca listę stawek ryczałtu bez 12,5%.
UPDATE public.companies SET ryczalt_rate = 12 WHERE ryczalt_rate = 12.5;
ALTER TABLE public.companies DROP CONSTRAINT IF EXISTS companies_ryczalt_rate_check;
ALTER TABLE public.companies ADD CONSTRAINT companies_ryczalt_rate_check
  CHECK (ryczalt_rate IS NULL OR ryczalt_rate IN (2, 3, 5.5, 8.5, 10, 12, 14, 15, 17));
ALTER TABLE public.companies DROP CONSTRAINT IF EXISTS companies_pkd_main_check;
ALTER TABLE public.companies DROP COLUMN IF EXISTS ip_box;
ALTER TABLE public.companies DROP COLUMN IF EXISTS pkd_main;
