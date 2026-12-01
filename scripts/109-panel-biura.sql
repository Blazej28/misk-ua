-- 109: Panel biura – szablony składek i podatków klientów (pozycje, cykl, rachunek), przypomnienia po terminie,
-- potwierdzenie zapłaty przez klienta, opiekunowie klienta, ręczne statusy tablicy klientów i zapisane widoki.
-- Faktura za księgowość jako pozycja do zapłaty (FEE)
ALTER TABLE public.tax_obligations DROP CONSTRAINT IF EXISTS tax_obligations_tax_type_check;
ALTER TABLE public.tax_obligations ADD CONSTRAINT tax_obligations_tax_type_check
  CHECK (tax_type IN ('VAT', 'PIT', 'PIT4', 'CIT', 'ZUS', 'ZUS_SPOLKA', 'PPK', 'FEE', 'OTHER'));
ALTER TABLE public.tax_obligations ADD COLUMN IF NOT EXISTS reminder_sent_at timestamptz;
ALTER TABLE public.tax_obligations ADD COLUMN IF NOT EXISTS client_paid_at timestamptz;
ALTER TABLE public.tax_obligations ADD COLUMN IF NOT EXISTS client_paid_by text;

-- Szablon pozycji klienta: co miesiąc (albo co kwartał) te same pozycje z terminem i rachunkiem
CREATE TABLE IF NOT EXISTS public.tax_obligation_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  tax_type text NOT NULL,
  cycle text NOT NULL DEFAULT 'monthly' CHECK (cycle IN ('monthly', 'quarterly')),
  due_day integer NOT NULL DEFAULT 20 CHECK (due_day BETWEEN 1 AND 31),
  account_number text,
  default_amount numeric(15,2) CHECK (default_amount IS NULL OR default_amount >= 0),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, tax_type)
);
ALTER TABLE public.tax_obligation_templates ENABLE ROW LEVEL SECURITY;

-- Ustawienia klienta w panelu biura (NULL = przypomnienie wyłączone)
CREATE TABLE IF NOT EXISTS public.office_client_settings (
  company_id text PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  accountant_user_id text,
  hr_user_id text,
  tax_reminder_days integer CHECK (tax_reminder_days IS NULL OR tax_reminder_days BETWEEN 1 AND 60),
  documents_reminder_day integer CHECK (documents_reminder_day IS NULL OR documents_reminder_day BETWEEN 1 AND 28),
  documents_reminder_sent_month text,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.office_client_settings ENABLE ROW LEVEL SECURITY;

-- Ręczny status w tablicy klientów (np. UPO otrzymane), ważniejszy od wyliczonego
CREATE TABLE IF NOT EXISTS public.office_status_marks (
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  period text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('zus', 'income', 'vat', 'upo', 'annual', 'docs')),
  status text NOT NULL CHECK (status IN ('todo', 'in_progress', 'done', 'na')),
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (company_id, period, kind)
);
ALTER TABLE public.office_status_marks ENABLE ROW LEVEL SECURITY;

-- Zapisane widoki tablicy klientów (filtry) każdej osoby
CREATE TABLE IF NOT EXISTS public.office_saved_views (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL,
  name text NOT NULL,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_office_saved_views_user ON public.office_saved_views(user_id);
ALTER TABLE public.office_saved_views ENABLE ROW LEVEL SECURITY;
