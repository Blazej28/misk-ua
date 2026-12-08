-- UA · baza misk-ua · migracja 190 · документація з охорони праці, медогляди, допуски (port PL 210)
--  * attendance_worker_documents: uwagi, status sprawdzenia odczytu AI (do zatwierdzenia / zatwierdzony / odrzucony),
--    kto i kiedy zatwierdził, propozycja AI (jsonb, tylko rodzaj, nazwa, numer i daty – bez danych medycznych),
--    źródło pliku (panel, WhatsApp, wgrywanie zbiorcze), przypomnienie 14 dni przed końcem ważności
--  * nowy rodzaj „required_other” (inny wymagany dokument, np. oświadczenie o zapoznaniu z ryzykiem zawodowym)
--  * attendance_workers: przypomnienia 14 dni przed końcem badań lekarskich i legalnego pobytu/pracy
--  * hr_required_documents: lista dokumentów wymaganych na stanowiskach (stanowisko '*' = wszyscy w firmie)
-- Istniejące dokumenty dostają status „zatwierdzony”. Nic nie jest kasowane. Można uruchomić wielokrotnie.
-- Wycofanie: 190-dokumentacja-bhp-badania-ROLLBACK.sql
BEGIN;

ALTER TABLE public.attendance_worker_documents
  ADD COLUMN IF NOT EXISTS notes text,
  ADD COLUMN IF NOT EXISTS review_status text NOT NULL DEFAULT 'approved',
  ADD COLUMN IF NOT EXISTS reviewed_by text,
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS ai_proposal jsonb,
  ADD COLUMN IF NOT EXISTS source text,
  ADD COLUMN IF NOT EXISTS expiry_reminder_2w_sent_at timestamptz;

ALTER TABLE public.attendance_worker_documents DROP CONSTRAINT IF EXISTS attendance_worker_documents_review_status_check;
ALTER TABLE public.attendance_worker_documents ADD CONSTRAINT attendance_worker_documents_review_status_check
  CHECK (review_status IN ('pending','approved','rejected'));

ALTER TABLE public.attendance_worker_documents DROP CONSTRAINT IF EXISTS attendance_worker_documents_kind_check;
ALTER TABLE public.attendance_worker_documents ADD CONSTRAINT attendance_worker_documents_kind_check
  CHECK (kind IN ('contract','annex','pit2','statement','id','medical','garnishment','sick_leave','termination',
                  'work_certificate','training','leave_request','other',
                  'height_work','psychotech','sanitary','license','certificate','diploma',
                  'residence_card','work_permit','passport','required_other'));

CREATE INDEX IF NOT EXISTS attendance_worker_documents_pending_idx
  ON public.attendance_worker_documents (company_id) WHERE review_status = 'pending';

ALTER TABLE public.attendance_workers
  ADD COLUMN IF NOT EXISTS medical_reminder_2w_sent_at timestamptz,
  ADD COLUMN IF NOT EXISTS legal_reminder_2w_sent_at timestamptz;

-- Typ id firmy jak w bazie (w bazach MiSK: text)
DO $$
DECLARE company_type text;
BEGIN
  SELECT format_type(a.atttypid, a.atttypmod) INTO company_type FROM pg_attribute a
  WHERE a.attrelid = 'public.companies'::regclass AND a.attname = 'id';
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.hr_required_documents (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %1$s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      position text NOT NULL DEFAULT '*',
      kind text NOT NULL,
      title text,
      created_by text,
      created_at timestamptz NOT NULL DEFAULT now()
    )$f$, company_type);
END $$;

COMMENT ON TABLE public.hr_required_documents IS 'Dokumenty wymagane na stanowiskach (BHP, badania, uprawnienia). position ''*'' = wszyscy pracownicy firmy.';
CREATE UNIQUE INDEX IF NOT EXISTS hr_required_documents_uniq ON public.hr_required_documents (company_id, lower(position), kind);

-- Dostęp tylko przez serwer (jak inne tabele): RLS bez polityk, bez praw anon/authenticated
ALTER TABLE public.hr_required_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hr_required_documents FROM anon, authenticated;

COMMIT;
