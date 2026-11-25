-- 056: aktywność użytkowników (licznik wejść i czas na panelach i zakładkach)
-- Dzienne sumy na osobę, firmę, panel (ścieżkę) i zakładkę. Superadmin nie jest zapisywany.
-- Czyta i pisze tylko serwer (service role); widok w panelu superadmina /nimda/aktywnosc.
-- Wycofanie: scripts/056-aktywnosc-uzytkownikow-ROLLBACK.sql
CREATE TABLE IF NOT EXISTS public.user_activity_daily (
  id bigserial PRIMARY KEY,
  day date NOT NULL,
  user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  company_id text REFERENCES public.companies(id) ON DELETE CASCADE,
  path text NOT NULL,
  tab text NOT NULL DEFAULT '',
  visits integer NOT NULL DEFAULT 0,
  seconds integer NOT NULL DEFAULT 0,
  last_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS user_activity_daily_key
  ON public.user_activity_daily (day, user_id, (coalesce(company_id, '')), path, tab);
CREATE INDEX IF NOT EXISTS user_activity_daily_day ON public.user_activity_daily (day);
CREATE INDEX IF NOT EXISTS user_activity_daily_company ON public.user_activity_daily (company_id, day);
ALTER TABLE public.user_activity_daily ENABLE ROW LEVEL SECURITY;

-- Dodaje wejścia i sekundy do dziennej sumy (atomowo).
CREATE OR REPLACE FUNCTION public.user_activity_add(
  p_day date, p_user text, p_company text, p_path text, p_tab text, p_visits integer, p_seconds integer
) RETURNS void
LANGUAGE sql
SECURITY INVOKER
SET search_path = public
AS $$
  INSERT INTO public.user_activity_daily (day, user_id, company_id, path, tab, visits, seconds, last_at)
  VALUES (p_day, p_user, p_company, p_path, coalesce(p_tab, ''), greatest(p_visits, 0), greatest(p_seconds, 0), now())
  ON CONFLICT (day, user_id, (coalesce(company_id, '')), path, tab)
  DO UPDATE SET visits = public.user_activity_daily.visits + excluded.visits,
                seconds = public.user_activity_daily.seconds + excluded.seconds,
                last_at = now();
$$;
REVOKE ALL ON FUNCTION public.user_activity_add(date, text, text, text, text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.user_activity_add(date, text, text, text, text, integer, integer) TO service_role;
