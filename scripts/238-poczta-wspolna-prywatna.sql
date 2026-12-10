-- 238 (2026-12-10): Poczta – skrzynki prywatne i wspólne skrzynki firmy (np. biuro@ dla kilku osób)
--   mail_accounts.is_private: skrzynka podłączona w części Prywatne (/prywatne/poczta), nie pokazuje się w firmowej Poczcie
--     i nie można jej udostępnić.
--   mail_accounts.company_id: firma, w której właściciel udostępnił skrzynkę (null = nieudostępniona).
--   mail_account_members: osoby z dostępem do cudzej skrzynki. Każda ma własnego nadawcę (display_name) i podpis –
--     wszyscy czytają tę samą pocztę, ale wiadomość wychodzi z imieniem i stopką osoby, która ją wysłała.
-- Można uruchomić wielokrotnie. Wycofanie: 238-poczta-wspolna-prywatna-ROLLBACK.sql
DO $$
DECLARE user_type text; company_type text;
BEGIN
  SELECT data_type INTO user_type FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'id';
  SELECT data_type INTO company_type FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'companies' AND column_name = 'id';
  ALTER TABLE public.mail_accounts ADD COLUMN IF NOT EXISTS is_private boolean NOT NULL DEFAULT false;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'mail_accounts' AND column_name = 'company_id') THEN
    EXECUTE format('ALTER TABLE public.mail_accounts ADD COLUMN company_id %s REFERENCES public.companies(id) ON DELETE SET NULL', COALESCE(company_type, 'uuid'));
  END IF;
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.mail_account_members (
      account_id uuid NOT NULL REFERENCES public.mail_accounts(id) ON DELETE CASCADE,
      user_id %1$s NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      display_name text,
      signature text,
      added_by %1$s REFERENCES public.users(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (account_id, user_id)
    )$f$, COALESCE(user_type, 'text'));
END $$;
CREATE INDEX IF NOT EXISTS idx_mail_account_members_user ON public.mail_account_members (user_id);
ALTER TABLE public.mail_account_members ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mail_account_members FROM anon, authenticated;
COMMENT ON TABLE public.mail_account_members IS 'Poczta: osoby z dostępem do wspólnej skrzynki; każda z własnym nadawcą i podpisem';
