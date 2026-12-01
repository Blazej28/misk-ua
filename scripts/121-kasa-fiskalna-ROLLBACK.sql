-- Wycofanie 121: kasa fiskalna znów włączona we wszystkich firmach (jak przed zmianą). Raporty z kasy zostają.
ALTER TABLE public.companies ALTER COLUMN disabled_modules SET DEFAULT '{site_workers}'::text[];
UPDATE public.companies SET disabled_modules = array_remove(disabled_modules, 'cash_register') WHERE 'cash_register' = ANY (disabled_modules);
