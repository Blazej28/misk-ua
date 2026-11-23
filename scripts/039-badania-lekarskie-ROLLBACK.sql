-- Wycofanie 039. Skany orzeczeń zostają jako „inne”, powiadomienia o badaniach i umowach przechodzą na „reminder”.
BEGIN;
UPDATE public.attendance_worker_documents SET kind = 'other' WHERE kind = 'medical';
ALTER TABLE public.attendance_worker_documents DROP CONSTRAINT IF EXISTS attendance_worker_documents_kind_check;
ALTER TABLE public.attendance_worker_documents ADD CONSTRAINT attendance_worker_documents_kind_check
  CHECK (kind IN ('contract','annex','pit2','statement','id','other'));

UPDATE public.client_notifications SET type = 'reminder' WHERE type IN ('medical_reminder','contract_reminder');
ALTER TABLE public.client_notifications DROP CONSTRAINT IF EXISTS client_notifications_type_check;
ALTER TABLE public.client_notifications ADD CONSTRAINT client_notifications_type_check
  CHECK (type IN ('missing_documents','document_received','reminder','system','retention_reminder','bank_uncovered',
                  'tax_due','tax_missing_info','policy_reminder','payment_due'));

ALTER TABLE public.attendance_workers
  DROP COLUMN IF EXISTS medical_exam_date,
  DROP COLUMN IF EXISTS medical_exam_valid_until,
  DROP COLUMN IF EXISTS medical_reminder_month_sent_at,
  DROP COLUMN IF EXISTS medical_reminder_week_sent_at;
COMMIT;
