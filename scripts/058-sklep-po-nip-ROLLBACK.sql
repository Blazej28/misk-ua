DROP TRIGGER IF EXISTS trg_ksef_invoice_default_store ON public.ksef_imported_invoices;
DROP FUNCTION IF EXISTS public.ksef_invoice_default_store();
DROP INDEX IF EXISTS public.idx_ksef_imported_company_nip;
