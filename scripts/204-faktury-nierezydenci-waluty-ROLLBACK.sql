-- ROLLBACK 204: usuwa kolumny faktur dla nierezydentów i walutowych. Faktury i wpłaty zostają; kursy faktur bez zmian.
DROP INDEX IF EXISTS public.sales_invoices_classification_pending_idx;
ALTER TABLE public.sales_invoices DROP CONSTRAINT IF EXISTS sales_invoices_transaction_type_check;
ALTER TABLE public.sales_invoices DROP CONSTRAINT IF EXISTS sales_invoices_vies_status_check;
ALTER TABLE public.sales_invoices
  DROP COLUMN IF EXISTS exchange_rate_source,
  DROP COLUMN IF EXISTS transaction_type,
  DROP COLUMN IF EXISTS vies_status,
  DROP COLUMN IF EXISTS vies_checked_at,
  DROP COLUMN IF EXISTS vies_request_id,
  DROP COLUMN IF EXISTS vies_name,
  DROP COLUMN IF EXISTS vies_address,
  DROP COLUMN IF EXISTS classification_confirmed_at,
  DROP COLUMN IF EXISTS classification_confirmed_by,
  DROP COLUMN IF EXISTS classification_fingerprint,
  DROP COLUMN IF EXISTS classification_requested_at;
ALTER TABLE public.sales_invoice_payments
  DROP COLUMN IF EXISTS exchange_rate,
  DROP COLUMN IF EXISTS exchange_rate_date,
  DROP COLUMN IF EXISTS exchange_rate_table;
NOTIFY pgrst, 'reload schema';
