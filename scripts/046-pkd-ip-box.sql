-- 046: główne PKD i ulga IP Box w firmie; stawka ryczałtu 12,5% (najem ponad 100 000 zł, usługi ponad limit).
-- Od formy prawnej, opodatkowania i ewidencji zależą moduły księgowości (KPiR / pełna księgowość / CIT).
-- Cofnięcie: scripts/046-pkd-ip-box-ROLLBACK.sql

ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS pkd_main text;
ALTER TABLE public.companies ADD COLUMN IF NOT EXISTS ip_box boolean NOT NULL DEFAULT false;

ALTER TABLE public.companies DROP CONSTRAINT IF EXISTS companies_pkd_main_check;
ALTER TABLE public.companies ADD CONSTRAINT companies_pkd_main_check
  CHECK (pkd_main IS NULL OR pkd_main ~ '^[0-9]{2}\.[0-9]{2}\.[A-Z]$');

ALTER TABLE public.companies DROP CONSTRAINT IF EXISTS companies_ryczalt_rate_check;
ALTER TABLE public.companies ADD CONSTRAINT companies_ryczalt_rate_check
  CHECK (ryczalt_rate IS NULL OR ryczalt_rate IN (2, 3, 5.5, 8.5, 10, 12, 12.5, 14, 15, 17));
