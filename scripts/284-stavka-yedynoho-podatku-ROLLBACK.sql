-- Cofnięcie 284: firmy ze stawką 5% dostają NULL, bo stary warunek jej nie dopuszcza.
UPDATE public.companies SET ryczalt_rate = NULL WHERE ryczalt_rate = 5;
ALTER TABLE public.companies DROP CONSTRAINT IF EXISTS companies_ryczalt_rate_check;
ALTER TABLE public.companies ADD CONSTRAINT companies_ryczalt_rate_check
  CHECK (ryczalt_rate IS NULL OR ryczalt_rate = ANY (ARRAY[2, 3, 5.5, 8.5, 10, 12, 12.5, 14, 15, 17]::numeric[]));
