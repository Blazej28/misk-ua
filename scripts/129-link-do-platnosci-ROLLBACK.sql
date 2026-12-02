-- Wycofanie 129: usuwa znacznik linku do płatności z faktur sprzedaży
ALTER TABLE public.sales_invoices DROP COLUMN IF EXISTS payment_link;
