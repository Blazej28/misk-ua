-- ROLLBACK UA 224: faktury między firmami w MiSK.
-- Faktury dostarczone z MiSK (origin 'misk') zostają w Zakupach jako zwykłe faktury spoza KSeF (origin 'photo').
DROP TABLE IF EXISTS public.misk_invoice_deliveries;
UPDATE public.ksef_imported_invoices SET origin = 'photo' WHERE origin = 'misk';
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.ksef_imported_invoices'::regclass AND conname = 'ksef_imported_invoices_origin_check') THEN
    ALTER TABLE public.ksef_imported_invoices DROP CONSTRAINT ksef_imported_invoices_origin_check;
    ALTER TABLE public.ksef_imported_invoices ADD CONSTRAINT ksef_imported_invoices_origin_check CHECK (origin = ANY (ARRAY['ksef'::text, 'photo'::text]));
  END IF;
END $$;
DROP INDEX IF EXISTS public.idx_ksef_imported_invoices_misk_sales;
ALTER TABLE public.ksef_imported_invoices DROP COLUMN IF EXISTS misk_sales_invoice_id, DROP COLUMN IF EXISTS misk_seller_company_id;
