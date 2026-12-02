-- Wycofanie 127: usuwa wybór „komu zwrócić”, datę zwrotu i dane do przelewów zwrotów.
DROP TABLE IF EXISTS public.expense_refund_payees;
DROP INDEX IF EXISTS public.idx_ksef_imported_invoices_refund;
ALTER TABLE public.ksef_imported_invoices DROP COLUMN IF EXISTS refund_to, DROP COLUMN IF EXISTS refunded_at;
