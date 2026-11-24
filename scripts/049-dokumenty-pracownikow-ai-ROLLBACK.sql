-- Wycofanie 049. Pliki zostają; nowe rodzaje przechodzą na „inne”, odczyt AI i znaczniki znikają.
BEGIN;
DROP INDEX IF EXISTS public.attendance_worker_documents_open_idx;
UPDATE public.attendance_worker_documents SET kind = 'other'
  WHERE kind IN ('garnishment','sick_leave','termination','work_certificate','training','leave_request');
ALTER TABLE public.attendance_worker_documents DROP CONSTRAINT IF EXISTS attendance_worker_documents_kind_check;
ALTER TABLE public.attendance_worker_documents ADD CONSTRAINT attendance_worker_documents_kind_check
  CHECK (kind IN ('contract','annex','pit2','statement','id','medical','other'));
ALTER TABLE public.attendance_worker_documents
  DROP COLUMN IF EXISTS ai_summary,
  DROP COLUMN IF EXISTS ai_actions,
  DROP COLUMN IF EXISTS ai_deadline,
  DROP COLUMN IF EXISTS important,
  DROP COLUMN IF EXISTS handled_at,
  DROP COLUMN IF EXISTS handled_by;
COMMIT;
