-- Wycofanie 027. Powiadomienia typu 'payment_due' zamieniamy na 'reminder' (nie są usuwane),
-- żeby przywrócone ograniczenie typu dało się założyć.
BEGIN;
UPDATE public.client_notifications SET type = 'reminder' WHERE type = 'payment_due';
ALTER TABLE public.client_notifications DROP CONSTRAINT IF EXISTS client_notifications_type_check;
ALTER TABLE public.client_notifications ADD CONSTRAINT client_notifications_type_check
  CHECK (type IN ('missing_documents', 'document_received', 'reminder', 'system', 'retention_reminder',
                  'bank_uncovered', 'tax_due', 'tax_missing_info', 'policy_reminder'));
DROP INDEX IF EXISTS public.idx_ksef_imported_due;
ALTER TABLE public.ksef_imported_invoices
  DROP COLUMN IF EXISTS due_date,
  DROP COLUMN IF EXISTS due_date_checked_at;
COMMIT;
