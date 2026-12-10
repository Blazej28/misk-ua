-- 243 (2026-12-10): Poczta – skrzynka widoczna tylko w wybranych firmach osoby.
--   mail_account_hidden: firmy, w których osoba ukryła swoją skrzynkę (Ustawienia skrzynki → „Pokazuj w firmach”
--   albo „Ukryj w tej firmie”). Połączenie i hasło zostają; brak wiersza = skrzynka widoczna (jak dotąd).
-- Można uruchomić wielokrotnie. Wycofanie: 243-poczta-ukryj-w-firmie-ROLLBACK.sql
DO $$
DECLARE user_type text; company_type text;
BEGIN
  SELECT data_type INTO user_type FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'id';
  SELECT data_type INTO company_type FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'companies' AND column_name = 'id';
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.mail_account_hidden (
      account_id uuid NOT NULL REFERENCES public.mail_accounts(id) ON DELETE CASCADE,
      user_id %1$s NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      company_id %2$s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (account_id, user_id, company_id)
    )$f$, COALESCE(user_type, 'text'), COALESCE(company_type, 'uuid'));
END $$;
CREATE INDEX IF NOT EXISTS idx_mail_account_hidden_user ON public.mail_account_hidden (user_id);
ALTER TABLE public.mail_account_hidden ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mail_account_hidden FROM anon, authenticated;
COMMENT ON TABLE public.mail_account_hidden IS 'Poczta: firmy, w których osoba nie chce widzieć swojej skrzynki (połączenie zostaje)';
