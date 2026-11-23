-- 030: dokumenty zleceniobiorców w jednym miejscu i przypomnienia o końcu umowy
--  * attendance_worker_documents: pliki przypisane do osoby z kartoteki (umowa, PIT-2, oświadczenia…),
--    przechowywane w magazynie invoice-attachments pod hr/<firma>/<osoba>/
--  * attendance_workers: znaczniki wysłanych przypomnień o końcu umowy (30 i 7 dni przed)
-- Tylko dodaje tabelę i kolumny. Wycofanie: scripts/030-dokumenty-zleceniobiorcow-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.attendance_worker_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  worker_id uuid NOT NULL REFERENCES public.attendance_workers(id) ON DELETE CASCADE,
  name text NOT NULL,
  kind text NOT NULL DEFAULT 'other' CHECK (kind IN ('contract','annex','pit2','statement','id','other')),
  storage_path text NOT NULL,
  mime_type text,
  size_bytes bigint,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_attendance_worker_documents_worker ON public.attendance_worker_documents(worker_id);

ALTER TABLE public.attendance_workers
  ADD COLUMN IF NOT EXISTS contract_reminder_month_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS contract_reminder_week_sent_at timestamptz;

ALTER TABLE public.attendance_worker_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.attendance_worker_documents FROM anon, authenticated;
GRANT ALL ON public.attendance_worker_documents TO service_role;

COMMIT;
