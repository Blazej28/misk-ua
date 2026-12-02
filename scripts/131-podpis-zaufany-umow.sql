-- 131: obieg podpisu umów Profilem Zaufanym (Kadry → Umowy)
--  * e_signatures: ile podpisów elektronicznych ma wgrany plik (1 = księgowa/firma, 2 = także pracownik); NULL = zwykły plik/skan
--  * signed_from_id: z której wersji powstała ta podpisana wersja (oryginał → 1 podpis → 2 podpisy)
--  * share_token / share_expires_at: link dla pracownika do pobrania i odesłania umowy podpisanej przez niego
-- Wycofanie: scripts/131-podpis-zaufany-umow-ROLLBACK.sql
ALTER TABLE public.attendance_worker_documents
  ADD COLUMN IF NOT EXISTS e_signatures smallint CHECK (e_signatures IS NULL OR e_signatures BETWEEN 1 AND 9),
  ADD COLUMN IF NOT EXISTS signed_from_id uuid REFERENCES public.attendance_worker_documents(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS share_token text,
  ADD COLUMN IF NOT EXISTS share_expires_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS idx_attendance_worker_documents_share_token
  ON public.attendance_worker_documents(share_token) WHERE share_token IS NOT NULL;
