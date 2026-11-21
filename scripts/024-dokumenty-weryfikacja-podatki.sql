-- 024: weryfikacja, czy dokument dotyczy firmy, i przenoszenie dokumentów ZUS / urzędów do „Podatki i ZUS”.
-- Tylko dodaje kolumny, nie zmienia danych. Wycofanie: scripts/024-dokumenty-weryfikacja-podatki-ROLLBACK.sql
ALTER TABLE public.documents
  ADD COLUMN IF NOT EXISTS verification_status TEXT CHECK (verification_status IN ('ok', 'to_verify')),
  ADD COLUMN IF NOT EXISTS verification_note TEXT,
  ADD COLUMN IF NOT EXISTS tax_authority TEXT CHECK (tax_authority IN ('zus', 'us'));

CREATE INDEX IF NOT EXISTS idx_documents_tax_authority ON public.documents(company_id, tax_authority) WHERE tax_authority IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_documents_to_verify ON public.documents(company_id) WHERE verification_status = 'to_verify';
