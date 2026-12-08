-- Wycofanie UA 190 (port PL 210). Najpierw wycofaj kod (poprzednie wdrożenie w Vercel).
-- Pliki zostają; „inny wymagany dokument” przechodzi na „inny”, uwagi i statusy zatwierdzenia znikają.
BEGIN;

DROP TABLE IF EXISTS public.hr_required_documents;

UPDATE public.attendance_worker_documents SET kind = 'other' WHERE kind = 'required_other';
ALTER TABLE public.attendance_worker_documents DROP CONSTRAINT IF EXISTS attendance_worker_documents_kind_check;
ALTER TABLE public.attendance_worker_documents ADD CONSTRAINT attendance_worker_documents_kind_check
  CHECK (kind IN ('contract','annex','pit2','statement','id','medical','garnishment','sick_leave','termination',
                  'work_certificate','training','leave_request','other',
                  'height_work','psychotech','sanitary','license','certificate','diploma',
                  'residence_card','work_permit','passport'));

DROP INDEX IF EXISTS public.attendance_worker_documents_pending_idx;
ALTER TABLE public.attendance_worker_documents DROP CONSTRAINT IF EXISTS attendance_worker_documents_review_status_check;
ALTER TABLE public.attendance_worker_documents
  DROP COLUMN IF EXISTS notes,
  DROP COLUMN IF EXISTS review_status,
  DROP COLUMN IF EXISTS reviewed_by,
  DROP COLUMN IF EXISTS reviewed_at,
  DROP COLUMN IF EXISTS ai_proposal,
  DROP COLUMN IF EXISTS source,
  DROP COLUMN IF EXISTS expiry_reminder_2w_sent_at;

ALTER TABLE public.attendance_workers
  DROP COLUMN IF EXISTS medical_reminder_2w_sent_at,
  DROP COLUMN IF EXISTS legal_reminder_2w_sent_at;

COMMIT;
