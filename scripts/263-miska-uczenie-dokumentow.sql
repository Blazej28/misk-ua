-- MiSKa uczy się, co firma robi z dokumentami („Co z tym zrobić?”): każdy wybór akcji z kluczami dokumentu
-- (nadawca maila, kontrahent, rodzaj). Dwie zgodne decyzje dla tego samego klucza = propozycja na pierwszym miejscu.
-- Dane tylko tej firmy; usuwane razem z firmą i dokumentem.
CREATE TABLE IF NOT EXISTS public.miska_document_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  document_id uuid REFERENCES public.documents(id) ON DELETE CASCADE,
  user_id uuid,
  keys text[] NOT NULL,
  action text NOT NULL,
  target_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS miska_document_decisions_company_idx ON public.miska_document_decisions (company_id, created_at DESC);
ALTER TABLE public.miska_document_decisions ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.miska_document_decisions IS 'MiSKa: wybory akcji w „Co z tym zrobić?” (uczenie per firma, tylko service role)';
