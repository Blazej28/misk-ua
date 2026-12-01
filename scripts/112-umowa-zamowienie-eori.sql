-- 112: Faktury sprzedaży – numer i data umowy, numer i data zamówienia (FA(3) WarunkiTransakcji), EORI nabywcy (Podmiot2/NrEORI);
-- ustawienia faktur – EORI sprzedawcy (Podmiot1/NrEORI).
ALTER TABLE public.sales_invoices ADD COLUMN IF NOT EXISTS contract_number text;
ALTER TABLE public.sales_invoices ADD COLUMN IF NOT EXISTS contract_date date;
ALTER TABLE public.sales_invoices ADD COLUMN IF NOT EXISTS order_number text;
ALTER TABLE public.sales_invoices ADD COLUMN IF NOT EXISTS order_date date;
ALTER TABLE public.sales_invoices ADD COLUMN IF NOT EXISTS buyer_eori text;
ALTER TABLE public.invoice_settings ADD COLUMN IF NOT EXISTS eori_number text;
