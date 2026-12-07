-- UA 173: Przepływ dokumentów klient → księgowa (BUG-004, MiSK Україна, baza misk-ua – po schemacie aplikacji)
--   Statusy dokumentu: received (Otrzymany), to_verify (Do weryfikacji), to_clarify (Wymaga wyjaśnienia),
--   approved (Zatwierdzony), booked (Zaksięgowany), rejected (Odrzucony) – w kolumnie documents.status (bez zmian typu).
--   Nowe kolumny: pytanie / odpowiedź przy statusie, kto i kiedy zmienił status.
--   Nowa tabela document_status_history: historia zmian statusu dokumentów i faktur z KSeF.
--   RLS włączone bez polityk – tabelę czyta i zapisuje tylko serwer (klucz serwisowy), jak inne tabele dokumentów.
--   Nie zmienia istniejących polityk RLS ani dostępu księgowych do firm.
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 173-przeplyw-dokumentow-ROLLBACK.sql
BEGIN;

ALTER TABLE public.documents
  ADD COLUMN IF NOT EXISTS status_note TEXT,
  ADD COLUMN IF NOT EXISTS status_changed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS status_changed_by TEXT;

CREATE INDEX IF NOT EXISTS idx_documents_company_status ON public.documents(company_id, status);

CREATE TABLE IF NOT EXISTS public.document_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id TEXT NOT NULL,
  document_id UUID REFERENCES public.documents(id) ON DELETE CASCADE,
  ksef_invoice_id UUID REFERENCES public.ksef_imported_invoices(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('received', 'to_verify', 'to_clarify', 'approved', 'booked', 'rejected')),
  previous_status TEXT,
  note TEXT,
  changed_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (document_id IS NOT NULL OR ksef_invoice_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_document_status_history_document ON public.document_status_history(document_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_document_status_history_ksef ON public.document_status_history(ksef_invoice_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_document_status_history_company ON public.document_status_history(company_id, created_at DESC);

ALTER TABLE public.document_status_history ENABLE ROW LEVEL SECURITY;
-- Jak w 171 (BUG-003): brak praw dla kluczy anon / authenticated
REVOKE ALL ON public.document_status_history FROM anon, authenticated;

COMMIT;
