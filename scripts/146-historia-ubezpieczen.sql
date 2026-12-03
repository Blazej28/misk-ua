-- 146: historia ubezpieczeń pracownika (okres wyczekiwania przy L4), prośba do pracownika linkiem,
-- zwolnienie z okresu wyczekiwania i nowe rodzaje nieobecności (macierzyński, ojcowski, opiekuńczy, wychowawczy)
CREATE TABLE IF NOT EXISTS public.insurance_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  date_from date NOT NULL,
  date_to date,
  payer text,
  source text NOT NULL DEFAULT 'manual',  -- manual / file / employee
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS insurance_periods_employee_idx ON public.insurance_periods(employee_id);
ALTER TABLE public.insurance_periods ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.insurance_history_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  completed_at timestamptz,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS insurance_history_requests_employee_idx ON public.insurance_history_requests(employee_id);
ALTER TABLE public.insurance_history_requests ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.employees ADD COLUMN IF NOT EXISTS waiting_exempt text; -- graduate / ten_years

ALTER TABLE public.absences DROP CONSTRAINT IF EXISTS absences_absence_type_check;
ALTER TABLE public.absences ADD CONSTRAINT absences_absence_type_check
  CHECK (absence_type = ANY (ARRAY['vacation','sick_leave','unpaid','parental','sabbatical','other','unexcused',
    'excused_unpaid','maternity','paternity','care','childcare_leave']));
