-- 169-data-sprzedazy-ksef.sql – ROLLBACK
DROP TRIGGER IF EXISTS trg_ksef_invoice_sale_date ON public.ksef_imported_invoices;
DROP FUNCTION IF EXISTS public.ksef_invoice_set_sale_date();
DROP INDEX IF EXISTS public.ksef_imported_invoices_company_sale_date_idx;
ALTER TABLE public.ksef_imported_invoices DROP COLUMN IF EXISTS sale_date;
DROP FUNCTION IF EXISTS public.fa_sale_date(text, date);
