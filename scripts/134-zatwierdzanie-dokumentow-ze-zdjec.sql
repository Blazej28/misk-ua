-- 134: dokumenty ze zdjęć – automatyczny szkic, zatwierdzenie przez dodającego i alarm za rozliczone okresy
--  * documents.photo_draft_at / photo_draft_error: automatyczny szkic faktury sprzedaży ze zdjęcia (w tle, po wgraniu)
--  * documents.photo_reviewed_at / photo_reviewed_by: kto i kiedy zatwierdził odczyt („Sprawdzone, zatwierdź”)
--  * ksef_imported_invoices.photo_review_status: 'pending' = zakup ze zdjęcia odczytany, czeka na zatwierdzenie
--    (nie jest zaksięgowany, nie liczy się do miesiąca), 'approved' = zatwierdzony i zaksięgowany. NULL = stare faktury.
--  * late_document_alerts: alarm, gdy zatwierdzony dokument dotyczy okresu już rozliczonego (VAT/JPK, PIT/CIT),
--    z wyliczeniem różnicy i decyzją księgowej.
-- Czyta i pisze tylko serwer (service role). Wycofanie: scripts/134-zatwierdzanie-dokumentow-ze-zdjec-ROLLBACK.sql
ALTER TABLE public.documents
  ADD COLUMN IF NOT EXISTS photo_draft_at timestamptz,
  ADD COLUMN IF NOT EXISTS photo_draft_error text,
  ADD COLUMN IF NOT EXISTS photo_reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS photo_reviewed_by text,
  -- wątpliwości z odczytu (lista tekstów); pusta = odczyt pewny, dokument zaksięgowany od razu
  ADD COLUMN IF NOT EXISTS photo_doubts jsonb;

ALTER TABLE public.ksef_imported_invoices
  ADD COLUMN IF NOT EXISTS photo_review_status text,
  ADD COLUMN IF NOT EXISTS photo_reviewed_at timestamptz,
  ADD COLUMN IF NOT EXISTS photo_reviewed_by text;
ALTER TABLE public.ksef_imported_invoices DROP CONSTRAINT IF EXISTS ksef_imported_invoices_photo_review_status_check;
ALTER TABLE public.ksef_imported_invoices
  ADD CONSTRAINT ksef_imported_invoices_photo_review_status_check CHECK (photo_review_status IS NULL OR photo_review_status IN ('pending', 'approved'));
CREATE INDEX IF NOT EXISTS idx_ksef_imported_invoices_photo_review
  ON public.ksef_imported_invoices (company_id) WHERE photo_review_status = 'pending';

CREATE TABLE IF NOT EXISTS public.late_document_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL,
  kind text NOT NULL CHECK (kind IN ('sale', 'purchase')),
  invoice_id uuid,
  doc_label text NOT NULL,
  month text NOT NULL,
  reasons jsonb NOT NULL DEFAULT '[]'::jsonb,
  vat_delta numeric(14,2) NOT NULL DEFAULT 0,
  revenue_delta numeric(14,2) NOT NULL DEFAULT 0,
  cost_delta numeric(14,2) NOT NULL DEFAULT 0,
  tax_delta numeric(14,2) NOT NULL DEFAULT 0,
  tax_label text,
  options jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  decision text,
  decision_note text,
  decided_by text,
  decided_at timestamptz,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_late_document_alerts_company ON public.late_document_alerts (company_id, status, created_at DESC);
ALTER TABLE public.late_document_alerts ENABLE ROW LEVEL SECURITY;
