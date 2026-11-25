-- 059: aktywność – katalog zakładek i kliknięcia w przyciski
-- activity_tab_catalog: wszystkie zakładki widziane na panelach (także nieużywane), żeby pokazać co jest zbędne.
-- user_action_daily: dzienne liczby kliknięć w przyciski funkcji (osoba, firma, panel, napis przycisku).
-- Czyta i pisze tylko serwer (service role). Wycofanie: scripts/059-aktywnosc-katalog-klikniecia-ROLLBACK.sql
CREATE TABLE IF NOT EXISTS public.activity_tab_catalog (
  path text NOT NULL,
  tab text NOT NULL,
  first_seen timestamptz NOT NULL DEFAULT now(),
  last_seen timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (path, tab)
);
ALTER TABLE public.activity_tab_catalog ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.user_action_daily (
  id bigserial PRIMARY KEY,
  day date NOT NULL,
  user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  company_id text REFERENCES public.companies(id) ON DELETE CASCADE,
  path text NOT NULL,
  action text NOT NULL,
  clicks integer NOT NULL DEFAULT 0,
  last_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS user_action_daily_key
  ON public.user_action_daily (day, user_id, (coalesce(company_id, '')), path, action);
CREATE INDEX IF NOT EXISTS user_action_daily_day ON public.user_action_daily (day);
ALTER TABLE public.user_action_daily ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.user_action_add(
  p_day date, p_user text, p_company text, p_path text, p_action text, p_clicks integer
) RETURNS void
LANGUAGE sql
SECURITY INVOKER
SET search_path = public
AS $$
  INSERT INTO public.user_action_daily (day, user_id, company_id, path, action, clicks, last_at)
  VALUES (p_day, p_user, p_company, p_path, p_action, greatest(p_clicks, 0), now())
  ON CONFLICT (day, user_id, (coalesce(company_id, '')), path, action)
  DO UPDATE SET clicks = public.user_action_daily.clicks + excluded.clicks, last_at = now();
$$;
REVOKE ALL ON FUNCTION public.user_action_add(date, text, text, text, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.user_action_add(date, text, text, text, text, integer) TO service_role;
