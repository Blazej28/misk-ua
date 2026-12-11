-- 242 (2026-12-10): Poczta – adres MiSK firmy (…@dokumenty…) jako skrzynka w Poczcie, z wyborem, kto ma dostęp.
--   mail_misk_inbox_access: ręczne ustawienie Właściciela firmy dla osoby (allowed true = widzi maile z adresu MiSK
--   i może na nie odpowiadać, false = nie widzi ich ani w Poczcie, ani w „Ostatnich mailach”).
--   Brak wiersza = domyślnie wg roli (osoby z dostępem do Dokumentów). Właściciel widzi zawsze.
-- Można uruchomić wielokrotnie. Wycofanie: 242-poczta-adres-misk-dostep-ROLLBACK.sql
DO $$
DECLARE user_type text; company_type text;
BEGIN
  SELECT data_type INTO user_type FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'id';
  SELECT data_type INTO company_type FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'companies' AND column_name = 'id';
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.mail_misk_inbox_access (
      company_id %2$s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      user_id %1$s NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
      allowed boolean NOT NULL,
      set_by %1$s REFERENCES public.users(id) ON DELETE SET NULL,
      set_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (company_id, user_id)
    )$f$, COALESCE(user_type, 'text'), COALESCE(company_type, 'uuid'));
END $$;
ALTER TABLE public.mail_misk_inbox_access ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mail_misk_inbox_access FROM anon, authenticated;
COMMENT ON TABLE public.mail_misk_inbox_access IS 'Poczta: kto widzi maile z adresu MiSK firmy (ręczne ustawienia Właściciela; brak wiersza = wg roli)';
