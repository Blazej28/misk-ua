-- ROLLBACK 281 (UA): badania sprzętu (tabela znika, pliki zostają w Moich dokumentach) i rodzaje uprawnień operatorów.
-- Dokumenty z nowymi rodzajami wracają do zbiorczego „Uprawnienia (SEP, UDT, operator, prawo jazdy…)” (license).
-- Wymagania stanowisk z nowymi rodzajami są usuwane. Przypomnienia MiSKI badań: odwołane.
BEGIN;

UPDATE public.miska_reminders SET status = 'cancelled'
WHERE status = 'pending' AND link = '/client/badania-sprzetu';
DROP TABLE IF EXISTS public.equipment_inspections;

UPDATE public.attendance_worker_documents SET kind = 'license'
WHERE kind IN ('udt_operator','sep','driving_license','operator_authorization');
DELETE FROM public.hr_required_documents
WHERE kind IN ('udt_operator','sep','driving_license','operator_authorization');

ALTER TABLE public.attendance_worker_documents DROP CONSTRAINT IF EXISTS attendance_worker_documents_kind_check;
ALTER TABLE public.attendance_worker_documents ADD CONSTRAINT attendance_worker_documents_kind_check
  CHECK (kind IN ('contract','annex','pit2','statement','id','medical','garnishment','sick_leave','termination',
                  'work_certificate','training','leave_request','other',
                  'height_work','psychotech','sanitary','license','certificate','diploma',
                  'residence_card','work_permit','passport','required_other'));

COMMIT;
