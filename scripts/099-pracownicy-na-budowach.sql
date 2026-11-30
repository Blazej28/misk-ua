-- 099: Moduł „Pracownicy na budowach” (część Projektów).
--   site_workers: pracownicy firmy piszący do MiSKI na WhatsAppie (bez konta w aplikacji): imię, numer (E.164),
--                 rodzaj (własny / zewnętrzny-nierejestrowany / podwykonawca), stawka godzinowa, opcjonalnie osoba z Kadr.
--   site_worker_assignments: przypisania do budów (projektów) z datami; przeniesienie zamyka stare i otwiera nowe.
--   site_work_entries: dziennik budowy: godziny, rachunki, problemy, postęp prac (ze zdjęciami), status przeglądu
--                      i przeniesienie do kosztów (koszt robocizny / dokument zakupu).
-- Nic nie jest kasowane ani zmieniane w istniejących tabelach. Można uruchomić wielokrotnie.
-- Wycofanie: 099-pracownicy-na-budowach-ROLLBACK.sql
CREATE TABLE IF NOT EXISTS public.site_workers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  phone text NOT NULL CHECK (phone ~ '^\+[0-9]{8,15}$'),
  kind text NOT NULL DEFAULT 'employee' CHECK (kind IN ('employee', 'external', 'subcontractor')),
  hourly_rate numeric(10,2) CHECK (hourly_rate IS NULL OR hourly_rate >= 0),
  employee_id uuid,
  note text,
  active boolean NOT NULL DEFAULT true,
  welcomed_at timestamptz,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_site_workers_company_phone ON public.site_workers(company_id, phone) WHERE active;
CREATE INDEX IF NOT EXISTS idx_site_workers_phone ON public.site_workers(phone) WHERE active;

CREATE TABLE IF NOT EXISTS public.site_worker_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  worker_id uuid NOT NULL REFERENCES public.site_workers(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  date_from date NOT NULL DEFAULT current_date,
  date_to date,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_site_assign_worker ON public.site_worker_assignments(worker_id, date_to);
CREATE INDEX IF NOT EXISTS idx_site_assign_project ON public.site_worker_assignments(project_id);

CREATE TABLE IF NOT EXISTS public.site_work_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  worker_id uuid NOT NULL REFERENCES public.site_workers(id) ON DELETE CASCADE,
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  work_date date NOT NULL DEFAULT current_date,
  kind text NOT NULL CHECK (kind IN ('hours', 'receipt', 'problem', 'progress', 'note')),
  hours numeric(5,2) CHECK (hours IS NULL OR (hours > 0 AND hours <= 24)),
  description text,
  files jsonb NOT NULL DEFAULT '[]'::jsonb,
  amount numeric(12,2),
  counterparty text,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'approved', 'in_costs', 'rejected', 'resolved')),
  cost_amount numeric(12,2),
  document_id uuid REFERENCES public.documents(id) ON DELETE SET NULL,
  moved_at timestamptz,
  moved_by text,
  whatsapp_message_id uuid,
  raw_text text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_site_entries_project ON public.site_work_entries(project_id, work_date);
CREATE INDEX IF NOT EXISTS idx_site_entries_worker ON public.site_work_entries(worker_id, work_date);
CREATE INDEX IF NOT EXISTS idx_site_entries_company ON public.site_work_entries(company_id, status);

ALTER TABLE public.site_workers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_worker_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_work_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.site_workers, public.site_worker_assignments, public.site_work_entries FROM anon, authenticated;
DROP POLICY IF EXISTS "Service role full access on site_workers" ON public.site_workers;
CREATE POLICY "Service role full access on site_workers" ON public.site_workers FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on site_worker_assignments" ON public.site_worker_assignments;
CREATE POLICY "Service role full access on site_worker_assignments" ON public.site_worker_assignments FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "Service role full access on site_work_entries" ON public.site_work_entries;
CREATE POLICY "Service role full access on site_work_entries" ON public.site_work_entries FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Moduł jest WŁĄCZANY na życzenie (Ustawienia programu → Moduły): w istniejących i nowych firmach domyślnie wyłączony.
ALTER TABLE public.companies ALTER COLUMN disabled_modules SET DEFAULT '{site_workers}'::text[];
UPDATE public.companies
SET disabled_modules = array_append(coalesce(disabled_modules, '{}'), 'site_workers')
WHERE NOT ('site_workers' = ANY (coalesce(disabled_modules, '{}')));
