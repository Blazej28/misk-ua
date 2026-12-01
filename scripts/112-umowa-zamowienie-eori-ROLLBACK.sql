-- Cofnięcie 112
ALTER TABLE public.sales_invoices DROP COLUMN IF EXISTS contract_number;
ALTER TABLE public.sales_invoices DROP COLUMN IF EXISTS contract_date;
ALTER TABLE public.sales_invoices DROP COLUMN IF EXISTS order_number;
ALTER TABLE public.sales_invoices DROP COLUMN IF EXISTS order_date;
ALTER TABLE public.sales_invoices DROP COLUMN IF EXISTS buyer_eori;
ALTER TABLE public.invoice_settings DROP COLUMN IF EXISTS eori_number;
