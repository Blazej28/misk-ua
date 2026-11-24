-- Wycofanie 052: faktury wracają do jednej serii (numery już nadane zostają).
ALTER TABLE public.sales_invoices DROP COLUMN IF EXISTS number_series;
ALTER TABLE public.sales_invoices DROP COLUMN IF EXISTS number_pattern;
