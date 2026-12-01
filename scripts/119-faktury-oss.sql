-- 119: faktury w procedurze OSS (sprzedaż B2C na odległość w UE, stawka VAT kraju konsumenta)
-- oss_country = kod kraju UE konsumpcji (np. DE); NULL = zwykła faktura.
-- oss_supply  = 'services' (usługi) albo 'goods' (sprzedaż towarów na odległość) – podział w VIU-DO.
-- Pozycje OSS mają stawkę zapisaną jako 'OSS <procent>' (np. 'OSS 19') w sales_invoice_items.vat_rate.
ALTER TABLE public.sales_invoices ADD COLUMN IF NOT EXISTS oss_country text;
ALTER TABLE public.sales_invoices ADD COLUMN IF NOT EXISTS oss_supply text;
ALTER TABLE public.sales_invoices DROP CONSTRAINT IF EXISTS sales_invoices_oss_supply_check;
ALTER TABLE public.sales_invoices ADD CONSTRAINT sales_invoices_oss_supply_check CHECK (oss_supply IS NULL OR oss_supply IN ('goods','services'));
CREATE INDEX IF NOT EXISTS sales_invoices_oss_idx ON public.sales_invoices (company_id, issue_date) WHERE oss_country IS NOT NULL;
