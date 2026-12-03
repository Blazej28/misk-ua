-- 144: dokumenty dodatkowe w kartotece pracownika (Kadry → Listy obecności → Kartoteka → „Dokumenty dodatkowe”)
--  * attendance_worker_documents: nazwa/opis, numer, data wydania, „ważny do” i znaczniki przypomnień (30 i 7 dni przed),
--    „zastąpiony przez” (po odnowieniu stary dokument zostaje w historii, ale nie przypomina)
--  * nowe rodzaje: badania wysokościowe, psychotechniczne, sanitarno-epidemiologiczne, uprawnienia, certyfikat, dyplom,
--    karta pobytu / wiza, zezwolenie na pracę, paszport
--  * attendance_workers.archived_at: osoba z dokumentami przy „Usuń” trafia do archiwum zamiast znikać
--    (dokumentację przechowujemy co najmniej 10 lat)
-- Tylko dodaje kolumny i rodzaje, nic nie kasuje. Można uruchomić wielokrotnie.
-- Wycofanie: scripts/144-dokumenty-dodatkowe-pracownikow-ROLLBACK.sql
BEGIN;

ALTER TABLE public.attendance_worker_documents
  ADD COLUMN IF NOT EXISTS title text,
  ADD COLUMN IF NOT EXISTS doc_number text,
  ADD COLUMN IF NOT EXISTS issued_on date,
  ADD COLUMN IF NOT EXISTS valid_until date,
  ADD COLUMN IF NOT EXISTS expiry_reminder_month_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS expiry_reminder_week_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS replaced_by uuid REFERENCES public.attendance_worker_documents(id) ON DELETE SET NULL;

ALTER TABLE public.attendance_worker_documents DROP CONSTRAINT IF EXISTS attendance_worker_documents_kind_check;
ALTER TABLE public.attendance_worker_documents ADD CONSTRAINT attendance_worker_documents_kind_check
  CHECK (kind IN ('contract','annex','pit2','statement','id','medical','garnishment','sick_leave','termination',
                  'work_certificate','training','leave_request','other',
                  'height_work','psychotech','sanitary','license','certificate','diploma',
                  'residence_card','work_permit','passport'));

CREATE INDEX IF NOT EXISTS attendance_worker_documents_valid_idx
  ON public.attendance_worker_documents (valid_until) WHERE valid_until IS NOT NULL AND replaced_by IS NULL;

ALTER TABLE public.attendance_workers ADD COLUMN IF NOT EXISTS archived_at timestamptz;

COMMIT;
