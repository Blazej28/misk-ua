-- 133: czas pracy biura liczony automatycznie przy kliencie + spotkania i telefony
--  * office_time_auto: sekundy pracy osoby biura w panelu firmy klienta danego dnia (liczy przeglądarka:
--    firma klienta wybrana u góry, karta na wierzchu, ruch myszy/klawiatury w ostatnich 5 minutach)
--  * office_time_entries.source: dochodzą 'meeting' (spotkanie z klientem) i 'phone' (telefon / rozmowa)
-- Czyta i pisze tylko serwer (service role). Wycofanie: scripts/133-czas-automatyczny-biura-ROLLBACK.sql
CREATE TABLE IF NOT EXISTS public.office_time_auto (
  user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  work_date date NOT NULL,
  seconds integer NOT NULL DEFAULT 0 CHECK (seconds >= 0 AND seconds <= 86400),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, company_id, work_date)
);
CREATE INDEX IF NOT EXISTS idx_office_time_auto_company_date ON public.office_time_auto (company_id, work_date);
ALTER TABLE public.office_time_auto ENABLE ROW LEVEL SECURITY;

-- Dodaje sekundy do dziennej sumy (atomowo, najwyżej doba). Zwraca nową sumę.
CREATE OR REPLACE FUNCTION public.office_time_auto_add(p_user text, p_company text, p_date date, p_seconds integer)
RETURNS integer
LANGUAGE sql
SECURITY INVOKER
SET search_path = public
AS $$
  INSERT INTO public.office_time_auto (user_id, company_id, work_date, seconds, updated_at)
  VALUES (p_user, p_company, p_date, least(greatest(p_seconds, 0), 86400), now())
  ON CONFLICT (user_id, company_id, work_date)
  DO UPDATE SET seconds = least(public.office_time_auto.seconds + greatest(excluded.seconds, 0), 86400), updated_at = now()
  RETURNING seconds;
$$;
REVOKE ALL ON FUNCTION public.office_time_auto_add(text, text, date, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.office_time_auto_add(text, text, date, integer) TO service_role;

ALTER TABLE public.office_time_entries DROP CONSTRAINT IF EXISTS office_time_entries_source_check;
ALTER TABLE public.office_time_entries
  ADD CONSTRAINT office_time_entries_source_check CHECK (source IN ('timer', 'manual', 'activity', 'meeting', 'phone'));
