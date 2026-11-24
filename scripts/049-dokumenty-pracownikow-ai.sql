-- 049: dokumenty pracowników z odczytem AI (Kadry → Dokumenty kadrowe)
--  * nowe rodzaje plików: zajęcie komornicze, zwolnienie lekarskie, wypowiedzenie, świadectwo pracy, szkolenie/BHP, wniosek urlopowy
--  * attendance_worker_documents: streszczenie AI, lista rzeczy do zrobienia, termin, „ważne” (powiadomienie księgowej)
--    i znacznik „załatwione”
-- Nie zmienia istniejących danych. Wycofanie: scripts/049-dokumenty-pracownikow-ai-ROLLBACK.sql
BEGIN;

ALTER TABLE public.attendance_worker_documents
  ADD COLUMN IF NOT EXISTS ai_summary text,
  ADD COLUMN IF NOT EXISTS ai_actions jsonb,
  ADD COLUMN IF NOT EXISTS ai_deadline date,
  ADD COLUMN IF NOT EXISTS important boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS handled_at timestamptz,
  ADD COLUMN IF NOT EXISTS handled_by uuid;

ALTER TABLE public.attendance_worker_documents DROP CONSTRAINT IF EXISTS attendance_worker_documents_kind_check;
ALTER TABLE public.attendance_worker_documents ADD CONSTRAINT attendance_worker_documents_kind_check
  CHECK (kind IN ('contract','annex','pit2','statement','id','medical','garnishment','sick_leave','termination',
                  'work_certificate','training','leave_request','other'));

CREATE INDEX IF NOT EXISTS attendance_worker_documents_open_idx
  ON public.attendance_worker_documents (company_id) WHERE important AND handled_at IS NULL;

COMMIT;
