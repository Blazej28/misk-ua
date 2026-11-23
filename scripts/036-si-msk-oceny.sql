-- 036: SI MSK – zapis pytań i odpowiedzi do ocen (łapka w górę/w dół, komentarz) i zgłoszeń dla superadmina
--
-- Każda odpowiedź SI MSK dostaje wiersz. Oznaczamy automatycznie przypadki do sprawdzenia
-- (flag_reason): brak danych przy pobieraniu, „nie wiem” / odesłanie do księgowej, błąd modelu.
-- Superadmin widzi statystyki i listę w /nimda/si-msk. Użytkownik ocenia tylko własne odpowiedzi.
--
-- Zasady: tylko CREATE TABLE/INDEX IF NOT EXISTS; RLS bez polityk; brak praw dla anon/authenticated
-- (czyta i pisze tylko API z kluczem service_role, które sprawdza firmę i właściciela odpowiedzi).
-- Wycofanie: scripts/036-si-msk-oceny-ROLLBACK.sql

BEGIN;

CREATE TABLE IF NOT EXISTS public.ai_assistant_answers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id TEXT NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES public.users(id) ON DELETE SET NULL,
  role TEXT,
  question TEXT NOT NULL CHECK (char_length(question) <= 4000),
  answer TEXT CHECK (answer IS NULL OR char_length(answer) <= 20000),
  model TEXT,
  flagged BOOLEAN NOT NULL DEFAULT false,
  flag_reason TEXT CHECK (flag_reason IS NULL OR flag_reason IN ('no_data','unknown','error')),
  flag_detail TEXT CHECK (flag_detail IS NULL OR char_length(flag_detail) <= 1000),
  rating SMALLINT CHECK (rating IS NULL OR rating IN (-1, 1)),
  comment TEXT CHECK (comment IS NULL OR char_length(comment) <= 2000),
  rated_at TIMESTAMPTZ,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ai_assistant_answers_created ON public.ai_assistant_answers(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_assistant_answers_company ON public.ai_assistant_answers(company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_assistant_answers_flagged ON public.ai_assistant_answers(flagged, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ai_assistant_answers_rating ON public.ai_assistant_answers(rating, created_at DESC);

ALTER TABLE public.ai_assistant_answers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_assistant_answers FROM anon, authenticated;
GRANT ALL ON public.ai_assistant_answers TO service_role;

COMMIT;
