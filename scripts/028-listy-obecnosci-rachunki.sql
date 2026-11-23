-- 028: listy obecności i rachunki do umów zlecenia (dział Kadry)
--  * attendance_workers: kartoteka zleceniobiorców (dane do rachunku, stawka, ulgi)
--  * attendance_months: zestawienie miesiąca (godziny, urlopy, numeracja rachunków, dane na wydruk)
-- Tylko dodaje tabele, nie zmienia istniejących danych. Wycofanie: scripts/028-listy-obecnosci-rachunki-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.attendance_workers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  first_name text NOT NULL,
  last_name text NOT NULL,
  pesel text,
  birth_date date,
  birth_place text,
  father_name text,
  mother_name text,
  address text,
  position text,
  contract_number text,
  contract_date date,
  contract_start date,
  contract_end date,
  hourly_rate numeric(10,2) NOT NULL DEFAULT 31.40 CHECK (hourly_rate >= 0),
  pit2 boolean NOT NULL DEFAULT true,
  sickness_insurance boolean NOT NULL DEFAULT false,
  student boolean NOT NULL DEFAULT false,
  default_hours numeric(6,2),
  active boolean NOT NULL DEFAULT true,
  notes text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_attendance_workers_company ON public.attendance_workers(company_id);

CREATE TABLE IF NOT EXISTS public.attendance_months (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  period text NOT NULL CHECK (period ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  issue_date date,
  place text,
  employer_name text,
  employer_address text,
  first_number int NOT NULL DEFAULT 1 CHECK (first_number >= 1),
  rows jsonb NOT NULL DEFAULT '[]'::jsonb,
  source_text text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, period)
);

-- Dostęp tylko przez API aplikacji (service_role)
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['attendance_workers','attendance_months']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $$;

COMMIT;
