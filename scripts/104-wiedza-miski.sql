-- 104: baza wiedzy MiSKI. Odpowiedź administracji na pytanie, którego MiSKA nie znała,
-- można zapamiętać – MiSKA czyta te wpisy przy każdym pytaniu (dla wszystkich firm albo tylko jednej).
BEGIN;
CREATE TABLE IF NOT EXISTS public.miska_knowledge (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  question text NOT NULL CHECK (char_length(question) BETWEEN 2 AND 1000),
  answer text NOT NULL CHECK (char_length(answer) BETWEEN 2 AND 4000),
  -- NULL = wiedza dla wszystkich firm (obsługa aplikacji); uzupełnione = tylko ta firma
  company_id text,
  source_answer_id uuid,
  active boolean NOT NULL DEFAULT true,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_miska_knowledge_active ON public.miska_knowledge (company_id, created_at DESC) WHERE active;
-- Dostęp tylko przez serwer (klucz service role); bez polityk dla zwykłych użytkowników.
ALTER TABLE public.miska_knowledge ENABLE ROW LEVEL SECURITY;
COMMIT;
