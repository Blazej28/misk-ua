-- 063: Konto prywatne (osoba fizyczna, bez firmy) do rozliczania własnych podatków
--   personal_accounts       – konto prywatne użytkownika (jedno na osobę)
--   personal_tax_documents  – wgrane PIT-11, PIT-8C, UPO i poprzednie zeznania (plik + dane odczytane przez AI)
--   user_notices            – jednorazowe komunikaty (np. okienko „rozlicz własne podatki”), żeby nie pokazywać ich ponownie
--   tax_returns.user_id     – zeznania prywatne korzystają z tej samej tabeli co zeznania firmowe (043), bez firmy
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 063-konto-prywatne-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.personal_accounts (
  user_id text PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  first_name text,
  last_name text,
  tax_office text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_notices (
  user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  notice text NOT NULL,
  choice text,
  seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, notice)
);

CREATE TABLE IF NOT EXISTS public.personal_tax_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  year int CHECK (year IS NULL OR year BETWEEN 2000 AND 2100),
  kind text NOT NULL DEFAULT 'INNE' CHECK (kind IN ('PIT-11', 'PIT-11A', 'PIT-8C', 'PIT-40A', 'IFT-1', 'UPO', 'ZEZNANIE', 'INNE')),
  payer_name text,
  file_name text,
  file_path text,
  mime text,
  extracted jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_personal_tax_documents_user_year ON public.personal_tax_documents(user_id, year);

-- Zeznania prywatne: właścicielem jest osoba (user_id), firma pusta
ALTER TABLE public.tax_returns ADD COLUMN IF NOT EXISTS user_id text REFERENCES public.users(id) ON DELETE CASCADE;
ALTER TABLE public.tax_returns ALTER COLUMN company_id DROP NOT NULL;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tax_returns_owner_chk') THEN
    ALTER TABLE public.tax_returns ADD CONSTRAINT tax_returns_owner_chk CHECK (company_id IS NOT NULL OR user_id IS NOT NULL);
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_tax_returns_user_year ON public.tax_returns(user_id, year);

ALTER TABLE public.personal_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.personal_tax_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.personal_accounts, public.user_notices, public.personal_tax_documents FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on personal_accounts" ON public.personal_accounts;
CREATE POLICY "Service role full access on personal_accounts" ON public.personal_accounts FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on user_notices" ON public.user_notices;
CREATE POLICY "Service role full access on user_notices" ON public.user_notices FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on personal_tax_documents" ON public.personal_tax_documents;
CREATE POLICY "Service role full access on personal_tax_documents" ON public.personal_tax_documents FOR ALL TO service_role USING (true) WITH CHECK (true);

COMMIT;
