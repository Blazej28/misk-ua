-- 048: podpisy umów w Kadrach (kartoteka zleceniobiorców i pracowników)
--  * attendance_workers.contract_sign_status: 'to_sign' (wgrana do podpisu) → 'signed' (podpisana przez
--    pracownika i właściciela, czeka na skan) → 'scanned' (skan podpisanej umowy wgrany); NULL = nie śledzimy
--  * contract_sign_since: od kiedy umowa jest w obecnym stanie (licznik przypomnień)
--  * contract_sign_reminder_sent_at: ostatnie przypomnienie (co 3 dni, dopóki nie ma skanu)
--  * attendance_worker_documents.signed: czy plik to skan PODPISANEJ umowy
-- Nie zmienia istniejących danych. Wycofanie: scripts/048-podpisy-umow-ROLLBACK.sql
BEGIN;

ALTER TABLE public.attendance_workers
  ADD COLUMN IF NOT EXISTS contract_sign_status text,
  ADD COLUMN IF NOT EXISTS contract_sign_since timestamptz,
  ADD COLUMN IF NOT EXISTS contract_sign_reminder_sent_at timestamptz;

ALTER TABLE public.attendance_workers DROP CONSTRAINT IF EXISTS attendance_workers_contract_sign_status_check;
ALTER TABLE public.attendance_workers ADD CONSTRAINT attendance_workers_contract_sign_status_check
  CHECK (contract_sign_status IS NULL OR contract_sign_status IN ('to_sign','signed','scanned'));

CREATE INDEX IF NOT EXISTS attendance_workers_sign_pending_idx
  ON public.attendance_workers (company_id) WHERE contract_sign_status IN ('to_sign','signed');

ALTER TABLE public.attendance_worker_documents
  ADD COLUMN IF NOT EXISTS signed boolean NOT NULL DEFAULT false;

COMMIT;
