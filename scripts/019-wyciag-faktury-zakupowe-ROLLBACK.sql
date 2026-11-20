-- Wycofanie 019: usuwa powiązania wydatków z fakturami zakupowymi i przywraca stare typy powiadomień.
-- Przed wycofaniem bazy wycofaj kod (poprzednie wdrożenie w Vercel).
-- Uwaga: kwoty zapłacone z wyciągu zostają w ksef_imported_invoices.paid_amount (status płatności się nie zmienia);
-- usuwane są tylko same powiązania z operacjami. Powiadomienia nowych typów zamieniamy na 'system'.

BEGIN;

UPDATE public.bank_transactions bt
   SET matched_amount = 0, status = 'new'
 WHERE bt.amount < 0
   AND EXISTS (SELECT 1 FROM public.purchase_invoice_payments p WHERE p.bank_transaction_id = bt.id);

DROP TABLE IF EXISTS public.purchase_invoice_payments;
DROP INDEX IF EXISTS public.idx_bank_transactions_import;

UPDATE public.client_notifications SET type = 'system' WHERE type IN ('retention_reminder', 'bank_uncovered');
ALTER TABLE public.client_notifications DROP CONSTRAINT IF EXISTS client_notifications_type_check;
ALTER TABLE public.client_notifications ADD CONSTRAINT client_notifications_type_check
  CHECK (type IN ('missing_documents', 'document_received', 'reminder', 'system'));

COMMIT;
