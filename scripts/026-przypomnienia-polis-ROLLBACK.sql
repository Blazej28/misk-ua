-- Wycofanie 026. Powiadomienia typu 'policy_reminder' zamieniamy na 'reminder' (nie są usuwane),
-- żeby przywrócone ograniczenie typu dało się założyć.
BEGIN;
UPDATE public.client_notifications SET type = 'reminder' WHERE type = 'policy_reminder';
ALTER TABLE public.client_notifications DROP CONSTRAINT IF EXISTS client_notifications_type_check;
ALTER TABLE public.client_notifications ADD CONSTRAINT client_notifications_type_check
  CHECK (type IN ('missing_documents', 'document_received', 'reminder', 'system', 'retention_reminder',
                  'bank_uncovered', 'tax_due', 'tax_missing_info'));
ALTER TABLE public.insurance_policies
  DROP COLUMN IF EXISTS reminders_enabled,
  DROP COLUMN IF EXISTS reminder_month_sent_at,
  DROP COLUMN IF EXISTS reminder_week_sent_at;
COMMIT;
