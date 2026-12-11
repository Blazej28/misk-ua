DROP INDEX IF EXISTS public.idx_ksef_imported_invoices_related;
ALTER TABLE public.ksef_imported_invoices DROP COLUMN IF EXISTS related_invoice_set_at, DROP COLUMN IF EXISTS related_invoice_id;
