-- 241 (2026-12-10): Poczta – układ ekranu zapamiętany na koncie osoby
--   mail_user_prefs.prefs (jsonb): położenie podglądu (prawo/dół/wyłączony), gęstość listy, szerokości paneli,
--   zwinięte foldery, ulubione i ukryte foldery każdej skrzynki. Bez treści maili.
-- Można uruchomić wielokrotnie. Wycofanie: 241-poczta-uklad-ROLLBACK.sql
DO $$
DECLARE user_type text;
BEGIN
  SELECT data_type INTO user_type FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'id';
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.mail_user_prefs (
      user_id %1$s PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
      prefs jsonb NOT NULL DEFAULT '{}'::jsonb,
      updated_at timestamptz NOT NULL DEFAULT now()
    )$f$, COALESCE(user_type, 'text'));
END $$;
ALTER TABLE public.mail_user_prefs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mail_user_prefs FROM anon, authenticated;
COMMENT ON TABLE public.mail_user_prefs IS 'Poczta: układ ekranu wybrany przez osobę (panele, podgląd, ulubione foldery)';
