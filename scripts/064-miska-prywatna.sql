-- 064: MiSKA w koncie prywatnym (doradca podatkowy osoby prywatnej) i pakiety z limitem pytań
--   personal_plans     – pakiet osoby (free / pit / plus / doradca), ważność, dodatkowe pytania, prośba o pakiet
--   personal_ai_usage  – każde pytanie do MiSKI w koncie prywatnym (licznik limitu, odpowiedź, tokeny)
-- Płatności jeszcze nie ma: pakiet ustawia superadmin (albo SQL) po wpłacie.
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 064-miska-prywatna-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.personal_plans (
  user_id text PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  plan text NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'pit', 'plus', 'doradca')),
  valid_until date,
  extra_questions int NOT NULL DEFAULT 0 CHECK (extra_questions >= 0),
  requested_plan text CHECK (requested_plan IS NULL OR requested_plan IN ('pit', 'plus', 'doradca')),
  requested_at timestamptz,
  note text,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.personal_ai_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  question text NOT NULL,
  question_norm text NOT NULL,
  answer text,
  repeated boolean NOT NULL DEFAULT false,
  model text,
  input_tokens int,
  output_tokens int,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_personal_ai_usage_user_time ON public.personal_ai_usage(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_personal_ai_usage_user_norm ON public.personal_ai_usage(user_id, question_norm);

ALTER TABLE public.personal_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.personal_ai_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.personal_plans, public.personal_ai_usage FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on personal_plans" ON public.personal_plans;
CREATE POLICY "Service role full access on personal_plans" ON public.personal_plans FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on personal_ai_usage" ON public.personal_ai_usage;
CREATE POLICY "Service role full access on personal_ai_usage" ON public.personal_ai_usage FOR ALL TO service_role USING (true) WITH CHECK (true);

COMMIT;
