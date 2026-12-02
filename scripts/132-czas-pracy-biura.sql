-- 132: ewidencja czasu pracy biura nad klientami i rentowność klientów (Moi klienci → Czas pracy)
--  * office_time_entries: wpisy czasu pracownika biura przy firmie klienta (timer start/stop, ręczny wpis, z aktywności w panelu);
--    ended_at NULL = timer właśnie liczy (najwyżej jeden na osobę)
--  * office_client_settings.monthly_fee: miesięczna opłata klienta za obsługę (netto, zł)
--  * office_staff_rates: koszt godziny pracy osoby biura (zł/h) do liczenia marży
--  * office_time_settings: próg stawki godzinowej, poniżej którego klient jest „źle wyceniony” (na właściciela biura)
-- Czyta i pisze tylko serwer (service role). Wycofanie: scripts/132-czas-pracy-biura-ROLLBACK.sql
CREATE TABLE IF NOT EXISTS public.office_time_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  work_date date NOT NULL,
  started_at timestamptz,
  ended_at timestamptz,
  minutes integer NOT NULL DEFAULT 0 CHECK (minutes >= 0 AND minutes <= 1440),
  note text,
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('timer', 'manual', 'activity')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_office_time_entries_company_date ON public.office_time_entries (company_id, work_date);
CREATE INDEX IF NOT EXISTS idx_office_time_entries_user_date ON public.office_time_entries (user_id, work_date);
CREATE UNIQUE INDEX IF NOT EXISTS idx_office_time_entries_running
  ON public.office_time_entries (user_id) WHERE source = 'timer' AND ended_at IS NULL;
ALTER TABLE public.office_time_entries ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.office_client_settings
  ADD COLUMN IF NOT EXISTS monthly_fee numeric(12,2) CHECK (monthly_fee IS NULL OR monthly_fee >= 0);

CREATE TABLE IF NOT EXISTS public.office_staff_rates (
  user_id text PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  hourly_cost numeric(10,2) NOT NULL CHECK (hourly_cost >= 0),
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.office_staff_rates ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.office_time_settings (
  user_id text PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  min_hourly_rate numeric(10,2) NOT NULL DEFAULT 100 CHECK (min_hourly_rate >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.office_time_settings ENABLE ROW LEVEL SECURITY;
