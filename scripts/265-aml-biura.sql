-- AML (UA, фінмоніторинг) w Panelu biura: karta klienta (identyfikacja, beneficjenci, PEP/sankcje, ocena ryzyka, kolejny przegląd),
-- sprawdzenie transakcji gotówkowych, rejestr повідомлень do Держфінмоніторингу, procedura AML i szkolenia biura, historia zmian.
-- Dane tylko dla serwera (service role); dostęp ma księgowa klienta przez API. Przechowywanie: 5 lat od końca współpracy,
-- dlatego wpisów nie usuwa się z ekranu (tylko „Zakończono współpracę”).
CREATE TABLE IF NOT EXISTS public.aml_client_cards (
  company_id text PRIMARY KEY REFERENCES public.companies(id) ON DELETE CASCADE,
  office_key text,
  client_type text NOT NULL DEFAULT 'company' CHECK (client_type IN ('company', 'person')),
  identified_at date,
  identified_by text,
  identification_method text CHECK (identification_method IN ('in_person', 'remote_esign', 'remote_other')),
  relationship_purpose text,
  relationship_start date,
  relationship_end date,
  registry_checked_at date,
  registry_discrepancy boolean NOT NULL DEFAULT false,
  registry_note text,
  pep_checked_at date,
  pep_found boolean NOT NULL DEFAULT false,
  sanctions_checked_at date,
  sanctions_found boolean NOT NULL DEFAULT false,
  risk_answers jsonb NOT NULL DEFAULT '{}'::jsonb,
  risk_level text CHECK (risk_level IN ('low', 'standard', 'high')),
  risk_override text CHECK (risk_override IN ('low', 'standard', 'high')),
  risk_override_reason text,
  last_review_at date,
  next_review_at date,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text
);
ALTER TABLE public.aml_client_cards ENABLE ROW LEVEL SECURITY;

-- Osoby z karty: reprezentant, beneficjent rzeczywisty, klient – osoba fizyczna. id_number i id_document szyfrowane w aplikacji.
CREATE TABLE IF NOT EXISTS public.aml_persons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('representative', 'beneficial_owner', 'client')),
  full_name text NOT NULL,
  birth_date date,
  citizenship text,
  id_number text,
  id_document text,
  share_percent numeric(6, 2),
  control_type text,
  pep boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS aml_persons_company_idx ON public.aml_persons (company_id);
ALTER TABLE public.aml_persons ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.aml_tx_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id text NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  item_key text NOT NULL,
  decision text NOT NULL CHECK (decision IN ('ok', 'suspicious')),
  note text,
  reviewed_by text,
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (company_id, item_key)
);
ALTER TABLE public.aml_tx_reviews ENABLE ROW LEVEL SECURITY;

-- Rejestr zgłoszeń biura (tylko biuro, które je utworzyło – klient i inne biura ich nie widzą).
CREATE TABLE IF NOT EXISTS public.aml_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  office_key text NOT NULL,
  company_id text REFERENCES public.companies(id) ON DELETE SET NULL,
  company_name text,
  item_key text,
  tx_date date,
  amount numeric(14, 2),
  currency text,
  description text NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sent', 'not_sent')),
  decision_reason text,
  sent_at date,
  reference_no text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS aml_reports_office_idx ON public.aml_reports (office_key, created_at DESC);
ALTER TABLE public.aml_reports ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.aml_office_settings (
  office_key text PRIMARY KEY,
  responsible_name text,
  responsible_role text,
  procedure_adopted_at date,
  procedure_reviewed_at date,
  risk_assessment_at date,
  whistleblowing boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text
);
ALTER TABLE public.aml_office_settings ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.aml_trainings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  office_key text NOT NULL,
  person_name text NOT NULL,
  trained_at date NOT NULL,
  topic text,
  created_by text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS aml_trainings_office_idx ON public.aml_trainings (office_key, trained_at DESC);
ALTER TABLE public.aml_trainings ENABLE ROW LEVEL SECURITY;

-- Historia: kto i kiedy zmienił kartę, sprawdził transakcję, zapisał zgłoszenie (dowód dla kontroli).
CREATE TABLE IF NOT EXISTS public.aml_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  office_key text,
  company_id text,
  action text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  user_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS aml_events_company_idx ON public.aml_events (company_id, created_at DESC);
ALTER TABLE public.aml_events ENABLE ROW LEVEL SECURITY;

COMMENT ON TABLE public.aml_client_cards IS 'AML: karta klienta biura (identyfikacja, ryzyko, przegląd), tylko service role';
COMMENT ON TABLE public.aml_reports IS 'AML: rejestr zgłoszeń biura do jednostki analityki finansowej, tylko service role';
