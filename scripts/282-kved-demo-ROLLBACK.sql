-- Wycofanie 282: znowu polski wzór PKD (NOT VALID, bo kody КВЕД bez litery zostają w bazie).
-- Kraju sprzedawcy nie cofamy: „PL” był błędną wartością domyślną.
ALTER TABLE public.companies DROP CONSTRAINT IF EXISTS companies_pkd_main_check;
ALTER TABLE public.companies
  ADD CONSTRAINT companies_pkd_main_check
  CHECK (pkd_main IS NULL OR pkd_main ~ '^[0-9]{2}\.[0-9]{2}\.[A-Z]$') NOT VALID;
