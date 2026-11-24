-- Wycofanie 051 (kod działa także bez tej kolumny).
ALTER TABLE public.sales_invoices DROP COLUMN IF EXISTS issuing_at;
