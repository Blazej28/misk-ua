-- 139: Teczki dokumentów (Moje dokumenty → kolumna „Teczka”) i dokumenty przypięte do umów.
--  * documents.folder_key: teczka dokumentu – kategoria umów ('lease','client','supplier','employee','own','other'),
--    'policy' (Polisy), 'invoices', 'taxes' albo własna teczka 'f:<uuid>'; NULL = teczka wyliczana automatycznie albo brak.
--  * documents.company_contract_id: dokument przypięty do konkretnej umowy z „Umowy” (aneks, protokół, rachunek…).
--  * company_doc_folders: własne teczki firmy (np. „Sprawy sądowe”).
-- Tylko dodaje tabelę i kolumny, nic nie kasuje. Można uruchomić wielokrotnie. Wycofanie: 139-teczki-dokumentow-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.company_doc_folders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_company_doc_folders_name ON public.company_doc_folders(company_id, lower(btrim(name)));
ALTER TABLE public.company_doc_folders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_doc_folders FROM anon, authenticated;
GRANT ALL ON public.company_doc_folders TO service_role;
DROP POLICY IF EXISTS "Service role full access on company_doc_folders" ON public.company_doc_folders;
CREATE POLICY "Service role full access on company_doc_folders" ON public.company_doc_folders FOR ALL TO service_role USING (true) WITH CHECK (true);

ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS folder_key text;
ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS company_contract_id uuid REFERENCES public.company_contracts(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_documents_folder ON public.documents(company_id, folder_key) WHERE folder_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_documents_company_contract ON public.documents(company_contract_id) WHERE company_contract_id IS NOT NULL;

COMMIT;
