-- 154: Wysyłka JPK do MF z programu (bramka e-dokumenty.mf.gov.pl) i odbiór UPO
--   mf_submissions: jedna wysyłka pliku (JPK_V7, JPK_KR_PD…), numer referencyjny, status i UPO.
--   Zaszyfrowane części pliku trzymamy tylko do wysłania (potem kasowane). Danych autoryzujących nie zapisujemy.
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 154-wysylka-mf-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.mf_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  source text NOT NULL,
  source_id text NOT NULL,
  label text,
  env text NOT NULL DEFAULT 'prod' CHECK (env IN ('prod', 'test')),
  method text NOT NULL CHECK (method IN ('auth', 'signature')),
  status text NOT NULL DEFAULT 'prepared' CHECK (status IN ('prepared', 'sent', 'done', 'rejected', 'error')),
  file_name text NOT NULL,
  init_upload text NOT NULL,
  parts jsonb,
  reference_number text,
  status_code int,
  status_text text,
  upo text,
  error text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_mf_submissions_source ON public.mf_submissions(company_id, source, source_id);

ALTER TABLE public.mf_submissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mf_submissions FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on mf_submissions" ON public.mf_submissions;
CREATE POLICY "Service role full access on mf_submissions" ON public.mf_submissions FOR ALL TO service_role USING (true) WITH CHECK (true);

COMMIT;
