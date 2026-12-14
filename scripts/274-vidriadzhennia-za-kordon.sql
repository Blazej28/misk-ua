-- 271: Delegowanie pracowników za granicę (Kadry → „Delegowanie za granicę (A1)”): rejestr wyjazdów do pracy w innym
-- kraju z danymi do довідки про соцстрахування за двосторонньою угодою (UA: A1 nie ma – kolumny a1_* = ta довідка) i do zgłoszenia w kraju docelowym
-- (Niemcy – Meldeportal-Mindestlohn, Austria – ZKO3, Belgia – Limosa, Holandia – Meldloket, Francja – SIPSI …).
-- Kolumny *_sent_at = przypomnienia 30/14/7 dni przed końcem A1 i 7 dni przed wyjazdem bez A1/zgłoszenia.
-- Nowa tabela, dane bez zmian. Można uruchomić wielokrotnie. Wycofanie: 274-vidriadzhennia-za-kordon-ROLLBACK.sql
BEGIN;

DO $$
DECLARE company_type text; worker_type text;
BEGIN
  SELECT format_type(a.atttypid, a.atttypmod) INTO company_type
  FROM pg_attribute a WHERE a.attrelid = 'public.companies'::regclass AND a.attname = 'id';
  SELECT format_type(a.atttypid, a.atttypmod) INTO worker_type
  FROM pg_attribute a WHERE a.attrelid = 'public.attendance_workers'::regclass AND a.attname = 'id';
  EXECUTE format($f$
    CREATE TABLE IF NOT EXISTS public.hr_postings (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      company_id %s NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
      worker_id %s NULL REFERENCES public.attendance_workers(id) ON DELETE SET NULL,
      person_name text NOT NULL CHECK (char_length(person_name) BETWEEN 1 AND 200),
      host_country text NOT NULL CHECK (host_country ~ '^[A-Z]{2}$'),
      kind text NOT NULL DEFAULT 'posting' CHECK (kind IN ('posting', 'multi_state')),
      start_date date NOT NULL,
      end_date date NOT NULL,
      sector text NULL,
      job_title text NULL,
      work_description text NULL,
      client_name text NULL,
      client_address text NULL,
      client_tax_id text NULL,
      work_address text NULL,
      contact_name text NULL,
      contact_address text NULL,
      contact_phone text NULL,
      docs_place text NULL,
      a1_status text NOT NULL DEFAULT 'todo' CHECK (a1_status IN ('todo', 'applied', 'issued', 'refused', 'not_needed')),
      a1_applied_at date NULL,
      a1_number text NULL,
      a1_valid_from date NULL,
      a1_valid_until date NULL,
      declaration_status text NOT NULL DEFAULT 'todo' CHECK (declaration_status IN ('todo', 'submitted', 'not_needed')),
      declaration_ref text NULL,
      declaration_submitted_at date NULL,
      notes text NULL CHECK (notes IS NULL OR char_length(notes) <= 4000),
      a1_reminder_month_sent_at timestamptz NULL,
      a1_reminder_2w_sent_at timestamptz NULL,
      a1_reminder_week_sent_at timestamptz NULL,
      start_reminder_sent_at timestamptz NULL,
      created_by text NULL REFERENCES public.users(id) ON DELETE SET NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      CHECK (end_date >= start_date)
    )$f$, company_type, worker_type);
END $$;

CREATE INDEX IF NOT EXISTS hr_postings_company_idx ON public.hr_postings (company_id, start_date DESC);
CREATE INDEX IF NOT EXISTS hr_postings_a1_until_idx ON public.hr_postings (a1_valid_until) WHERE a1_valid_until IS NOT NULL;
CREATE INDEX IF NOT EXISTS hr_postings_worker_idx ON public.hr_postings (worker_id) WHERE worker_id IS NOT NULL;
-- dostęp tylko z serwera (service role); bez polityk = zwykli użytkownicy nic nie widzą
ALTER TABLE public.hr_postings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hr_postings FROM anon, authenticated;

COMMIT;
