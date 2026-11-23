-- 039: badania lekarskie w kartotece Kadr
--  * attendance_workers: data badania, ważność orzeczenia, znaczniki wysłanych przypomnień
--  * attendance_worker_documents: nowy rodzaj pliku 'medical' (skan orzeczenia lekarskiego)
--  * client_notifications: typy 'medical_reminder' i 'contract_reminder' (ten drugi był używany
--    przez przypomnienia o końcu umowy, ale baza go nie przyjmowała)
-- Nie zmienia istniejących danych. Wycofanie: scripts/039-badania-lekarskie-ROLLBACK.sql
BEGIN;

ALTER TABLE public.attendance_workers
  ADD COLUMN IF NOT EXISTS medical_exam_date date,
  ADD COLUMN IF NOT EXISTS medical_exam_valid_until date,
  ADD COLUMN IF NOT EXISTS medical_reminder_month_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS medical_reminder_week_sent_at timestamptz;

ALTER TABLE public.attendance_worker_documents DROP CONSTRAINT IF EXISTS attendance_worker_documents_kind_check;
ALTER TABLE public.attendance_worker_documents ADD CONSTRAINT attendance_worker_documents_kind_check
  CHECK (kind IN ('contract','annex','pit2','statement','id','medical','other'));

ALTER TABLE public.client_notifications DROP CONSTRAINT IF EXISTS client_notifications_type_check;
ALTER TABLE public.client_notifications ADD CONSTRAINT client_notifications_type_check
  CHECK (type IN ('missing_documents','document_received','reminder','system','retention_reminder','bank_uncovered',
                  'tax_due','tax_missing_info','policy_reminder','payment_due','contract_reminder','medical_reminder'));

COMMIT;
