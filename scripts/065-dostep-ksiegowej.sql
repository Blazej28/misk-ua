-- 065: dostęp księgowej do konta prywatnego (PIT osoby prywatnej)
--   tax_advisors            – nasze współpracujące księgowe (lista do wyboru: imię, miasto bez adresu, online)
--   personal_access_grants  – dostęp, który właściciel konta prywatnego dał księgowej (naszej albo własnej, po e-mailu)
-- Domyślnie nikt nie ma dostępu. Właściciel może go w każdej chwili cofnąć (status revoked).
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 065-dostep-ksiegowej-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.tax_advisors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text REFERENCES public.users(id) ON DELETE SET NULL,
  name text NOT NULL,
  email text NOT NULL,
  city text,
  online boolean NOT NULL DEFAULT true,
  bio text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_tax_advisors_email ON public.tax_advisors(lower(email));

CREATE TABLE IF NOT EXISTS public.personal_access_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  advisor_email text NOT NULL,
  advisor_id uuid REFERENCES public.tax_advisors(id) ON DELETE SET NULL,
  advisor_name text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_personal_access_owner ON public.personal_access_grants(owner_user_id);
CREATE INDEX IF NOT EXISTS idx_personal_access_email ON public.personal_access_grants(lower(advisor_email)) WHERE status = 'active';
CREATE UNIQUE INDEX IF NOT EXISTS uq_personal_access_active ON public.personal_access_grants(owner_user_id, lower(advisor_email)) WHERE status = 'active';

ALTER TABLE public.tax_advisors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.personal_access_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tax_advisors, public.personal_access_grants FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on tax_advisors" ON public.tax_advisors;
CREATE POLICY "Service role full access on tax_advisors" ON public.tax_advisors FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on personal_access_grants" ON public.personal_access_grants;
CREATE POLICY "Service role full access on personal_access_grants" ON public.personal_access_grants FOR ALL TO service_role USING (true) WITH CHECK (true);

COMMIT;
