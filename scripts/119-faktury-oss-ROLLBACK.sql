-- Cofnięcie 119 (faktury OSS). Faktury OSS zostają, tracą tylko oznaczenie kraju i rodzaju (stawki 'OSS x' w pozycjach zostają).
DROP INDEX IF EXISTS public.sales_invoices_oss_idx;
ALTER TABLE public.sales_invoices DROP CONSTRAINT IF EXISTS sales_invoices_oss_supply_check;
ALTER TABLE public.sales_invoices DROP COLUMN IF EXISTS oss_supply;
ALTER TABLE public.sales_invoices DROP COLUMN IF EXISTS oss_country;
