-- 160: Noty obciążeniowe/uznaniowe, delegacje, protokoły przekazania dokumentów, rodzaj okresu stażu, wartościowanie stanowisk
--   accounting_notes      – noty księgowe (poza KSeF i VAT): kary umowne, odszkodowania, refaktury bez VAT, uznania
--   business_trips        – delegacje (podróże służbowe) z rozliczeniem diet, noclegów, przejazdów
--   document_handovers    – protokoły przekazania dokumentów między klientem a biurem (początek/koniec współpracy)
--   insurance_periods.kind / document – rodzaj okresu do stażu pracy (od 2026 r. także zlecenia i JDG)
--   job_valuations        – wartościowanie stanowisk (jawność wynagrodzeń, dyrektywa 2023/970)
-- Nic nie jest kasowane. Można uruchomić wielokrotnie. Wycofanie: 160-noty-delegacje-protokoly-staz-ROLLBACK.sql
BEGIN;

CREATE TABLE IF NOT EXISTS public.accounting_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('debit', 'credit')),
  number text NOT NULL,
  issue_date date NOT NULL,
  due_date date,
  place text,
  counterparty_name text NOT NULL,
  counterparty_nip text,
  counterparty_address text,
  counterparty_email text,
  reason text NOT NULL DEFAULT 'other',
  title text NOT NULL,
  items jsonb NOT NULL DEFAULT '[]',
  total numeric(14,2) NOT NULL DEFAULT 0,
  currency text NOT NULL DEFAULT 'PLN',
  related_document text,
  bank_account text,
  notes text,
  status text NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'paid', 'cancelled')),
  paid_at date,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, number)
);
CREATE INDEX IF NOT EXISTS idx_accounting_notes_company ON public.accounting_notes(company_id, issue_date DESC);

CREATE TABLE IF NOT EXISTS public.business_trips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  employee_id uuid REFERENCES public.employees(id) ON DELETE SET NULL,
  person_name text NOT NULL,
  purpose text NOT NULL,
  destination text NOT NULL,
  country text NOT NULL DEFAULT 'PL',
  start_at timestamptz NOT NULL,
  end_at timestamptz NOT NULL,
  transport text,
  meals jsonb NOT NULL DEFAULT '{}',
  costs jsonb NOT NULL DEFAULT '[]',
  advance numeric(14,2) NOT NULL DEFAULT 0,
  result jsonb NOT NULL DEFAULT '{}',
  total numeric(14,2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'settled', 'paid')),
  paid_at date,
  notes text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_business_trips_company ON public.business_trips(company_id, start_at DESC);

CREATE TABLE IF NOT EXISTS public.document_handovers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  direction text NOT NULL CHECK (direction IN ('to_office', 'to_client')),
  number text NOT NULL,
  handover_date date NOT NULL,
  period_from text,
  period_to text,
  office_name text,
  office_person text,
  client_person text,
  items jsonb NOT NULL DEFAULT '[]',
  notes text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'confirmed')),
  confirmed_at timestamptz,
  confirmed_by text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_document_handovers_company ON public.document_handovers(company_id, handover_date DESC);

ALTER TABLE public.insurance_periods ADD COLUMN IF NOT EXISTS kind text;
ALTER TABLE public.insurance_periods ADD COLUMN IF NOT EXISTS document text;

CREATE TABLE IF NOT EXISTS public.job_valuations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  position text NOT NULL,
  skills smallint NOT NULL DEFAULT 1 CHECK (skills BETWEEN 1 AND 5),
  effort smallint NOT NULL DEFAULT 1 CHECK (effort BETWEEN 1 AND 5),
  responsibility smallint NOT NULL DEFAULT 1 CHECK (responsibility BETWEEN 1 AND 5),
  conditions smallint NOT NULL DEFAULT 1 CHECK (conditions BETWEEN 1 AND 5),
  pay_from numeric(14,2),
  pay_to numeric(14,2),
  notes text,
  updated_by text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, position)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['accounting_notes', 'business_trips', 'document_handovers', 'job_valuations'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS "Service role full access on %s" ON public.%I', t, t);
    EXECUTE format('CREATE POLICY "Service role full access on %s" ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)', t, t);
  END LOOP;
END $$;

COMMIT;
