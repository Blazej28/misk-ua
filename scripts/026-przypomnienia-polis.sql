-- 026: przypomnienia o kończącej się polisie (30 i 7 dni przed końcem).
--  * insurance_policies: reminders_enabled (domyślnie włączone) i znaczniki wysłanych przypomnień,
--  * client_notifications.type: dopuszcza 'policy_reminder'.
-- Tylko dodawanie kolumn z domyślnymi wartościami i rozszerzenie listy typów: nic nie jest usuwane.
-- Wycofanie: scripts/026-przypomnienia-polis-ROLLBACK.sql
BEGIN;

ALTER TABLE public.insurance_policies
  ADD COLUMN IF NOT EXISTS reminders_enabled BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS reminder_month_sent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reminder_week_sent_at TIMESTAMPTZ;

ALTER TABLE public.client_notifications DROP CONSTRAINT IF EXISTS client_notifications_type_check;
ALTER TABLE public.client_notifications ADD CONSTRAINT client_notifications_type_check
  CHECK (type IN ('missing_documents', 'document_received', 'reminder', 'system', 'retention_reminder',
                  'bank_uncovered', 'tax_due', 'tax_missing_info', 'policy_reminder'));

COMMIT;
