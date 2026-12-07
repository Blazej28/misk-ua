-- Wycofanie 170 (UA): faktury wracają do rysowania bieżącym logo firmy (szablon jest jeden, wygląd się nie zmienia).
BEGIN;
ALTER TABLE public.sales_invoices DROP COLUMN IF EXISTS print_logo_id;
ALTER TABLE public.sales_invoices DROP COLUMN IF EXISTS print_template;
DROP TABLE IF EXISTS public.invoice_print_logos;
COMMIT;
