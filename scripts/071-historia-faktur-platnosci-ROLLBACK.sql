-- Wycofanie 071. Usuwa wpłaty faktur z archiwum (same faktury w archiwum zostają),
-- wpłaty z importu do faktur z KSeF zostają jako „ręczne”.
BEGIN;
DELETE FROM public.sales_invoice_payments WHERE archived_invoice_id IS NOT NULL;
UPDATE public.sales_invoice_payments SET source = 'manual' WHERE source = 'import';
ALTER TABLE public.sales_invoice_payments DROP CONSTRAINT IF EXISTS sales_invoice_payments_source_check;
ALTER TABLE public.sales_invoice_payments
  ADD CONSTRAINT sales_invoice_payments_source_check CHECK (source IN ('manual', 'bank_file', 'bank_api'));
ALTER TABLE public.sales_invoice_payments DROP CONSTRAINT IF EXISTS sales_invoice_payments_one_invoice;
ALTER TABLE public.sales_invoice_payments
  ADD CONSTRAINT sales_invoice_payments_one_invoice CHECK (num_nonnulls(invoice_id, ksef_invoice_id) = 1);
DROP INDEX IF EXISTS public.idx_sip_archived;
DROP INDEX IF EXISTS public.idx_sip_import_batch;
ALTER TABLE public.sales_invoice_payments DROP COLUMN IF EXISTS archived_invoice_id, DROP COLUMN IF EXISTS import_batch_id;
ALTER TABLE public.ksef_imported_invoices DROP COLUMN IF EXISTS import_batch_id;
ALTER TABLE public.archived_invoices
  DROP COLUMN IF EXISTS ksef_number, DROP COLUMN IF EXISTS notes, DROP COLUMN IF EXISTS payment_status,
  DROP COLUMN IF EXISTS paid_amount, DROP COLUMN IF EXISTS paid_at, DROP COLUMN IF EXISTS retention_amount,
  DROP COLUMN IF EXISTS retention_due_date, DROP COLUMN IF EXISTS retention_released_at;
ALTER TABLE public.invoice_settings DROP COLUMN IF EXISTS only_this_app, DROP COLUMN IF EXISTS only_this_app_since;
COMMIT;
