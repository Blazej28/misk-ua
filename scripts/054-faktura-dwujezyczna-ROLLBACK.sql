-- Wycofanie 054: faktury wracają do wydruku tylko po polsku.
ALTER TABLE public.sales_invoices DROP COLUMN IF EXISTS doc_language;
ALTER TABLE public.invoice_settings DROP COLUMN IF EXISTS invoice_language;
