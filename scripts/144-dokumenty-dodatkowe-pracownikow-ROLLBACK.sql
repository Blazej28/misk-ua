-- Wycofanie 144. Pliki zostają; nowe rodzaje przechodzą na „inne” (badania na „Orzeczenie lekarskie”,
-- uprawnienia/certyfikaty/dyplomy na „Szkolenie”, dokumenty pobytowe na „Dokument tożsamości / pobytu”),
-- znikają daty ważności, numery i znacznik archiwum (zarchiwizowane osoby zostają jako nieaktywne).
BEGIN;
UPDATE public.attendance_worker_documents SET kind = 'medical' WHERE kind IN ('height_work','psychotech','sanitary');
UPDATE public.attendance_worker_documents SET kind = 'training' WHERE kind IN ('license','certificate','diploma');
UPDATE public.attendance_worker_documents SET kind = 'id' WHERE kind IN ('residence_card','work_permit','passport');
ALTER TABLE public.attendance_worker_documents DROP CONSTRAINT IF EXISTS attendance_worker_documents_kind_check;
ALTER TABLE public.attendance_worker_documents ADD CONSTRAINT attendance_worker_documents_kind_check
  CHECK (kind IN ('contract','annex','pit2','statement','id','medical','garnishment','sick_leave','termination',
                  'work_certificate','training','leave_request','other'));
DROP INDEX IF EXISTS public.attendance_worker_documents_valid_idx;
ALTER TABLE public.attendance_worker_documents
  DROP COLUMN IF EXISTS replaced_by,
  DROP COLUMN IF EXISTS title,
  DROP COLUMN IF EXISTS doc_number,
  DROP COLUMN IF EXISTS issued_on,
  DROP COLUMN IF EXISTS valid_until,
  DROP COLUMN IF EXISTS expiry_reminder_month_sent_at,
  DROP COLUMN IF EXISTS expiry_reminder_week_sent_at;
ALTER TABLE public.attendance_workers DROP COLUMN IF EXISTS archived_at;
COMMIT;
